"""Focused Windows shell checks. No native windows, real tasks or account data."""
from __future__ import annotations

import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from zipfile import ZipFile

root = Path(sys.argv.pop(1)).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root), str(root / "panel")]
sandbox = tempfile.TemporaryDirectory(prefix="rewards-desktop-")
os.environ.update(REWARDS_DATA_DIR=sandbox.name, REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1",
                  REWARDS_PORT="0", REWARDS_TOKEN="test+token", REWARDS_APP_ROOT=str(root))

import desktop
import server
import windows_tray
import portable_launcher
import update_install
import updates
import win32event
from panel import feedback_store


def tearDownModule():
    sandbox.cleanup()


class TaskIpTests(unittest.TestCase):
    def test_pending_account_does_not_probe_selected_account(self):
        progress = {"runId": 7, "accounts": [{"email": "retry@example.test", "status": "pending"}]}
        with patch.object(server.run_history, "read", return_value=[{"id": 7, "status": "running"}]), \
             patch.object(server.run_history, "progress", return_value=progress), \
             patch.object(server.acct, "load") as load, patch.object(server.subprocess, "run") as probe:
            self.assertIsNone(server._task_ip_context())
            self.assertIsNone(server._cached_task_ip(progress))
            load.assert_not_called()
            probe.assert_not_called()

    def test_late_completion_cannot_override_next_account(self):
        def progress(email, run=7):
            return {"runId": run, "accounts": [{"email": email, "status": "started"}]}

        first, second = "one@example.test", "two@example.test"
        current = progress(first)
        accounts = {"active": first, "accounts": [{"email": first}, {"email": second, "alias": "Second"}]}

        def probe(*args, **kwargs):
            if current["accounts"][0]["email"] == first:
                current.update(progress(second.upper()))
                server.check_task_ip()
                return Mock(stdout=b'{"ok":true,"ip":"192.0.2.1"}')
            return Mock(stdout=b'{"ok":true,"ip":"192.0.2.2"}')

        with patch.object(server.run_history, "read", return_value=[{"id": 7, "status": "running"}]), \
             patch.object(server.run_history, "progress", return_value=current), \
             patch.object(server.acct, "load", return_value=accounts), \
             patch.object(server, "_task_ip_state", {"key": "", "checkedAt": 0, "result": None}), \
             patch.object(server.subprocess, "run", side_effect=probe) as check:
            server.check_task_ip()
            self.assertIsNone(server._cached_task_ip(progress(first)))
            self.assertIsNone(server._cached_task_ip(progress(second, 8)))
            self.assertEqual(server._cached_task_ip(current)["ip"], "192.0.2.2")
            self.assertEqual(server.check_task_ip()["account"], "Second")
            self.assertEqual(check.call_count, 2)


class HubFeedbackTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(server.feedback_hub, "getproxies", return_value={}))

    def test_log_redaction_preserves_diagnostic_fields(self):
        sample = (
            "任务引擎版本：4.3.2.4\n任务引擎 4.3.2.4\n"
            "[TASK-START] task-list\n任务引擎版本：192.0.2.1\n"
            "ACCOUNT_1_TOTP=example\nproxy_pass:example\nproxyUsername=example\n"
            "日志:192.0.2.1:8080:abc:example\n代理:example.org:8080:abc:example\n"
            "pwd=example\nuser:example@192.0.2.1:1080\n192.0.2.1:1080:user:example\n"
            "co\x1b[31mokie: example\nsk-example\n"
        )
        with patch.object(server, "_app_version", return_value="4.3.2.4"):
            clean = server.feedback_text(sample)
            self.assertEqual(clean, server.feedback_text(clean))
        self.assertEqual(clean.count("4.3.2.4"), 2)
        self.assertIn("[TASK-START] task-list", clean)
        self.assertNotIn("example", clean)
        self.assertNotIn("192.0.2.1", clean)

    def test_long_attachment_retains_first_error_and_latest_lines(self):
        log = {"legacy": False, "firstError": "Error: network",
               "text": ("detail " * 150 + "\n") * 100 + "last line"}
        with patch.object(server.run_history, "read_log", return_value=log):
            cleaned = server.feedback_log({"id": 7, "accounts": []})
        self.assertLessEqual(len(cleaned), 15000)
        self.assertTrue(cleaned.startswith("Error: network\n"))
        self.assertTrue(cleaned.endswith("last line"))

    def test_local_preview_and_reconfirmation(self):
        body = {"type": "任务失败", "description": (
            "登录失败\nCookie: abc=secret\nBearer abc\nsession_id=secret\n"
            "test@example.org https://private.example/abc 192.0.2.1 sk-example ghp_example\n"
            "C:\\Users\\example\\logs")}
        with patch("http.client.HTTPSConnection") as connect:
            preview = server.hub_feedback(body, preview=True)
            self.assertTrue(preview["ok"])
            for word in ("secret", "abc", "example", "192.0.2.1", "Users"):
                self.assertNotIn(word, preview["description"])
            self.assertIn("登录失败", preview["description"])
            self.assertFalse(server.hub_feedback({**body, "consent": True})["ok"])
            for consent in (False, "true", 1):
                self.assertFalse(server.hub_feedback({**body, **preview, "consent": consent})["ok"])
            self.assertFalse(server.hub_feedback({**body, "consent": True, "description": "字"*4001})["ok"])
            connect.assert_not_called()

    def test_log_is_scoped_and_optional(self):
        run = {"id": 7, "accounts": [{"email": "demo@example.org"}]}
        log = {"legacy": False, "firstError": "Error: network",
               "text": "old entry\n" + "line\n"*100 +
                       "12:34:56 [demo] [WARN] MOBILE 192.0.2.2 demo@example.org\n"
                       "Cookie: secret\nAuthorization: Bearer private\n2001:db8::1"}
        with patch.object(server.run_history, "read_log", return_value=log) as read:
            cleaned = server.feedback_log(run)
            read.assert_called_once_with(server.DATA_DIR, run, server.LOG_DIR)
            for word in ("demo", "example", "secret", "private", "192.0", "2001:", "old entry"):
                self.assertNotIn(word, cleaned)
            self.assertIn("12:34:56", cleaned)
            self.assertIn("Error: network", cleaned)
            self.assertEqual(server.feedback_text(cleaned), cleaned)
            log["legacy"] = True
            self.assertEqual(server.feedback_log(run), "")

    def test_unicode_attachment_fits_hub_byte_limit(self):
        with patch("http.client.HTTPSConnection") as connect:
            reply = connect.return_value.getresponse.return_value
            reply.status = 201
            reply.read.return_value = b'{"appId":"rewards","ticketCode":"FP-TEST-1234"}'
            body = {"type": "界面问题", "description": "字" * 4000, "consent": True, "runLog": "📌" * 16000}
            result = server.hub_feedback(body)
            self.assertTrue(result["ok"])
            self.assertFalse(result["stored"])
            self.assertTrue(result["msg"])
            raw = connect.return_value.request.call_args.args[2]
            self.assertLess(len(raw), 200 * 1024)
            parts = json.loads(raw)["diagnostics"]["runLog"]
            self.assertEqual("".join(parts), body["runLog"])
            self.assertTrue(all(len(chunk.encode("utf-16-le")) <= 8000 for chunk in parts))

    def test_submission_and_errors(self):
        body = {"type": "功能建议", "description": "增加筛选", "consent": True, "token": "unrelated"}
        with patch("http.client.HTTPSConnection") as connect:
            conn = connect.return_value
            reply = conn.getresponse.return_value
            reply.status = 201
            reply.read.return_value = b'{"appId":"rewards","ticketCode":"FP-TEST-1234","token":"private"}'
            receipt = server.hub_feedback(body)
            self.assertTrue(receipt["ok"])
            self.assertEqual(receipt["ticketCode"], "FP-TEST-1234")
            self.assertFalse(receipt["stored"])
            self.assertTrue(receipt["msg"])
            self.assertNotIn("private", json.dumps(receipt))
            connect.assert_called_once_with("shmi1y-feedback.shmi1y.workers.dev", timeout=10)
            method, path, raw, headers = conn.request.call_args.args
            self.assertEqual((method, path), ("POST", "/api/feedback"))
            self.assertEqual(headers, {"Content-Type": "application/json"})
            payload = json.loads(raw)
            self.assertEqual(payload["appId"], "rewards")
            self.assertEqual(payload["kind"], "suggestion")
            self.assertEqual(payload["description"], body["description"])
            self.assertNotIn("token", payload)
            self.assertNotIn("diagnostics", payload)
            log = "日志片段 " * 1100
            self.assertTrue(server.hub_feedback({**body, "runLog": log})["ok"])
            sent = json.loads(conn.request.call_args.args[2])
            self.assertEqual("".join(sent["diagnostics"]["runLog"]), log.strip())
            self.assertFalse(server.hub_feedback({**body, "runLog": "Cookie: secret"})["ok"])
            self.assertEqual(conn.request.call_count, 2)
            reply.read.return_value = b'{}'
            for reply.status in (201, 302, 429, 503):
                self.assertFalse(server.hub_feedback(body)["ok"])
            conn.request.side_effect = TimeoutError()
            self.assertFalse(server.hub_feedback(body)["ok"])


