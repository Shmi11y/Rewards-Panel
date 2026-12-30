"""Rewards-only Echo client. Keep receipts and remote responses behind the local API."""
from __future__ import annotations

import http.client
import json
import re
import threading
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import getproxies, proxy_bypass

from panel import feedback_store as store

HOST = "shmi1y-feedback.shmi1y.workers.dev"
CODE = re.compile(r"FP-[A-Z0-9]{4}-[A-Z0-9]{4}")
TOKEN = re.compile(r"[a-fA-F0-9]{48}")
STATES = ("open", "in_progress", "fixed", "closed")
PUBLIC = ("code", "summary", "type", "kind", "status", "createdAt", "updatedAt", "unreadCount", "lastSeen",
          "progressId", "lastProgressSeen")
# A detail fetch, reply and read of the same ticket must never race. No
# network operation holds the store lock or the main panel lock.
_guard = threading.Lock()
_active = set()
_author_ids: dict[tuple, tuple[list[int], bool]] = {}
_submit = threading.Lock()


class HubError(Exception):
    """Only our fixed messages can reach the local UI."""


def _number(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def _author_fields(record):
    fields = {}
    read_at = record.get("authorReadAt")
    if ("authorReadAt" in record and read_at is None) or (_number(read_at) and read_at > 0):
        fields["authorReadAt"] = read_at
    if _number(record.get("authorLastSeen")):
        fields["authorLastSeen"] = record["authorLastSeen"]
    return fields


def _public(record):
    item = {key: record[key] for key in PUBLIC}
    item.update(_author_fields(record))
    item["progressUnread"] = item["progressId"] > item["lastProgressSeen"]
    return item


def _connection():
    # Follow the panel process's HTTPS proxy / bypass list. Task-specific
    # Microsoft account proxies never belong on the Echo channel.
    proxy = getproxies().get("https")
    if not proxy or proxy_bypass(HOST):
        return http.client.HTTPSConnection(HOST, timeout=10)
    endpoint = urlsplit(proxy if "://" in proxy else "http://" + proxy)
    if endpoint.scheme != "http" or not endpoint.hostname or endpoint.username is not None:
        raise HubError("当前代理不支持反馈连接，请检查系统 HTTPS 代理设置。")
    conn = http.client.HTTPSConnection(endpoint.hostname, endpoint.port or 80, timeout=10)
    # Only the fixed host is sent to CONNECT. Our headers are sent inside TLS.
    conn.set_tunnel(HOST, 443)
    return conn


def _request(method, path, payload=None, token=None):
    headers = {}
    if token is not None:
        headers["X-Ticket-Token"] = token
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode()
        if len(data) > 200_000:
            raise HubError("内容过长，请精简后再发送。")
    conn = _connection()
    try:
        conn.request(method, path, data, headers)
        response = conn.getresponse()
        if response.status == 429:
            raise HubError("操作过于频繁，请稍后再试。")
        if response.status in (401, 403, 404):
            raise HubError("暂时无法访问这条反馈，请检查回执是否仍然有效。" if token else "反馈通道暂不可用。")
        expected = 200 if method == "GET" or path.endswith("/read") else 201
        if response.status != expected:
            raise ValueError
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError
        result = json.loads(raw)
        if not isinstance(result, dict):
            raise ValueError
        return result
    finally:
        conn.close()


def submit(data: Path, payload, category, *, owner=""):
    if not _submit.acquire(blocking=False):
        return {"ok": False, "msg": "已有反馈正在提交，请等待结果。"}
    try:
        response = _request("POST", "/api/feedback", payload)
        code, token = response.get("ticketCode"), response.get("token")
        if response.get("appId") != "rewards" or not isinstance(code, str) or not CODE.fullmatch(code):
            raise ValueError
        receipt = {"ok": True, "ticketCode": code}
        created = response.get("createdAt")
        if not _number(created):
            created = 0  # Leave time unknown until the first authoritative GET.
        status = response.get("status")
        if status in STATES:
            receipt["status"] = status
        if isinstance(token, str) and TOKEN.fullmatch(token):
            try:
                store.put_record(data, {
                    "appId": "rewards", "code": code, "token": token, "type": category, "owner": owner,
                    "summary": payload["summary"], "kind": payload["kind"],
                    "createdAt": created, "updatedAt": created, "status": status if status in STATES else "open",
                    "unreadCount": 0, "lastSeen": 0, "pendingRead": 0, "authorReadAt": None,
                })
                return {**receipt, "stored": True}
            except (store.StoreError, OSError):
                pass
        return {**receipt, "stored": False, "msg": "已提交，但未能保存查询凭证。请记下回执码，无法仅凭编号查询回复，请勿重复提交。"}
    except HubError as error:
        return {"ok": False, "msg": str(error)}
    except (OSError, http.client.HTTPException, ValueError, RecursionError):
        return {"ok": False, "uncertain": True, "msg": "未能确认提交结果，请保留正文，避免重复提交。"}
    finally:
        _submit.release()


def tickets(data, *, owner=""):
    try:
        records = store.list_records(data)
        items = [_public(row) for row in records if row["owner"] == owner]
        items.sort(key=lambda row: row["updatedAt"], reverse=True)
        result = {"ok": True, "tickets": items}
        if owner:
            result["hasLocal"] = any(not row["owner"] for row in records)
        return result
    except (store.StoreError, OSError):
        return {"ok": False, "msg": "无法读取本机回执，请检查当前系统用户和数据目录权限。"}


def _text(value, limit):
    if not isinstance(value, str) or len(value) > limit or re.search(r"[\ud800-\udfff]", value):
        raise ValueError
    # Never relay a receipt echoed in text or a remote error body.
    return TOKEN.sub("[已隐藏凭据]", value)


def _read(data, row, message_id, authors, modern):
    if not _number(message_id) or message_id not in authors:
        raise HubError("请先打开反馈，查看作者的回复。")
    code = row["code"]
    seen = row["lastSeen"]
    if message_id <= seen:
        return row
    if modern:
        # Save the greatest position actually viewed before attempting I/O.
        pending = max(message_id, row["pendingRead"])
        if pending not in authors:
            pending = message_id
        if row["pendingRead"] != pending:
            row = store.update_record(data, code, {"pendingRead": pending})
        result = _request("POST", f"/api/ticket/{code}/read", {"messageId": pending}, row["token"])
        confirmed = result.get("lastSeen")
        if not _number(confirmed) or confirmed < pending or result.get("ok") is False:
            raise ValueError
        seen = max(seen, confirmed)
    else:
        seen = message_id
    count = sum(mid > seen for mid in authors)
    if modern and _number(result.get("unreadCount")):
        count = result["unreadCount"]
    return store.update_record(data, code, {"lastSeen": seen, "pendingRead": 0, "unreadCount": count})


def _detail(data, row):
    code = row["code"]
    result = _request("GET", f"/api/ticket/{code}", token=row["token"])
    info, items = result.get("ticket"), result.get("messages")
    if (not isinstance(info, dict) or info.get("code") != code or info.get("appId") != "rewards"
            or info.get("status") not in STATES or not isinstance(items, list)):
        raise ValueError
    description = _text(info.get("description"), 32000)
    messages = []
    for item in items:
        if (not isinstance(item, dict) or item.get("author") not in ("admin", "user")
                or not _number(item.get("id")) or not item["id"] or not _number(item.get("created_at"))):
            raise ValueError
        messages.append({"id": item["id"], "author": item["author"], "created_at": item["created_at"],
                         "body": _text(item.get("body"), 32000)})
    messages.sort(key=lambda msg: msg["id"])
    authors = [msg["id"] for msg in messages if msg["author"] == "admin"]
    remote_seen, unread = result.get("lastSeen"), result.get("unreadCount")
    modern = _number(remote_seen) or _number(unread)
    remote_seen = remote_seen if _number(remote_seen) else 0
    seen = max(row["lastSeen"], remote_seen)
    if not _number(unread) or seen > remote_seen:
        unread = sum(mid > seen for mid in authors)
    pending = row["pendingRead"]
    changes = {"lastSeen": seen, "unreadCount": unread, "pendingRead": pending if pending > seen else 0,
               **_author_fields(result)}
    updated = info.get("updatedAt")
    if not _number(updated):
        raise ValueError
    changes.update(status=info["status"], updatedAt=updated)
    if info.get("summary"):
        changes["summary"] = _text(info["summary"], 120)
    if _number(info.get("createdAt")):
        changes["createdAt"] = info["createdAt"]
    row = store.update_record(data, code, changes)
    if updated < row["updatedAt"]:
        # Keep the newer thread and its readable message IDs intact.
        raise HubError("反馈进度已变更，请稍后刷新。")
    _author_ids[(data, code)] = authors, modern
    if row["pendingRead"] in authors:
        # Only retry a previously displayed message. Fetching the list or a
        # new thread by itself must never create a read position.
        try:
            row = _read(data, row, row["pendingRead"], authors, modern)
        except (OSError, http.client.HTTPException, HubError, ValueError, RecursionError):
            pass
    return {"ok": True, "ticket": {**_public(row), "description": description}, "messages": messages,
            "lastSeen": row["lastSeen"], "unreadCount": row["unreadCount"], **_author_fields(row),
            "attachmentsEnabled": result.get("attachmentsEnabled") is True}


def _reply(data, row, body, scrub):
    text = body.get("body")
    if body.get("consent") is not True:
        raise HubError("请先确认追评内容。")
    if not isinstance(text, str) or not text.strip() or len(text) > 2000 or re.search(r"[\ud800-\udfff]", text):
        raise HubError("请填写追评，最多 2000 字。")
    clean = scrub(text)
    if not clean or len(clean.encode("utf-16-le")) > 4000:
        raise HubError("请填写追评，最多 2000 字。")
    if clean != text.strip():
        return {"ok": False, "body": clean, "msg": "已隐藏疑似敏感信息，请核对后重新确认。"}
    code = row["code"]
    result = _request("POST", f"/api/ticket/{code}/reply", {"body": clean}, row["token"])
    status, created, mid = result.get("status"), result.get("createdAt"), result.get("messageId")
    if (result.get("ok") is not True or status not in STATES or not _number(created) or not _number(mid) or not mid):
        raise ValueError
    sent = {"ok": True, "status": status, "createdAt": created, "messageId": mid}
    try:
        store.update_record(data, code, {"status": status, "updatedAt": max(created, row["updatedAt"])})
    except (OSError, store.StoreError):
        sent["msg"] = "追评已发送，本机状态待刷新。"
    return sent


def ticket(data, action, body, scrub, *, owner=""):
    code = body.get("code") if isinstance(body, dict) else None
    allowed = {"ticket": {"code"}, "reply": {"code", "body", "consent"}, "read": {"code", "messageId"},
               "progress": {"code", "progressId"}}
    if action not in allowed or not isinstance(code, str) or not CODE.fullmatch(code) or set(body) - allowed[action]:
        return {"ok": False, "msg": "反馈请求无效。"}
    key = data, code
    with _guard:
        if key in _active or len(_active) >= 2:
            return {"ok": False, "msg": "反馈正在同步，请稍后再试。"}
        _active.add(key)
    try:
        row = store.get_record(data, code)
        if not row or row["owner"] != owner or row["appId"] != "rewards" or not TOKEN.fullmatch(row["token"]):
            raise HubError("本机没有这条反馈的查询凭证，无法仅凭回执码恢复。")
        if action == "ticket":
            return _detail(data, row)
        if action == "reply":
            return _reply(data, row, body, scrub)
        if action == "progress":
            # Progress is local. Never call Echo's read endpoint for a status.
            version = body.get("progressId")
            if not _number(version) or not version or version != row["progressId"]:
                raise HubError("反馈进度已变更，请刷新后查看。")
            row = store.update_record(data, code, {"lastProgressSeen": version})
            if row["progressId"] != version:
                raise HubError("反馈进度已变更，请刷新后查看。")
            return {"ok": True, "ticket": _public(row)}
        authors, modern = _author_ids.get(key, ([], False))
        row = _read(data, row, body.get("messageId"), authors, modern)
        return {"ok": True, "lastSeen": row["lastSeen"], "unreadCount": row["unreadCount"]}
    except HubError as error:
        return {"ok": False, "msg": str(error)}
    except store.StoreError:
        return {"ok": False, "msg": "本机回执暂时不可用，请检查数据目录权限。"}
    except (OSError, http.client.HTTPException, ValueError, RecursionError):
        if action == "reply":
            return {"ok": False, "uncertain": True, "msg": "未能确认追评结果，请先刷新对话，确认后再发送。"}
        return {"ok": False, "msg": "暂时无法同步反馈，请稍后刷新。"}
    finally:
        with _guard:
            _active.discard(key)