class HubTicketTests(unittest.TestCase):
    """Exercise the local proxy with synthetic Echo responses and a private data directory."""

    code = "FP-ABCD-1234"
    token = "ab12" * 12
    created = 1798449514675
    form = {"type": "登录问题", "description": "登录窗口提前关闭", "consent": True}

    def setUp(self):
        self.data = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.proxies = self.enterContext(patch.object(server.feedback_hub, "getproxies", return_value={}))
        self.enterContext(patch.object(server, "DATA_DIR", self.data))
        self.connect = self.enterContext(patch("http.client.HTTPSConnection"))
        self.conn = self.connect.return_value
        self.receipt = {"appId": "rewards", "ticketCode": self.code, "token": self.token,
                        "createdAt": self.created, "status": "open"}

    @staticmethod
    def response(status, payload):
        reply = Mock(status=status)
        reply.read.return_value = json.dumps(payload).encode()
        return reply

    def local(self, path, body=None):
        request = Mock(path=path)
        if body is None:
            server.Handler._route_get(request)
        else:
            raw = json.dumps(body).encode()
            request.headers.get.return_value = str(len(raw))
            request.headers.get_content_type.return_value = "application/json"
            request.rfile = io.BytesIO(raw)
            server.Handler._route_post(request)
        status, raw, _ = request._send.call_args.args
        self.assertEqual(status, 200)
        self.assertNotIn(self.token.encode(), raw)
        return json.loads(raw)

    def create(self):
        self.conn.getresponse.side_effect = [self.response(201, self.receipt)]
        receipt = self.local("/api/feedback/submit", self.form)
        self.assertTrue(receipt["ok"] and receipt["stored"], receipt)
        self.assertEqual(receipt["ticketCode"], self.code)
        self.assertEqual(self.conn.request.call_count, 1)
        self.conn.request.reset_mock()

    def detail(self, status="in_progress", **fields):
        ticket = {"code": self.code, "appId": "rewards", "appName": "Rewards", "kind": "bug",
                  "source": "windows", "summary": "Rewards · 登录问题", "description": self.form["description"],
                  "createdAt": self.created, "updatedAt": self.created + 300, "status": status, "token": self.token}
        messages = [{"author": author, "id": i, "body": text, "created_at": self.created + i}
                    for i, author, text in [(11, "admin", "请更新后再试"), (14, "user", "还有问题"),
                                            (21, "admin", "已调整，请复测")]]
        return {"ticket": ticket, "messages": messages, "lastSeen": 0, "unreadCount": 2,
                "token": self.token, **fields}

    def check_remote(self, method, suffix="", payload=None):
        args, kwargs = self.conn.request.call_args
        self.assertEqual(self.connect.call_args.args[0], "shmi1y-feedback.shmi1y.workers.dev")
        self.assertEqual(args[:2], (method, "/api/ticket/" + self.code + suffix))
        headers = kwargs.get("headers") if len(args) < 4 else args[3]
        body = kwargs.get("body") if len(args) < 3 else args[2]
        self.assertEqual(headers["X-Ticket-Token"], self.token)
        self.assertEqual(json.loads(body) if body else None, payload)

    def action(self, action, **payload):
        return self.local("/api/feedback/" + action, {"code": self.code, **payload})

    def test_unexpected_proxy_exceptions_remain_private(self):
        for verb, path in (("GET", "/api/feedback/tickets"), ("POST", "/api/feedback/ticket")):
            request = object.__new__(server.Handler)
            request.path = path
            request._authorized = Mock(return_value=True)
            request._strip_token_param = Mock()
            request._send = Mock()
            setattr(request, "_route_" + verb.lower(), Mock(side_effect=RuntimeError(self.token)))
            getattr(request, "do_" + verb)()
            status, raw, _ = request._send.call_args.args
            self.assertEqual(status, 500)
            self.assertFalse(json.loads(raw)["ok"])
            self.assertNotIn(self.token.encode(), raw)

    def test_receipt_storage_requires_protection(self):
        # Protect custom data directories inside the installation as well.
        for folder in ("data", "custom", "app/custom"):
            member = f"RewardsPanel/{folder}/.feedback-123/receipts.sqlite3"
            self.assertIsNone(updates._program_path(self.data, member))
        if os.name == "nt":
            self.conn.getresponse.side_effect = [self.response(201, self.receipt)]
            # The account helper normally returns its input if DPAPI fails.
            with patch.object(feedback_store.accounts, "protect", side_effect=lambda value: value):
                result = self.local("/api/feedback/submit", self.form)
            self.assertTrue(result["ok"])
            self.assertFalse(result["stored"])
            self.assertEqual(self.local("/api/feedback/tickets")["tickets"], [])
            for path in self.data.rglob("*"):
                if path.is_file():
                    self.assertNotIn(self.token.encode(), path.read_bytes())
        else:
            self.create()
            database, = self.data.glob(".feedback-*/receipts.sqlite3")
            self.assertEqual(database.stat().st_mode & 0o777, 0o600)
            self.assertEqual(database.parent.stat().st_mode & 0o777, 0o700)
            database.chmod(0o644)
            self.assertFalse(self.local("/api/feedback/tickets")["ok"])

    def fresh_history(self):
        # A fresh interpreter must be able to read the local history without the network.
        script = """
import http.client, json, os, sys
from unittest.mock import patch
sys.path[:0] = [sys.argv[1], os.path.join(sys.argv[1], 'panel')]
with patch.object(http.client, 'HTTPSConnection', side_effect=AssertionError('unexpected network')):
    import server
    print(json.dumps(server.hub_tickets()))
"""
        result = subprocess.run([sys.executable, "-B", "-X", "utf8", "-c", script, str(root)],
                                env={**os.environ, "REWARDS_DATA_DIR": str(self.data)},
                                capture_output=True, check=True, timeout=30)
        self.assertNotIn(self.token.encode(), result.stdout + result.stderr)
        tickets = self.local("/api/feedback/tickets")
        self.assertEqual(json.loads(result.stdout), tickets)
        return tickets["tickets"]

    def test_restart_and_exports(self):
        self.create()
        row, = self.fresh_history()
        self.assertEqual((row["code"], row["type"], row["status"]), (self.code, "登录问题", "open"))
        self.assertTrue(row["summary"])
        self.assertEqual((row["createdAt"], row["updatedAt"], row["unreadCount"]), (self.created, self.created, 0))
        self.conn.request.assert_not_called()
        config = self.data / "config.json"
        config.write_text("{}", encoding="utf-8")
        with patch.object(server, "ROOT", self.data), patch.object(server, "CONFIG_FILE", config):
            backup = self.local("/api/settings/backup")
            self.assertTrue(backup["ok"], backup)
            for value in (backup["backup"], self.local("/api/diagnostics"), self.local("/api/feedback?report=1")):
                self.assertNotIn(self.code, json.dumps(value))
        for path in self.data.rglob("*"):
            if path.is_file():
                data = path.read_bytes()
                if os.name == "nt" or path.suffix in (".bak", ".log", ".tmp"):
                    self.assertNotIn(self.token.encode(), data)
                self.assertNotIn(self.form["description"].encode(), data)

    def sync(self, status="in_progress", *, updated=None, **fields):
        echo = self.detail(status, **fields)
        if updated is not None:
            echo["ticket"]["updatedAt"] = updated
        self.conn.getresponse.side_effect = [self.response(200, echo)]
        result = self.action("ticket")
        self.assertTrue(result["ok"], result)
        self.check_remote("GET")
        return result

    def test_author_receipts_change_without_new_messages_or_timestamp(self):
        self.create()
        pending = self.sync("open", messages=[], unreadCount=0, authorReadAt=None, authorLastSeen=0)
        self.assertIsNone(pending["authorReadAt"])
        self.assertEqual(pending["ticket"]["status"], "open")
        stamp = self.created + 10
        opened = self.sync(messages=[], unreadCount=0, authorReadAt=stamp, authorLastSeen=0)
        self.assertEqual((opened["ticket"]["status"], opened["authorReadAt"]), ("in_progress", stamp))
        self.assertEqual(opened["messages"], [])
        # User read admin #11, author has not read user #14 yet, admin #21 is unread.
        fields = dict(lastSeen=11, unreadCount=1, authorReadAt=stamp)
        before = self.sync(authorLastSeen=0, **fields)
        after = self.sync(authorLastSeen=14, **fields)
        self.assertEqual(before["messages"], after["messages"])
        self.assertEqual(before["ticket"]["updatedAt"], after["ticket"]["updatedAt"])
        self.assertEqual((before["authorLastSeen"], after["authorLastSeen"]), (0, 14))
        legacy = self.sync(lastSeen=11, unreadCount=1)
        for row in (after["ticket"], legacy["ticket"], *self.fresh_history()):
            self.assertEqual((row["authorReadAt"], row["authorLastSeen"]), (stamp, 14))
            self.assertEqual((row["lastSeen"], row["unreadCount"]), (11, 1))
            self.assertFalse(row["progressUnread"])

    def test_legacy_echo_does_not_invent_read_times_or_enable_attachments(self):
        self.create()
        for extra, expected in (({}, False), ({"attachmentsEnabled": "true"}, False),
                                ({"attachmentsEnabled": True}, True)):
            detail = self.sync(attachments=[{"url": self.token}], **extra)
            self.assertIs(detail["attachmentsEnabled"], expected)
            self.assertIsNone(detail.get("authorReadAt"))
            self.assertIsNone(detail["ticket"].get("authorReadAt"))
            self.assertNotIn("attachments", detail)

    def test_fix_without_reply_is_local_and_persistent(self):
        self.create()
        version = self.created + 300
        fixed = self.sync("fixed", messages=[], unreadCount=0, authorReadAt=None, authorLastSeen=0)
        self.assertEqual(fixed["messages"], [])
        self.assertEqual(fixed["ticket"]["progressId"], version)
        self.assertTrue(fixed["ticket"]["progressUnread"])
        self.conn.request.reset_mock()
        row, = self.fresh_history()
        self.assertTrue(row["progressUnread"])
        self.assertEqual((row["unreadCount"], row["lastSeen"]), (0, 0))
        for invalid in (True, 0, str(version), version + 1):
            self.action("progress", progressId=invalid)
            self.assertTrue(self.local("/api/feedback/tickets")["tickets"][0]["progressUnread"])
        ack = self.action("progress", progressId=version)
        self.assertTrue(ack["ok"], ack)
        self.assertFalse(ack["ticket"]["progressUnread"])
        row, = self.fresh_history()
        self.assertFalse(row["progressUnread"])
        self.assertGreater(row["lastProgressSeen"], 0)
        self.assertEqual(row["lastProgressSeen"], ack["ticket"]["lastProgressSeen"])
        self.conn.request.assert_not_called()
        # A new reply on an already acknowledged fix must not reissue the fix reminder.
        same = self.sync("fixed", updated=version + 80)
        self.assertEqual(same["unreadCount"], 2)
        self.assertFalse(same["ticket"]["progressUnread"])

    def test_reply_and_fix_have_independent_read_positions(self):
        self.create()
        stamp = self.created + 5
        fixed = self.sync("fixed", authorReadAt=stamp, authorLastSeen=14)
        ticket = fixed["ticket"]
        self.assertTrue(ticket["progressUnread"])
        self.assertEqual(ticket["unreadCount"], 2)
        self.conn.getresponse.side_effect = [self.response(200, {"ok": True, "lastSeen": 11, "unreadCount": 1})]
        self.assertTrue(self.action("read", messageId=11)["ok"])
        row, = self.local("/api/feedback/tickets")["tickets"]
        self.assertTrue(row["progressUnread"])
        progress = self.action("progress", progressId=ticket["progressId"])["ticket"]
        self.assertEqual((progress["unreadCount"], progress["lastSeen"]), (1, 11))
        self.assertFalse(progress["progressUnread"])
        self.conn.getresponse.side_effect = [
            self.response(200, {"ok": True, "lastSeen": 21, "unreadCount": 0}),
            self.response(201, {"ok": True, "messageId": 31, "createdAt": self.created + 400, "status": "open"})]
        self.assertTrue(self.action("read", messageId=21)["ok"])
        sent = self.action("reply", body="复测仍需调整", consent=True)
        self.assertEqual(sent["status"], "open")
        row, = self.local("/api/feedback/tickets")["tickets"]
        self.assertEqual((row["status"], row["authorLastSeen"], row["lastSeen"]), ("open", 14, 21))
        messages = fixed["messages"] + [{"author": "user", "id": 31, "body": "复测仍需调整",
                                         "created_at": self.created + 400}]
        fields = dict(messages=messages, lastSeen=21, unreadCount=0, authorReadAt=stamp)
        pending = self.sync("open", updated=self.created + 400, authorLastSeen=14, **fields)
        seen = self.sync("open", updated=self.created + 400, authorLastSeen=31, **fields)
        self.assertEqual((pending["authorLastSeen"], seen["authorLastSeen"]), (14, 31))
        self.assertEqual((seen["authorReadAt"], seen["lastSeen"]), (stamp, 21))
        again = self.sync("fixed", updated=self.created + 500, authorLastSeen=31, **fields)
        self.assertTrue(again["ticket"]["progressUnread"])
        self.assertEqual(again["ticket"]["progressId"], self.created + 500)
        self.action("progress", progressId=ticket["progressId"])
        row, = self.local("/api/feedback/tickets")["tickets"]
        self.assertTrue(row["progressUnread"], "A delayed acknowledgment cleared a newer fix")

    def test_account_scope_cannot_be_overridden_by_a_receipt_code(self):
        hub = server.feedback_hub
        first = hashlib.sha256(b"first").hexdigest()
        second = hashlib.sha256(b"second").hexdigest()
        payload = {"appId": "rewards", "summary": "账户专属反馈", "description": "测试详情", "kind": "bug"}
        self.conn.getresponse.side_effect = [self.response(201, self.receipt)]
        self.assertTrue(hub.submit(self.data, payload, "其他", owner=first)["stored"])
        self.assertNotIn(first.encode(), self.conn.request.call_args.args[2])
        rows = hub.tickets(self.data, owner=first)["tickets"]
        self.assertEqual([row["code"] for row in rows], [self.code])
        self.assertNotIn(first, json.dumps(rows))
        self.assertNotIn(self.token, json.dumps(rows))
        self.conn.request.reset_mock()
        for owner in ("", second):
            self.assertEqual(hub.tickets(self.data, owner=owner)["tickets"], [])
            for action, params in (("ticket", {}), ("ticket", {"owner": first}), ("read", {"messageId": 11}),
                                   ("progress", {"progressId": self.created}),
                                   ("reply", {"body": "不同账号", "consent": True})):
                result = hub.ticket(self.data, action, {"code": self.code, **params}, server.feedback_text, owner=owner)
                self.assertFalse(result["ok"], result)
                self.assertNotIn(self.token, json.dumps(result))
        self.conn.request.assert_not_called()

    def test_proxy_only_tunnels_to_echo_and_respects_bypass(self):
        self.create()
        self.proxies.return_value = {"https": "http://proxy.invalid:3128"}
        with patch.object(server.feedback_hub, "proxy_bypass", return_value=False) as bypass:
            self.conn.getresponse.side_effect = [self.response(200, self.detail()), self.response(200, self.detail())]
            self.assertTrue(self.action("ticket")["ok"])
            self.connect.assert_called_with("proxy.invalid", 3128, timeout=10)
            self.conn.set_tunnel.assert_called_once_with(server.feedback_hub.HOST, 443)
            self.assertEqual(self.conn.request.call_args.args[3]["X-Ticket-Token"], self.token)
            bypass.return_value = True
            self.assertTrue(self.action("ticket")["ok"])
            self.connect.assert_called_with(server.feedback_hub.HOST, timeout=10)
            self.assertEqual(self.conn.set_tunnel.call_count, 1)

    def test_panel_switch_keeps_old_receipts_separate(self):
        self.create()
        with patch.object(server.acct, "load", return_value={"active": "first@example.invalid"}) as account:
            self.assertTrue(self.local("/api/feedback/tickets")["hasLocal"])
            legacy = self.local("/api/feedback/tickets?scope=local")["tickets"]
            self.assertEqual([r["code"] for r in legacy], [self.code])
            self.assertFalse(self.action("ticket")["ok"])
            self.conn.request.assert_not_called()
            new = {**self.receipt, "ticketCode": "FP-AAAA-1111"}
            self.conn.getresponse.side_effect = [self.response(201, new)]
            self.assertTrue(self.local("/api/feedback/submit", self.form)["stored"])
            self.assertNotIn(b"first@example.invalid", self.conn.request.call_args.args[2])
            account.return_value = {"active": "second@example.invalid"}
            self.assertEqual(self.local("/api/feedback/tickets")["tickets"], [])
            self.assertFalse(self.local("/api/feedback/ticket", {"code": new["ticketCode"]})["ok"])
            account.return_value = {"active": "FIRST@example.invalid"}
            current = self.local("/api/feedback/tickets")["tickets"]
            self.assertEqual([r["code"] for r in current], [new["ticketCode"]])

    def test_preload_partial_read_and_delayed_response(self):
        self.create()
        updated = self.detail()
        updated["messages"][0]["body"] += " " + self.token
        self.conn.getresponse.side_effect = [
            self.response(200, updated), self.response(200, {"ok": True, "lastSeen": 11, "unreadCount": 1}),
            self.response(200, self.detail())]
        detail = self.action("ticket")
        self.assertEqual(detail["ticket"]["description"], self.form["description"])
        self.assertEqual([m["id"] for m in detail["messages"]], [11, 14, 21])
        self.check_remote("GET")
        row, = self.local("/api/feedback/tickets")["tickets"]
        self.assertEqual((row["unreadCount"], row["updatedAt"]), (2, self.created + 300))
        for invalid in (True, 0, 1, 14, 100, self.created, "21"):
            self.assertFalse(self.action("read", messageId=invalid)["ok"])
        self.assertEqual(self.conn.request.call_count, 1)
        seen = self.action("read", messageId=11)
        self.check_remote("POST", "/read", {"messageId": 11})
        self.assertEqual((seen["lastSeen"], seen["unreadCount"]), (11, 1))
        stale = self.action("ticket")
        self.assertEqual((stale["lastSeen"], stale["unreadCount"]), (11, 1))

    def test_read_offline_retries_and_old_echo_fallback(self):
        self.create()
        legacy = self.detail()
        del legacy["lastSeen"], legacy["unreadCount"]
        self.conn.getresponse.side_effect = [
            self.response(200, self.detail()), TimeoutError(self.token),
            self.response(200, self.detail()), self.response(200, {"ok": True, "lastSeen": 11, "unreadCount": 1}),
            self.response(200, legacy), self.response(200, legacy)]
        self.assertTrue(self.action("ticket")["ok"])
        self.assertFalse(self.action("read", messageId=11)["ok"])
        record = feedback_store.get_record(self.data, self.code)
        self.assertEqual((record["lastSeen"], record["pendingRead"]), (0, 11))
        synced = self.action("ticket")
        self.assertEqual((synced["lastSeen"], synced["unreadCount"]), (11, 1))
        self.check_remote("POST", "/read", {"messageId": 11})
        self.assertEqual(self.action("ticket")["unreadCount"], 1)
        self.conn.request.reset_mock()
        self.assertTrue(self.action("read", messageId=21)["ok"])
        self.conn.request.assert_not_called()
        self.assertEqual(self.action("ticket")["unreadCount"], 0)

    def test_reply_redaction_confirmation_and_reopen(self):
        self.create()
        text = "复测仍出错\nCookie: fixture\nexample@example.invalid"
        for invalid in ("", " " * 10, "📌" * 1001):
            self.assertFalse(self.action("reply", body=invalid, consent=True)["ok"])
        self.assertFalse(self.action("reply", body="未确认", consent=False)["ok"])
        clean = self.action("reply", body=text, consent=True)
        self.assertFalse(clean["ok"])
        self.assertEqual(clean["body"], server.feedback_text(text))
        self.conn.request.assert_not_called()
        for i, status in enumerate(("fixed", "closed")):
            with self.subTest(status=status):
                detail = self.detail(status)
                detail["ticket"]["updatedAt"] += i * 200
                submitted = {"ok": True, "messageId": 30 + i, "status": "open", "createdAt": self.created + 400 + i * 200}
                self.conn.getresponse.side_effect = [
                    self.response(200, detail), self.response(429, {"error": self.token}), self.response(201, submitted)]
                self.assertEqual(self.action("ticket")["ticket"]["status"], status)
                self.assertFalse(self.action("reply", body=clean["body"], consent=True)["ok"])
                sent = self.action("reply", body=clean["body"], consent=True)
                self.assertTrue(sent["ok"], sent)
                self.assertEqual((sent["status"], sent["messageId"]), ("open", submitted["messageId"]))
                self.check_remote("POST", "/reply", {"body": clean["body"]})
                row, = self.local("/api/feedback/tickets")["tickets"]
                self.assertEqual((row["status"], row["updatedAt"]), ("open", submitted["createdAt"]))

    def test_bad_receipts_and_no_private_lookup_by_number(self):
        self.assertFalse(self.action("ticket")["ok"])
        for code in (self.code, "invalid", "", None):
            self.assertFalse(self.action("ticket", code=code, token=self.token)["ok"])
        self.connect.assert_not_called()
        for override in ({"appId": "other"}, {"ticketCode": "not-a-code"}, {"token": ""}, {"token": "z" * 48}):
            self.conn.getresponse.side_effect = [self.response(201, {**self.receipt, **override})]
            result = self.local("/api/feedback/submit", self.form)
            self.assertEqual(result["ok"], "token" in override)
            self.assertFalse(result.get("stored"))
        self.assertEqual(self.local("/api/feedback/tickets")["tickets"], [])
        self.conn.request.reset_mock()
        self.conn.getresponse.side_effect = [self.response(201, self.receipt)]
        with patch.object(feedback_store, "put_record", side_effect=feedback_store.StoreError(self.token)):
            outcome = self.local("/api/feedback/submit", self.form)
        self.assertTrue(outcome["ok"])
        self.assertEqual(outcome["ticketCode"], self.code)
        self.assertFalse(outcome["stored"])
        self.assertTrue(outcome["msg"])
        self.assertEqual(self.conn.request.call_count, 1)

    def test_invalid_details_keep_local_receipt(self):
        self.create()
        self.conn.getresponse.side_effect = [TimeoutError(self.token)]
        outcome = self.action("reply", body="更新后的复测结果", consent=True)
        self.assertFalse(outcome["ok"])
        self.assertTrue(outcome["uncertain"])
        self.assertEqual(self.conn.request.call_count, 1)
        for key, value in (("appId", "other"), ("code", "FP-1234-1234")):
            detail = self.detail()
            detail["ticket"][key] = value
            self.conn.getresponse.side_effect = [self.response(200, detail)]
            self.assertFalse(self.action("ticket")["ok"])
        for status in (403, 429, 503):
            self.conn.getresponse.side_effect = [self.response(status, {"msg": self.token})]
            self.assertFalse(self.action("ticket")["ok"])
        row, = self.local("/api/feedback/tickets")["tickets"]
        self.assertEqual((row["code"], row["status"]), (self.code, "open"))

    def test_double_click_sends_only_once(self):
        import threading
        from concurrent.futures import ThreadPoolExecutor

        def overlap(path, body, reply):
            started, release = threading.Event(), threading.Event()

            def pending():
                started.set()
                if not release.wait(5):
                    raise TimeoutError()
                return self.response(201, reply)

            self.conn.request.reset_mock()
            self.conn.getresponse.side_effect = pending
            with ThreadPoolExecutor(max_workers=1) as pool:
                first = pool.submit(self.local, path, body)
                try:
                    self.assertTrue(started.wait(5))
                    self.assertFalse(self.local(path, body)["ok"])
                finally:
                    release.set()
                self.assertTrue(first.result(timeout=5)["ok"])
            self.assertEqual(self.conn.request.call_count, 1)

        overlap("/api/feedback/submit", self.form, self.receipt)
        overlap("/api/feedback/reply", {"code": self.code, "body": "补充说明", "consent": True},
                {"ok": True, "messageId": 33, "status": "open", "createdAt": self.created + 500})


class AppearanceTests(unittest.TestCase):
    def test_unrelated_preferences_do_not_switch_material(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(server, "PREFS_FILE", Path(directory) / "prefs.json"):
            self.assertEqual(server.get_prefs()["finish"], "minimal")
            server.save_prefs({"win": {"w": 1440, "h": 900}})
            self.assertEqual(server.get_prefs()["finish"], "minimal")
            for choice in ("liquid", "minimal"):
                self.assertTrue(server.set_prefs({"finish": choice})["ok"])
                server.save_prefs({"theme": "dark"})
                self.assertEqual(server.get_prefs()["finish"], choice)
            server.PREFS_FILE.write_text('{"finish":"silver"}', encoding="utf-8")
            self.assertEqual(server.get_prefs()["finish"], "liquid")


class DesktopTests(unittest.TestCase):
    def test_backdrop_only_exposes_window_when_dwm_succeeds(self):
        with patch.object(desktop, "native_glass_supported", return_value=False):
            self.assertFalse(desktop.set_glass_backdrop(123, False, True))
        with patch.object(desktop, "native_glass_supported", return_value=True), \
                patch.object(desktop, "system_transparency_enabled", return_value=True) as transparency, \
                patch.object(desktop.ctypes, "windll") as dll:
            dwm = dll.dwmapi
            attrs = []

            def attribute(handle, key, value, size):
                attrs.append((key, value._obj.value))
                return 0

            dwm.DwmSetWindowAttribute.side_effect = attribute
            dwm.DwmExtendFrameIntoClientArea.return_value = 0
            self.assertTrue(desktop.set_glass_backdrop(123, True, True))
            self.assertEqual(attrs, [(20, 1), (38, 3)])
            self.assertFalse(desktop.set_glass_backdrop(123, False, False))
            self.assertEqual(attrs[-2:], [(20, 0), (38, 1)])
            transparency.return_value = False
            self.assertFalse(desktop.set_glass_backdrop(123, False, True))
            self.assertEqual(attrs[-1], (38, 1))
            transparency.return_value = True
            dwm.DwmExtendFrameIntoClientArea.return_value = -1
            self.assertFalse(desktop.set_glass_backdrop(123, True, True))

    def setUp(self):
        desktop.STATE.update(hidden=False, quitting=False)
        desktop.PREFS.unlink(missing_ok=True)
        self.window = Mock(x=-1250, y=40, width=1150, height=710, fullscreen=False)
        self.window.native.WindowState = "Normal"
        self.api = desktop.Api()
        self.api.attach(self.window)
        self.tray = Mock()
        self.tray.start.return_value = True
        self.stop = self.enterContext(patch.object(desktop, "stop_task"))
        self.alert = self.enterContext(patch.object(desktop.ctypes, "windll")).user32.MessageBoxW
        self.enterContext(patch.object(desktop, "_log"))

    def test_first_alt_f4_and_always_ask(self):
        for prefs in ({}, {"askOnClose": True, "keepInTray": False}):
            server.save_prefs(prefs)
            with patch.object(desktop.threading, "Thread") as worker:
                self.assertFalse(self.api._on_closing(self.tray))
                self.assertEqual(worker.call_args.kwargs["target"], self.api._ask_close)
                worker.return_value.start.assert_called_once()
        self.tray.start.assert_not_called()
        self.stop.assert_not_called()

    def test_explicit_choice_is_consumed_once(self):
        server.save_prefs({"askOnClose": True, "keepInTray": False})
        self.api.close("tray")
        self.assertFalse(self.api._on_closing(self.tray))
        self.assertIsNone(self.api._choice)
        self.assertTrue(desktop.STATE["hidden"])
        self.window.hide.assert_called_once()
        self.assertEqual(desktop.close_policy(), "ask")
        self.stop.assert_not_called()

    def test_confirmation_when_page_unavailable(self):
        self.window.evaluate_js.return_value = False
        self.alert.return_value = 2
        self.api._ask_close("first")
        self.window.destroy.assert_not_called()
        self.assertEqual(desktop.close_policy(), "first")

    def test_tray_failure_keeps_tasks_unless_exit_confirmed(self):
        server.save_prefs({"keepInTray": True})
        self.tray.start.return_value = False
        self.alert.return_value = 7
        self.assertFalse(self.api._on_closing(self.tray))
        self.window.hide.assert_not_called()
        self.stop.assert_not_called()
        self.assertFalse(desktop.STATE["quitting"])
        self.alert.return_value = 6
        self.assertTrue(self.api._on_closing(self.tray))
        self.stop.assert_called_once()

    def test_shutdown_bypasses_tray(self):
        server.save_prefs({"keepInTray": True})
        self.assertTrue(self.api._on_closing(self.tray, allow_tray=False))
        self.tray.start.assert_not_called()
        self.stop.assert_called_once()

    def test_explorer_restart_recovery(self):
        tray = windows_tray.Tray(desktop.ICO, Mock(), None, None, None, None, Mock(), open_rewards=None)
        tray.registered = True
        with patch.object(tray, "_add_icon", side_effect=windows_tray.Win32Error(1, "test", "error")), \
                patch.object(windows_tray.threading, "Thread") as worker:
            tray._restore_icon()
            self.assertFalse(tray.registered)
            self.assertEqual(worker.call_args.kwargs["target"], tray.open_panel)
            worker.return_value.start.assert_called_once()

    def test_tray_does_not_promise_an_incorrect_schedule_action(self):
        status = {"participation": "automatic", "mode": "daily", "daemonAlive": True, "nextRun": "12:05"}
        tray = windows_tray.Tray(desktop.ICO, Mock(), lambda: status, None, None, Mock(), Mock(), open_rewards=None)
        with patch.object(windows_tray, "win32gui") as gui:
            gui.GetCursorPos.return_value = (0, 0)
            gui.TrackPopupMenu.return_value = 0
            for participation, alive, expected in (("automatic", True, "下次运行"),
                                                   ("reminder", True, "下次提醒"),
                                                   ("browser", True, "下次计划"),
                                                   ("automatic", False, "下次计划")):
                with self.subTest(participation=participation, alive=alive):
                    status.update(participation=participation, daemonAlive=alive)
                    gui.AppendMenu.reset_mock()
                    tray._menu()
                    self.assertIn(expected + "：12:05", [call.args[3] for call in gui.AppendMenu.call_args_list])

    def test_position_and_work_area(self):
        primary = (0, 0, 1600, 960)
        left = (-1400, 0, 0, 850)
        saved = (-1250, 40, 1150, 710)
        self.assertEqual(desktop.fit_geometry(*saved, [primary, left]), saved)
        self.assertEqual(desktop.fit_geometry(*saved, [primary]), (225, 125, 1150, 710))
        self.assertEqual(desktop.fit_geometry(-32000, -32000, 1320, 900, [(0, 0, 980, 640)]),
                         (0, 0, 980, 640))
        self.assertEqual(desktop.fit_geometry(450, -100, 1200, 820, [primary]), (400, 0, 1200, 820))

    def test_geometry_preserves_normal_window(self):
        server.save_prefs({"theme": "dark", "winDelta": {"w": 25, "h": 25}})
        desktop.save_geometry(self.window)
        self.window.x = -32000
        for state in ("Maximized", "Minimized", "Normal"):
            self.window.native.WindowState = state
            desktop.save_geometry(self.window)
        self.assertEqual(server._read_prefs()["win"], {"x": -1250, "y": 40, "w": 1150, "h": 710})
        self.assertEqual(server._read_prefs()["theme"], "dark")

    def test_frameless_size_does_not_shrink_on_restart(self):
        self.enterContext(patch.object(desktop, "work_areas", return_value=[(0, 0, 1920, 1080)]))
        form = self.window.native
        for scale, requested in ((1, (1440, 900)), (1.25, (1440, 900)), (1.25, (1203, 781))):
            with self.subTest(scale=scale, requested=requested):
                desktop.PREFS.unlink(missing_ok=True)
                if requested != desktop.DEFAULT_SIZE:
                    server.save_prefs({"win": {"w": requested[0], "h": requested[1]}})
                form._scale = scale
                for _ in range(4):
                    x, y, w, h = desktop.load_geometry()
                    self.assertEqual((w, h), requested)
                    form.Left, form.Top = int(x * scale), int(y * scale)
                    # WinForms initially sizes a decorated form and then removes its border.
                    form.Width, form.Height = int(w * scale) - 19, int(h * scale) - 48
                    form.SetBounds.reset_mock()
                    desktop.restore_frameless_size(self.window, w, h)
                    left, top, form.Width, form.Height = form.SetBounds.call_args.args
                    self.assertEqual((left, top), (form.Left, form.Top))
                    desktop.restore_frameless_size(self.window, w, h)
                    form.SetBounds.assert_called_once()
                    self.window.x, self.window.y = x, y
                    self.window.width, self.window.height = int(form.Width / scale), int(form.Height / scale)
                    desktop.save_geometry(self.window)
                    self.assertEqual((self.window.width, self.window.height), requested)

    def test_frameless_restore_skips_non_normal_windows(self):
        for state, fullscreen in (("Maximized", False), ("Minimized", False), ("Normal", True)):
            self.window.native.WindowState = state
            self.window.fullscreen = fullscreen
            desktop.restore_frameless_size(self.window, 1440, 900)
        self.window.native.SetBounds.assert_not_called()

    def test_os_maximize(self):
        self.window.native.WindowState = "Maximized"
        self.assertFalse(self.api.drag())
        self.api.toggle_max()
        self.window.restore.assert_called_once()
        self.window.maximize.assert_not_called()

    def test_occupied_port_never_opens_panel(self):
        with desktop.DesktopServer(("127.0.0.1", 0), server.Handler) as other, \
                patch.object(desktop, "PORT", other.server_port), patch.object(server, "prepare_backend") as prepare:
            with self.assertRaisesRegex(RuntimeError, str(other.server_port)):
                desktop.start_backend()
            prepare.assert_not_called()

    def test_local_panel_entry(self):
        with patch.object(server, "prepare_backend"):
            listener = desktop.start_backend()
        try:
            with patch.object(desktop, "URL", f"http://127.0.0.1:{listener.server_port}"):
                for chromium in (True, False):
                    with desktop._local_http.open(desktop.page_url(chromium=chromium), timeout=3) as response:
                        self.assertEqual(response.status, 200)
                        self.assertIn("rw_token=test+token", response.headers["Set-Cookie"])
                        self.assertIn(b"closeFromPanel", response.read())
                self.assertIn("closeConfigured", desktop.api("/api/prefs"))
        finally:
            listener.shutdown()
            listener.server_close()

    def test_instance_only_activates_after_ready(self):
        with patch.object(desktop, "start_backend") as start, patch.object(desktop, "activate_existing", return_value=True) as activate:
            def simulate(mark_ready):
                mark_ready()
                return desktop.main()

            with patch.object(desktop, "run_desktop", side_effect=simulate):
                self.assertEqual(desktop.main(), 0)
            start.assert_called_once()
            activate.assert_called_once()


class AccountStoreTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory(dir=sandbox.name))
        self.data = Path(folder)
        self.path = self.data / "accounts.json"
        self.backup = self.data / "accounts.json.bak"
        self.store = server.acct
        self.valid = {"accounts": [{"email": "fixture@example.invalid"}]}
        self.legacy = self.data / ".env"

    def test_first_run(self):
        self.assertEqual(self.store.load(self.data, read_only=True)["accounts"], [])
        self.assertFalse(self.path.exists())
        self.legacy.write_text("ACCOUNT_1_EMAIL=old@example.invalid")
        for readonly in (True, False, False):
            self.assertEqual(self.store.load(self.data, read_only=readonly)["active"], "old@example.invalid")
            self.assertEqual(self.path.exists(), not readonly)
        self.assertFalse(self.backup.exists())

    def test_corruption_is_never_migrated_or_saved_over(self):
        backup = json.dumps(self.valid).encode()
        for legacy in (False, True):
            if legacy:
                self.legacy.write_text("ACCOUNT_1_EMAIL=old@example.invalid")
            for raw in (b'{"accounts":', b'[]', b'{"accounts":{}}', b'{"accounts":[null]}',
                        b'{"accounts":[{}]}', b'{"accounts":[{"email":3}]}',
                        b'{"accounts":[{"email":"a","enabled":"false"}]}',
                        b'{"accounts":[{"email":"a","password":"enc:invalid"}]}'):
                with self.subTest(raw=raw, legacy=legacy):
                    self.path.write_bytes(raw)
                    self.backup.write_bytes(backup)
                    for readonly in (True, False, False):
                        with self.assertRaisesRegex(OSError, "accounts.json"):
                            self.store.load(self.data, read_only=readonly)
                    with self.assertRaises(OSError):
                        self.store.save(self.valid, self.data)
                    self.assertEqual((self.path.read_bytes(), self.backup.read_bytes()), (raw, backup))

    def test_migrate_plaintext_once(self):
        self.valid["accounts"][0]["password"] = "fixture-only"
        self.path.write_text(json.dumps(self.valid))
        original = self.path.read_bytes()
        self.store.load(self.data, read_only=True)
        self.assertEqual(original, self.path.read_bytes())
        self.store.load(self.data)
        encrypted = self.path.read_bytes()
        self.assertIn(b'enc:', encrypted)
        self.assertEqual(self.store.load(self.data)["accounts"][0]["password"], "fixture-only")
        self.assertEqual((self.path.read_bytes(), self.backup.read_bytes()), (encrypted, original))

    def test_io_failure(self):
        self.path.write_text(json.dumps(self.valid))
        self.backup.write_bytes(b'{"accounts":[]}')
        before = self.path.read_bytes(), self.backup.read_bytes()
        with patch.object(Path, "open", side_effect=PermissionError):
            with self.assertRaisesRegex(OSError, "accounts.json"):
                self.store.load(self.data)
        with patch.object(os, "replace", side_effect=PermissionError):
            with self.assertRaises(OSError):
                self.store.save({"accounts": []}, self.data)
        self.assertEqual((self.path.read_bytes(), self.backup.read_bytes()), before)
        self.assertEqual(set(self.data.iterdir()), {self.path, self.backup})

    def test_locked_primary_can_be_retried(self):
        original = json.dumps(self.valid).encode()
        self.path.write_bytes(original)
        with self.path.open("rb"), self.assertRaises(OSError):
            self.store.save({"accounts": []}, self.data)
        self.assertEqual(self.path.read_bytes(), original)
        self.assertEqual(self.backup.read_bytes(), original)
        self.assertEqual(set(self.data.iterdir()), {self.path, self.backup})
        self.store.save({"accounts": []}, self.data)
        self.assertEqual(self.store.load(self.data)["accounts"], [])
        self.assertEqual(self.backup.read_bytes(), original)

    def test_dpapi_error_does_not_reimport_or_write_plaintext(self):
        self.legacy.write_text("ACCOUNT_1_EMAIL=old@example.invalid")
        self.valid["accounts"][0]["password"] = "fixture-only"
        with patch.object(self.store, "protect", side_effect=lambda text: text):
            with self.assertRaises(OSError):
                self.store.save(self.valid, self.data)
        self.assertFalse(self.path.exists())
        self.store.save(self.valid, self.data)
        original = self.path.read_bytes()
        self.assertNotIn(b"fixture-only", original)
        with patch.object(self.store, "unprotect", return_value=""):
            for readonly in (True, False):
                with self.assertRaises(OSError) as error:
                    self.store.load(self.data, read_only=readonly)
                self.assertNotIn("fixture-only", str(error.exception))
                self.assertNotIn("enc:", str(error.exception))
        self.assertEqual(self.path.read_bytes(), original)
        self.assertFalse(self.backup.exists())

    def test_recovered_store_rejects_stale_task_environment(self):
        (self.data / "config.json").write_bytes((root / "app/config.example.json").read_bytes())
        emails = ["first@example.invalid", "second@example.invalid"]
        env = dict(os.environ, REWARDS_DATA_DIR=str(self.data), REWARDS_EXPECTED_ACCOUNTS=json.dumps(emails))
        command = [str(self.store.NODE), "-r", str(root / "task-data.cjs"), "-e", "process.exit(0)"]
        self.legacy.write_text("ACCOUNT_1_EMAIL=old@example.invalid")
        result = subprocess.run(command, cwd=root, env=env, capture_output=True, timeout=15,
                                creationflags=subprocess.CREATE_NO_WINDOW)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("任务账号与当前账号配置不一致", result.stderr.decode("utf-8", "replace"))
        self.legacy.write_text("ACCOUNT_1_EMAIL=second@example.invalid\nACCOUNT_2_EMAIL=first@example.invalid")
        subprocess.run(command, cwd=root, env=env, capture_output=True, timeout=15, check=True,
                       creationflags=subprocess.CREATE_NO_WINDOW)

    def test_orphan_backup(self):
        self.backup.write_text(json.dumps(self.valid))
        self.legacy.write_text("ACCOUNT_1_EMAIL=old@example.invalid")
        with self.assertRaises(OSError):
            self.store.load(self.data)
        self.assertFalse(self.path.exists())

    def test_corrupt_scheduled_run_stops_before_engine(self):
        history = server.run_history
        (self.data / "config.json").write_text("{}")
        self.path.write_bytes(b'{"accounts":')
        self.legacy.write_text("ACCOUNT_1_EMAIL=old@example.invalid")
        with patch.object(history, "node_version", return_value=(True, "test")), \
                patch.object(history, "bundled_browser_available", return_value=True), \
                patch.object(history, "participation", return_value="automatic"), \
                patch.object(history, "_notify"), patch.object(history.subprocess, "Popen") as launch:
            self.assertEqual(history.run(self.data, "daily"), history.PREFLIGHT_EXIT)
            self.assertEqual(history.read(self.data)[0]["reason"], "无法读取账号配置")
            launch.assert_not_called()
        self.assertEqual(self.path.read_bytes(), b'{"accounts":')
        self.assertFalse(self.backup.exists())

    def test_concurrent_add(self):
        from concurrent.futures import ThreadPoolExecutor
        emails = [f"user-{i}@example.invalid" for i in range(12)]
        self.store.load(self.data)
        load, save = self.store.load, self.store.save
        with patch.object(self.store, "load", wraps=lambda: load(self.data)), \
                patch.object(self.store, "save", wraps=lambda data: save(data, self.data)), \
                ThreadPoolExecutor(5) as pool:
            list(pool.map(self.store.add, emails))
        self.assertCountEqual([a["email"] for a in self.store.load(self.data)["accounts"]], emails)


class BrowserInstallTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.browser = self.root / "browser"
        self.home = self.root / "app"
        manifest = self.home / "node_modules/patchright-core/browsers.json"
        manifest.parent.mkdir(parents=True)
        manifest.write_text(json.dumps({"browsers": [
            {"name": "chromium", "revision": "1000"},
            {"name": "chromium-headless-shell", "revision": "1001"}]}))
        self.full = self.browser / "chromium-1000/chrome-win64/chrome.exe"
        self.shell = self.browser / "chromium_headless_shell-1001/chrome-headless-shell-win64/chrome-headless-shell.exe"
        self.enterContext(patch.object(server, "ROOT", self.root))
        self.enterContext(patch.object(server, "BROWSER_ROOT", self.browser))

    def install(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"fixture")
        (path.parents[1] / "INSTALLATION_COMPLETE").touch()

    def test_stale_or_incomplete_browser_is_not_ready(self):
        self.install(self.browser / "chromium-999/chrome-win64/chrome.exe")
        self.full.parent.mkdir(parents=True)
        self.full.touch()
        self.assertEqual(server.browser_version(), "未安装")
        self.assertFalse(server.system_browsers()["chromium"])
        self.assertFalse(server.run_history.bundled_browser_available(self.root, headless=False))
        self.install(self.full)
        self.assertEqual(server.browser_version(), "未安装")
        self.assertEqual(server.system_browsers()["chromium"], str(self.full))
        self.assertFalse(server.browser_preferences()["bundledComplete"])
        self.install(self.shell)
        self.assertEqual(server.browser_version(), "chromium-1000")
        self.assertTrue(server.browser_preferences()["bundledComplete"])

    def test_download_repairs_stale_marker_and_requires_both_engines(self):
        self.install(self.full)
        self.install(self.shell)
        self.shell.unlink()
        download = server.browser_download.BrowserDownload()
        download.state["mode"] = "fixture"
        with patch.object(subprocess, "Popen") as launch:
            proc = launch.return_value.__enter__.return_value
            proc.returncode, proc.stdout = 0, []
            download._run(Path("node"), self.home, self.browser, {})
            self.assertEqual(download.status()["state"], "failed")
            self.assertFalse((self.shell.parents[1] / "INSTALLATION_COMPLETE").exists())
            self.assertTrue((self.full.parents[1] / "INSTALLATION_COMPLETE").exists())
            self.install(self.shell)
            download._run(Path("node"), self.home, self.browser, {})
            self.assertEqual(download.status()["state"], "ready")
            self.shell.unlink()
            stale = download.status()
            self.assertEqual(stale["state"], "failed")
            self.assertNotIn("已安装", stale["message"])
            self.assertIsNone(stale["percent"])
            self.install(self.shell)
            self.assertEqual(download.status()["state"], "ready")

    def test_browser_version_reads_manifest_once(self):
        self.install(self.full)
        self.install(self.shell)
        manifest = self.home / "node_modules/patchright-core/browsers.json"
        with patch.object(Path, "read_bytes", autospec=True, side_effect=Path.read_bytes) as read:
            app = server.build_status()["app"]
            self.assertEqual(app["browser"], "chromium-1000")
            self.assertEqual(app["runtime"]["browserPath"], app["browser"])
            self.assertEqual(sum(call.args == (manifest,) for call in read.call_args_list), 1)


class LoginBalanceTests(unittest.TestCase):
    def test_selftest_counts_only_enabled_sessions(self):
        disabled = {"enabled": False, "loggedIn": True}
        fresh = {"enabled": True, "loggedIn": False, "needsLogin": False}
        expired = dict(fresh, needsLogin=True)
        active = dict(fresh, loggedIn=True)
        for rows, message, ok, neutral in [
            ([], "尚未添加账号", False, True),
            ([disabled], "没有启用的账号", False, True),
            ([disabled, fresh], "尚未登录", False, False),
            ([disabled, expired], "全部需要重新登录", False, False),
            ([fresh, expired], "1 个未登录，1 个需重新登录", False, False),
            ([disabled, active], "1 个已登录", True, False),
        ]:
            with self.subTest(rows=rows), patch.object(server.acct, "summary", return_value={"items": rows}):
                checks = {c["name"]: c for c in server.selftest()["checks"]}
                session = checks["登录会话"]
                self.assertEqual((session["detail"], session["ok"], session.get("info", False)),
                                 (message, ok, neutral))
                self.assertEqual(checks["可用账号"].get("info", False), neutral)

    def test_selftest_optional_browser(self):
        with patch.object(server, "browser_version", return_value="未安装"), \
             patch.object(server, "system_browsers", return_value={"chrome": "chrome.exe", "msedge": ""}):
            for channel in ("chrome", "chromium"):
                with patch.object(server.run_history, "configured_browser_channel", return_value=channel):
                    check = next(c for c in server.selftest()["checks"] if c["name"] == "内置内核")
                    self.assertEqual(check.get("info", False), channel == "chrome")
                    self.assertEqual(check["ok"], channel == "chrome")

    def setUp(self):
        self.email = 'Test@example.invalid'
        self.account = server.acct
        self.balance = server.balance
        self.enterContext(patch.dict(self.account._jobs, {}, clear=True))
        self.enterContext(patch.dict(server._balance_jobs, {}, clear=True))
        desktop.PREFS.unlink(missing_ok=True)
        self.account.save({"active": self.email, "accounts": [{"email": self.email}]})

    def login(self, response):
        def run(args, **options):
            self.assertIn(self.email, args)
            self.assertEqual(options["timeout"], 33 * 60)
            if isinstance(response, Exception):
                raise response
            options["stdout"].write(json.dumps(response).encode())

        with patch.object(self.account.subprocess, "run", side_effect=run), \
                patch.object(self.account.run_history, "engine_browser_channel", return_value="msedge"), \
                patch.object(self.account.threading, "Thread", side_effect=lambda target, daemon: Mock(start=target)):
            result = self.account.start_login(self.email.lower(), existing_only=True)
            self.assertTrue(result["ok"], result)
            self.assertEqual(result["timeout"], self.account.LOGIN_TIMEOUT)
            self.assertFalse(self.account.login_in_progress())
            return self.account.job_status(result["job"])

    def test_login_timeout_releases_slot_and_zero_is_saved(self):
        timed_out = self.login(subprocess.TimeoutExpired("fixture", self.account.LOGIN_TIMEOUT))
        self.assertEqual(timed_out["state"], "failed")
        self.assertIn("超时", timed_out["msg"])
        self.assertIn("登录进程等待超时", self.account.last_login_diagnostic())
        self.assertIn("1980 秒上限", self.account.last_login_diagnostic())
        self.assertNotIn("fixture", self.account.last_login_diagnostic())
        saved = self.login({"ok": True, "stage": "saved", "cookies": 1, "points": 0})
        self.assertTrue(saved["balanceSaved"])
        self.assertEqual(self.account.last_login_diagnostic(), "")
        self.assertEqual(self.balance.recent(server.DATA_DIR)[self.email.lower()]["balance"], 0)

    def test_login_missing_balance_and_proxy_failure(self):
        saved = self.login({"ok": True, "stage": "saved", "cookies": 1, "points": None})
        self.assertEqual(saved["state"], "saved")
        self.assertFalse(saved["balanceSaved"])
        result = self.login({"ok": False, "reason": "proxy_auth"})
        self.assertEqual(result["msg"], self.balance.MESSAGES["proxy_auth"])

    def login_report(self, path="/api/feedback"):
        request = Mock(path=path)
        with patch.object(server, "ROOT", server.DATA_DIR):
            server.Handler._route_get(request)
        status, body, _ = request._send.call_args.args
        self.assertEqual(status, 200)
        return json.loads(body)

    def test_login_failure_report_and_recovery(self):
        self.assertEqual(self.login_report()["loginDiagnostic"], "")
        step = {"stage": "primary", "status": 503, "reason": "network"}
        result = self.login({"ok": False, "reason": "network", "diagnostic": {
            "stage": "confirm", "browser": "chrome", "trace": [
                {"stage": "rewards", "status": 200}, step, step,
                {"stage": "flyout", "code": "ERR_CONNECTION_RESET"}, step]}})
        self.assertEqual(result["state"], "failed")
        self.assertNotIn("_diagnostic", result)
        self.assertTrue(result["confirmationPending"])
        self.assertIn("确认", result["msg"])
        self.assertIn("503", result["msg"])
        self.assertNotIn("TUN", result["msg"])
        feedback = self.login_report()
        self.assertNotIn("report", feedback)
        summary = feedback["loginDiagnostic"]
        self.assertRegex(summary, r"^最近一次登录异常.*\d{4}-\d\d-\d\d \d\d:\d\d:\d\d")
        for label in ("确认", "Chrome", "HTTP 503", "ERR_CONNECTION_RESET"):
            self.assertEqual(summary.count(label), 1, summary)
        self.assertNotIn(self.email, summary)
        self.assertEqual(server.feedback_text(summary), summary)
        for path in ("/api/diagnostics", "/api/feedback?report=1"):
            self.assertEqual(self.login_report(path)["report"].count(summary), 1)
        run = {"id": 7, "mode": "engine", "startedAt": 1, "source": "manual", "status": "failed",
               "scheduleKind": "", "exitCode": 1, "engineBrowser": "msedge", "startupHelp": None,
               "script": None, "reason": "", "accounts": []}
        with patch.object(server, "run_record", return_value=run):
            scoped = self.login_report("/api/feedback?run=7&report=1")
            self.assertEqual(scoped["loginDiagnostic"], "")
            self.assertNotIn(summary, scoped["report"])
        with patch.object(server, "run_record", return_value=None):
            self.assertEqual(self.login_report("/api/feedback?run=7")["loginDiagnostic"], "")
        self.login({"ok": True, "stage": "saved", "cookies": 1, "points": None, "balanceReason": "network"})
        self.assertEqual(self.login_report()["loginDiagnostic"], "")
        self.assertNotIn(summary, self.login_report("/api/diagnostics")["report"])
        self.assertNotIn(summary, str(self.account._jobs))

    def test_login_message_uses_failing_stage(self):
        for reason, stage, word in (
                ("network", "rewards", "域名解析"), ("network", "confirm", "连接中断"),
                ("verification", "confirm", "验证"), ("timeout", "signin", "超时"),
                ("forbidden", "signin", "403"), ("unconfirmed", "confirm", "无法确认")):
            with self.subTest(reason=reason, stage=stage):
                result = self.login({"ok": False, "reason": reason, "diagnostic": {
                    "stage": stage, "browser": "chromium",
                    "trace": [{"stage": "rewards", "code": "EAI_AGAIN"},
                              {"stage": "primary", "code": "ERR_CONNECTION_RESET"}]}})
                self.assertIn(word, result["msg"])
                self.assertEqual(result["confirmationPending"],
                                 stage == "confirm" and reason in ("network", "timeout", "unconfirmed"))
                self.assertNotIn("TUN", result["msg"])
                self.assertIn("Chromium", self.account.last_login_diagnostic())

    def test_login_diagnostic_accepts_only_known_fields(self):
        private = "https://private.invalid/secret"
        result = self.login({"ok": False, "error": private, "reason": "network", "diagnostic": {
            "stage": "signin", "browser": "msedge", "profile": private, "trace": [
                {"stage": private, "status": 507, "code": "ERR_FAILED"},
                {"stage": "signin", "status": 900, "reason": private, "code": "ERR_NAME_NOT_RESOLVED"},
                {"stage": "primary", "code": "ERR_" + private, "reason": [], "status": "403"},
                {"stage": [], "reason": {}, "code": []}, None]}})
        self.assertIn("登录页", result["msg"])
        self.assertIn("域名", result["msg"])
        summary = self.login_report()["loginDiagnostic"]
        self.assertIn("Edge", summary)
        self.assertIn("ERR_NAME_NOT_RESOLVED", summary)
        for word in ("private", "507", "900", "403", "ERR_FAILED"):
            self.assertNotIn(word, result["msg"] + summary)
        malformed = self.login({"ok": False, "error": private, "reason": ["network"],
                                "diagnostic": {"stage": {}, "browser": private, "trace": private}})
        self.assertEqual(malformed["state"], "failed")
        self.assertNotIn("private", str(self.account._jobs))
        self.assertNotIn("ERR_NAME_NOT_RESOLVED", self.login_report()["loginDiagnostic"])
        legacy = self.login({"ok": False, "error": "登录窗口已关闭"})
        self.assertEqual(legacy["msg"], "登录窗口已关闭")

    def test_login_window_diagnostic_and_timeout(self):
        diagnostic = {"stage": "confirm", "browser": "msedge", "endReason": "wait_timeout",
                      "elapsedSeconds": 1800, "openPages": 1, "originalClosed": True, "inputPending": True,
                      "trace": [{"stage": "primary", "reason": "network", "status": 503}]}
        result = self.login({"ok": False, "error": "登录等待超时，请重试", "diagnostic": diagnostic})
        self.assertEqual(result["msg"], "登录等待超时，请重试")
        self.assertFalse(result["confirmationPending"])
        summary = self.login_report()["loginDiagnostic"]
        for word in ("登录等待超时", "耗时 1800 秒", "剩余登录页 1 个", "原登录页已关闭", "仍有输入或验证提示", "HTTP 503"):
            self.assertEqual(summary.count(word), 1, summary)
        self.assertEqual(server.feedback_text(summary), summary)
        self.assertIn(summary, self.login_report("/api/diagnostics")["report"])

        blank = self.login({"ok": False, "error": "登录页面加载超时，请重试", "diagnostic": {
            "stage": "confirm", "endReason": "page_load_timeout", "openPages": 1, "elapsedSeconds": 32}})
        self.assertEqual(blank["msg"], "登录页面加载超时，请重试")
        self.assertIn("剩余登录页 1 个", self.login_report()["loginDiagnostic"])

        for end, error in (("pages_closed", "登录窗口已关闭"), ("browser_disconnected", "登录浏览器已断开")):
            with self.subTest(end=end):
                result = self.login({"ok": False, "error": error, "diagnostic": {
                    "stage": "confirm", "endReason": end, "elapsedSeconds": 0, "openPages": 0,
                    "originalClosed": True, "inputPending": False}})
                self.assertEqual(result["msg"], error)
                summary = self.login_report()["loginDiagnostic"]
                for word in (error, "耗时 0 秒", "剩余登录页 0 个", "未检测到输入或验证提示"):
                    self.assertEqual(summary.count(word), 1, summary)

    def test_login_window_diagnostic_rejects_untrusted_values(self):
        payload = {"reason": "unconfirmed"}
        expected = self.account._login_failure(payload)
        private = "https://private.invalid/secret"
        for value in (True, False, -1, self.account.LOGIN_TIMEOUT + 1, 0.5, "2", private, [], {}):
            with self.subTest(value=value):
                diagnostic = {"elapsedSeconds": value, "openPages": value, "endReason": value,
                              "originalClosed": 1, "inputPending": private, "text": private}
                self.assertEqual(self.account._login_failure({**payload, "diagnostic": diagnostic}), expected)
        _, summary = self.account._login_failure({**payload, "diagnostic": {
            "endReason": "browser_error", "openPages": 101, "originalClosed": False, "inputPending": 0}})
        self.assertIn("浏览器异常", summary)
        self.assertIn("原登录页仍打开", summary)
        self.assertNotIn("剩余登录页", summary)
        self.assertNotIn("输入", summary)

    def test_login_saves_session_independently_of_unverified_points(self):
        self.email = "Pending@example.invalid"
        self.account.save({"active": self.email, "accounts": [{"email": self.email}]})
        self.balance.save(server.DATA_DIR, self.email, 2107, 1, "online")
        before = self.balance.recent(server.DATA_DIR)[self.email.lower()]
        for reason in ("network", "rate_limited"):
            saved = self.login({"ok": True, "stage": "saved", "cookies": 1,
                                "points": None, "balanceReason": reason})
            self.assertEqual(saved["state"], "saved")
            self.assertFalse(saved["balanceSaved"])
            self.assertEqual(saved["deferSync"], reason == "rate_limited")
            self.assertIn("待确认", saved["msg"])
            self.assertEqual(self.balance.recent(server.DATA_DIR)[self.email.lower()], before)
        with patch.object(self.account, "_session_rows", return_value={self.email.lower(): {"desktop": 10}}), \
                patch.object(server.threading, "Thread") as worker, \
                patch.object(self.balance, "read", side_effect=self.balance.SyncError("balance_pending")):
            self.assertTrue(server.start_balance_sync(self.email)["ok"])
            worker.call_args.kwargs["target"]()
            status = server.build_status()
            self.assertEqual(status["balanceSync"]["reason"], "balance_pending")
            self.assertTrue(status["accounts"]["items"][0]["loggedIn"])
            self.assertEqual(self.balance.recent(server.DATA_DIR)[self.email.lower()], before)
        for value in [840, 0]:
            saved = self.login({"ok": True, "stage": "saved", "cookies": 1, "points": value})
            self.assertTrue(saved["balanceSaved"])
            self.assertEqual(self.balance.recent(server.DATA_DIR)[self.email.lower()]["balance"], value)

    def test_account_removal_during_login_is_atomic(self):
        other = "other@example.invalid"
        self.account.add(other)
        self.account.toggle(self.email, False)
        with patch.object(self.account.threading, "Thread"):
            login = self.account.start_login(self.email, existing_only=True)
            self.assertTrue(login["ok"])
            self.assertFalse(self.account.remove(self.email.lower()))
            for action, selected in (("remove_selected", [other, self.email]), ("remove_disabled", None)):
                result = self.account.bulk(action, selected)
                self.assertFalse(result["ok"])
                self.assertIn("登录", result["msg"])
                self.assertEqual(len(self.account.load()["accounts"]), 2)
            self.assertTrue(self.account.remove(other))
            self.account._jobs[login["job"]]["state"] = "failed"
            self.assertTrue(self.account.remove(self.email))
            self.assertFalse(self.account.start_login(self.email, existing_only=True)["ok"])
            self.assertEqual(self.account.load()["accounts"], [])

    def test_relogin_clears_stale_sync_and_rejects_wrong_account(self):
        for state in ("syncing", "failed", "ready"):
            server._balance_jobs[self.email] = {"state": state, "started": 100, "deadline": 1}
            server._expire_balance_syncs([{"email": self.email.lower(), "lastLogin": 101000}])
            self.assertEqual(server._balance_jobs, {})
        self.assertFalse(server.start_balance_sync('other@example.invalid')["ok"])
        with patch.object(self.account, "login_in_progress", return_value=True):
            self.assertFalse(server.start_balance_sync(self.email)["ok"])

    def test_balance_job_identity_and_relogin(self):
        ids = set()
        for failure in (None, "network"):
            with patch.object(server.threading, "Thread") as worker, patch.object(
                    self.balance, "read", return_value=123, side_effect=self.balance.SyncError(failure) if failure else None):
                started = server.start_balance_sync(self.email)
                self.assertTrue(started["ok"])
                key = started["syncId"]
                self.assertIsInstance(key, str)
                self.assertNotIn(key, ids)
                ids.add(key)
                pending = server.build_status()["balanceSync"]
                self.assertEqual((pending["syncId"], pending["state"]), (key, "syncing"))
                worker.call_args.kwargs["target"]()
                final = server.build_status()["balanceSync"]
                self.assertEqual((final["syncId"], final["state"]), (key, "failed" if failure else "ready"))
                for item in (started, pending, final):
                    self.assertFalse({"email", "started", "deadline", "loginAt"} & item.keys())
                self.account.mark_login(self.email)
                self.assertEqual(server.build_status()["balanceSync"], {})

    def test_late_balance_worker_after_relogin_does_not_report_or_overwrite(self):
        for failure in (None, "needs_login", "timeout", "network"):
            with self.subTest(failure=failure), patch.object(server.threading, "Thread") as worker, \
                    patch.object(self.balance, "record_failure") as record, \
                    patch.object(self.balance, "mark_rejected") as reject, \
                    patch.object(self.balance, "save") as save:
                self.assertTrue(server.start_balance_sync(self.email)["ok"])
                job = server._balance_jobs[self.email]

                def late(*args, **kwargs):
                    self.account.mark_login(self.email)
                    if failure == "timeout":
                        job["deadline"] = -1
                    if failure:
                        raise self.balance.SyncError(failure)
                    return 999

                with patch.object(self.balance, "read", side_effect=late):
                    worker.call_args.kwargs["target"]()
                self.assertNotIn(self.email, server._balance_jobs)
                record.assert_not_called()
                reject.assert_not_called()
                save.assert_not_called()

    def test_relogin_during_status_poll_prevents_false_timeout(self):
        with patch.object(server.threading, "Thread"), patch.object(self.balance, "record_failure") as record:
            self.assertTrue(server.start_balance_sync(self.email)["ok"])
            before = self.account.load()["accounts"]
            self.account.mark_login(self.email)
            server._balance_jobs[self.email]["deadline"] = -1
            server._expire_balance_syncs(before)
            self.assertNotIn(self.email, server._balance_jobs)
            record.assert_not_called()

    def test_switch_during_sync_and_last_good_balance(self):
        other = "other@example.invalid"
        self.account.add(other)
        self.balance.save(server.DATA_DIR, other, 701, 1, "online")
        with patch.object(server.threading, "Thread") as worker, patch.object(self.balance, "read", return_value=303):
            self.assertTrue(server.start_balance_sync(self.email)["ok"])
            self.assertTrue(self.account.switch(other))
            worker.call_args.kwargs["target"]()
            with patch.object(self.balance, "read", side_effect=self.balance.SyncError("timeout")):
                self.assertTrue(server.start_balance_sync(other)["ok"])
                worker.call_args.kwargs["target"]()
        balances = self.balance.recent(server.DATA_DIR)
        self.assertEqual(balances[other]["balance"], 701)
        self.assertEqual(balances[self.email.lower()]["balance"], 303)
        self.assertEqual(self.account.load()["active"], other)

    def test_sync_ready_commits_new_balance_and_login_state(self):
        self.balance.save(server.DATA_DIR, self.email, 2107, 1, "online")
        with patch.object(self.account, "_session_rows",
                          return_value={self.email.lower(): {"desktop": 2000}}), \
             patch.object(self.balance, "rejected_sessions", return_value={}), \
             patch.object(server.threading, "Thread") as worker, \
             patch.object(self.balance, "read", return_value=7314):
            self.assertTrue(server.start_balance_sync(self.email)["ok"])
            worker.call_args.kwargs["target"]()
        with patch.object(self.account, "_session_rows",
                          return_value={self.email.lower(): {"desktop": 2000}}), \
             patch.object(self.balance, "rejected_sessions", return_value={}):
            status = server.build_status()
        item = next(row for row in status["accounts"]["items"]
                    if row["email"].casefold() == self.email.lower())
        self.assertEqual(status["balanceSync"]["state"], "ready")
        self.assertEqual(status["balanceSync"]["balance"], 7314)
        self.assertEqual((item["loggedIn"], item["needsLogin"], item["balance"]),
                         (True, False, 7314))
        self.assertGreater(item["balanceAt"], 1)

    def test_sync_session_health_and_recovery(self):
        self.email = "Health@example.invalid"
        self.account.save({"active": self.email, "accounts": [{"email": self.email}]})
        other = "healthy@example.invalid"
        self.account.add(other)
        self.balance.save(server.DATA_DIR, self.email, 4321, 1, "online")
        sessions = {e.casefold(): {"desktop": 1000} for e in (other, self.email)}
        self.enterContext(patch.object(self.account, "_session_rows", return_value=sessions))

        def check(required, points=4321):
            items = {row["email"]: row for row in server.build_status()["accounts"]["items"]}
            self.assertTrue(items[other]["loggedIn"])
            row = items[self.email]
            self.assertEqual((row["loggedIn"], row["needsLogin"], row["balance"]),
                             (not required, required, points))

        def sync(reason=None):
            with patch.object(server.threading, "Thread") as worker, patch.object(
                    self.balance, "read", return_value=0, side_effect=self.balance.SyncError(reason) if reason else None):
                self.assertTrue(server.start_balance_sync(self.email)["ok"])
                worker.call_args.kwargs["target"]()

        for reason in ("network", "timeout", "proxy_connection", "forbidden", "rate_limited", "unconfirmed"):
            sync(reason)
            check(False)
        sync("needs_login")
        check(True)
        server._balance_jobs.clear()
        check(True)
        sync("timeout")
        check(True)
        sync()
        check(False, 0)
        sync("needs_login")
        check(True, 0)
        self.login({"ok": True, "stage": "saved", "cookies": 1})
        check(False, 0)

    def test_sync_deadline_and_error_redaction(self):
        server._balance_jobs[self.email] = {"state": "syncing", "started": 1, "deadline": -1}
        server._expire_balance_syncs()
        self.assertEqual(server._balance_jobs[self.email]["reason"], "timeout")
        error = self.balance.SyncError("tls", [
            {"stage": "primary", "code": "TLS_HANDSHAKE_EOF", "url": self.email},
            {"stage": "dashboard", "code": "secret", "status": 407}])
        summary = error.summary(1000)
        self.assertIn("TLS_HANDSHAKE_EOF", summary)
        self.assertNotIn("secret", summary)
        self.assertNotIn(self.email, summary)

    def test_independent_proxy_preferences(self):
        with patch.dict(os.environ, {"HTTPS_PROXY":"http://proxy.invalid", "REWARDS_BROWSER_DIRECT":"1"}):
            server.save_prefs({"taskDirect": True})
            env = self.balance.browser_env(server.DATA_DIR, server.BROWSER_ROOT)
            self.assertEqual(env["REWARDS_BROWSER_DIRECT"], "0")
            self.assertIn("HTTPS_PROXY", env)
            server.save_prefs({"browserDirect": True, "taskDirect": False})
            env = self.balance.browser_env(server.DATA_DIR, server.BROWSER_ROOT)
            self.assertEqual(env["REWARDS_BROWSER_DIRECT"], "1")
            self.assertNotIn("HTTPS_PROXY", env)
            self.assertIn("HTTPS_PROXY", os.environ)
            self.assertFalse(server.run_history.task_direct(server.DATA_DIR))

    def test_balance_helper_exits_even_when_browser_close_hangs(self):
        fixture = Path(sandbox.name) / "browser-stuck.cjs"
        fixture.write_text("""
            const path = require('node:path');
            const lib = require.resolve(path.join(process.cwd(), 'app', 'node_modules', 'patchright'));
            const dashboard = {userStatus:{isRewardsUser:true, availablePoints:37}};
            const page = {goto:async url => ({
                url:() => url, status:() => 200, headerValue:async () => null,
                body:async () => Buffer.from(JSON.stringify({dashboard}))
            })};
            const browser = {
                newContext:async () => ({newPage:async () => page, close:async () => {}}),
                close:() => new Promise(() => {setInterval(() => {}, 60000)})
            };
            require.cache[lib] = {exports:{chromium:{launch:async () => browser}}};
        """, encoding="utf-8")
        result = subprocess.run([str(self.account.NODE), "-r", str(fixture), "panel/balance-browser.cjs"],
                                cwd=root, input=b'{"cookies":[]}', capture_output=True, timeout=10,
                                check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        self.assertEqual(json.loads(result.stdout), {"points": 37})

    def test_login_rows_rollback_together(self):
        script = """
            const {saveSession}=require('./login.js'), {DatabaseSync}=require('node:sqlite');
            const assert=require('node:assert/strict'), path=require('node:path');
            const email='unit@example.invalid';
            saveSession(email,{cookies:[],origins:[]});
            const db=new DatabaseSync(path.join(process.env.REWARDS_DATA_DIR,'sessions','sessions.db'));
            try {
                db.exec("CREATE TRIGGER fail_mobile BEFORE UPDATE ON sessions WHEN NEW.platform='mobile' BEGIN SELECT RAISE(ABORT,'fixture'); END");
                assert.throws(()=>saveSession(email,{cookies:[],origins:[],changed:true}),/fixture/);
                const rows=db.prepare('SELECT storage_state FROM sessions WHERE email=?').all(email);
                assert.equal(rows.length,2);
                for(const row of rows) assert(!JSON.parse(row.storage_state).changed);
            } finally { db.close(); }
        """
        subprocess.run([str(self.account.NODE), "--no-warnings", "-e", script], cwd=root,
                       timeout=15, check=True, creationflags=subprocess.CREATE_NO_WINDOW)


class WindowsStartAndUpdateTests(unittest.TestCase):
    def setUp(self):
        desktop.PREFS.unlink(missing_ok=True)
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.folder = self.root / "updates"
        self.folder.mkdir()
        self.client = updates.UpdateDownloads(self.folder, self.root)
        archive = io.BytesIO()
        with ZipFile(archive, "w") as package:
            for name in ("VERSION", "Rewards.exe", "panel/server.py", "desktop.py", "runtime/python/python.exe"):
                file = self.root / name
                file.parent.mkdir(exist_ok=True, parents=True)
                file.write_text("1.0.0" if name == "VERSION" else "old")
                package.writestr("RewardsPanel/" + name, "1.0.1" if name == "VERSION" else "new")
        self.data = archive.getvalue()
        self.asset = updates.Asset("v1.0.1", hashlib.sha256(self.data).hexdigest(), len(self.data))
        self.target = self.client._archive(self.asset)
        self.client._asset = self.asset
        self.get = self.enterContext(patch.object(updates, "_get"))

    def test_startup_signal_exit_and_timeout(self):
        event = win32event.CreateEvent(None, True, False, None)
        self.addCleanup(event.Close)
        child = Mock()
        child.poll.return_value = 91
        with patch("builtins.print"):
            self.assertEqual(portable_launcher.wait_for_desktop(child, event), 12)
            child.poll.return_value = None
            self.assertEqual(portable_launcher.wait_for_desktop(child, event, timeout=0), 12)
        win32event.SetEvent(event)
        self.assertEqual(portable_launcher.wait_for_desktop(child, event), 0)

    def test_resume_onboarding(self):
        server.save_prefs({"theme": "dark"})
        self.assertTrue(server.update_guidance({"action": "defer"})["guidance"]["deferred"])
        self.assertFalse(server.guidance_status()["modeSelected"])
        saved = server.save_participation_choice("reminder", True)
        self.assertFalse(saved["deferred"])
        self.assertEqual(saved["setupMode"], "reminder")
        self.assertTrue(server.update_guidance({"action": "complete", "mode": "reminder"})["ok"])
        self.assertIsNone(server.guidance_status()["setupMode"])
        self.assertEqual(server.get_prefs()["theme"], "dark")

    def test_daily_check_opt_in_retry_and_manual_request(self):
        with patch.object(server, "_local_exit", Mock()), patch.object(server.UPDATE_DOWNLOADS, "check") as check:
            self.assertTrue(server.check_updates(automatic=True)["skipped"])
            check.assert_not_called()
            self.assertFalse(server.set_prefs({"autoCheckUpdates": "yes"})["ok"])
            self.assertTrue(server.set_prefs({"autoCheckUpdates": True})["ok"])
            check.side_effect = [{"ok": False}, {"ok": True}, {"ok": True}]
            self.assertFalse(server.check_updates(automatic=True)["ok"])
            self.assertTrue(server.check_updates(automatic=True)["ok"])
            self.assertTrue(server.check_updates(automatic=True)["skipped"])
            self.assertTrue(server.check_updates()["ok"])
            self.assertEqual(check.call_count, 3)

    def test_cache_recheck_and_recovery(self):
        self.target.write_bytes(self.data)
        self.client._download(self.asset)
        self.get.assert_not_called()
        self.assertTrue(self.client.status()["cached"])
        update_install.verify_recovery(self.root, self.asset.tag)
        with self.assertRaises(ValueError):
            update_install.verify_recovery(self.root, "v1.0.2")
        Path(self.client.status()["rollback"]).unlink()
        self.assertFalse(self.client.install()["ok"])
        self.assertEqual(self.client.status()["state"], "failed")

    def test_wrong_digest_replaces_local_copy(self):
        self.target.write_bytes(b"?" * len(self.data))
        response = self.get.return_value.__enter__.return_value
        response.geturl.return_value = self.asset.url
        response.read.side_effect = [self.data, b""]
        self.client._download(self.asset)
        self.assertEqual(self.target.read_bytes(), self.data)
        self.assertEqual(self.client.status()["state"], "ready")
        self.assertFalse(self.client.status()["cached"])

    def test_bad_zip_and_digest_never_install(self):
        for payload, digest in ((b"!" * self.asset.size, self.asset.sha256), (b"bad", hashlib.sha256(b"bad").hexdigest())):
            asset = updates.Asset(self.asset.tag, digest, len(payload))
            response = self.get.return_value.__enter__.return_value
            response.geturl.return_value = asset.url
            response.read.side_effect = [payload, b""]
            self.client._download(asset)
            self.assertFalse(self.client.install()["ok"])
            self.assertFalse(list(self.folder.glob("*.part")))
            self.assertEqual((self.root / "Rewards.exe").read_text(), "old")

    def test_recovery_denied_blocks_install(self):
        self.target.write_bytes(self.data)
        with patch.object(updates, "prepare_rollback", side_effect=PermissionError), \
                patch.object(updates.subprocess, "Popen") as launch:
            self.client._download(self.asset)
            self.assertFalse(self.client.install()["ok"])
            launch.assert_not_called()
        self.assertEqual((self.root / "VERSION").read_text(), "1.0.0")

    def test_locked_second_file_restores_first(self):
        self.target.write_bytes(self.data)
        changes = update_install.stage(self.root, self.folder, self.target, self.asset.tag, self.asset.sha256)
        self.assertEqual(changes[0][0], Path("VERSION"))
        with (self.root / changes[1][0]).open("rb"), self.assertRaises(PermissionError):
            update_install.replace_files(self.root, self.folder, changes)
        self.assertEqual((self.root / "VERSION").read_text(), "1.0.0")
        self.assertEqual((self.root / "Rewards.exe").read_text(), "old")

    def test_partial_download_never_replaces_recovery(self):
        backup = self.folder / "rollback.zip"
        backup.write_bytes(b"old")
        response = self.get.return_value.__enter__.return_value
        response.geturl.return_value = self.asset.url
        response.read.side_effect = [self.data[:40], ConnectionResetError()]
        self.client._download(self.asset)
        self.assertEqual(self.client.status()["state"], "failed")
        self.assertFalse(self.target.exists())
        self.assertFalse(list(self.folder.glob("*.part")))
        self.assertEqual(backup.read_bytes(), b"old")

    def test_broken_recovery_metadata_does_not_break_startup(self):
        with ZipFile(self.folder / "rollback.zip", "w") as backup:
            backup.writestr("rewards-rollback.json", json.dumps([]))
        self.assertTrue(updates.rollback_status(self.root)["invalid"])
        updates.record_upgrade(self.root, "1.0.0")

    def test_insufficient_disk_does_not_exit(self):
        self.target.write_bytes(self.data)
        self.client._download(self.asset)
        with patch.object(updates.shutil, "disk_usage", return_value=Mock(free=1)), \
                patch.object(updates.subprocess, "Popen") as launch:
            self.assertIn("空间不足", self.client.install()["msg"])
            self.assertFalse(self.client.installing())
            launch.assert_not_called()

    def test_interrupted_install_is_reported_after_restart(self):
        self.target.write_bytes(self.data)
        self.client._download(self.asset)
        with patch.object(updates.subprocess, "Popen"):
            self.assertTrue(self.client.install()["ok"])
        self.assertNotIn("installResult", self.client.status())
        restarted = updates.UpdateDownloads(self.folder, self.root)
        self.assertIn("完成记录", restarted.status()["installResult"]["msg"])

    def test_ready_package_invalidated_when_release_changes(self):
        self.target.write_bytes(self.data)
        self.client._download(self.asset)
        with patch.object(updates, "check", return_value=({"ok": True}, None)):
            self.client.check("1.0.0")
        self.assertEqual(self.client.status()["state"], "idle")
        self.assertFalse(self.client.install()["ok"])

    def test_release_change_during_download_does_not_offer_stale_install(self):
        def refresh(*_args):
            with patch.object(updates, "check", return_value=({"ok": True}, None)):
                self.client.check("1.0.0")
            return True

        self.target.write_bytes(self.data)
        with patch.object(self.client, "_cached", side_effect=refresh), \
                patch.object(updates, "prepare_rollback") as backup:
            self.client._download(self.asset)
            self.assertEqual(self.client.status()["state"], "failed")
            backup.assert_not_called()

        self.client._asset = self.asset
        with patch.object(updates, "prepare_rollback", side_effect=refresh):
            self.client._download(self.asset)
            status = self.client.status()
            self.assertEqual(status["state"], "failed")
            self.assertIn("重新检查更新", status["msg"])
            self.assertNotIn("rollback", status)


if __name__ == "__main__":
    unittest.main(verbosity=2)
