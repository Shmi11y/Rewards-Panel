"""Cross-day scheduler regression checks. Never start the daemon or a task engine."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch


class SchedulerTests(unittest.TestCase):
    def setUp(self):
        self.data = Path(self.enterContext(tempfile.TemporaryDirectory(prefix="rp-schedule-")))
        self.enterContext(patch.dict(os.environ, REWARDS_DATA_DIR=str(self.data),
                                     REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1"))
        self.enterContext(patch.object(schedule, "DATA", self.data))
        self.enterContext(patch.object(schedule, "SCHED", self.data / "schedule.json"))
        self.enterContext(patch.object(schedule, "daemon_pid", return_value=0))
        self.enterContext(patch.object(schedule, "startup_status", return_value={}))
        self.enterContext(patch.object(schedule, "ensure_daemon", return_value=True))
        self.enterContext(patch.object(scheduler.subprocess, "Popen", side_effect=AssertionError("unexpected child")))
        self.mid = datetime(2027, 1, 1)
        self.slot = int(self.mid.timestamp())
        self.settings = dict(schedule.DEFAULTS, mode="daily", times=["00:00", "00:01", "23:59"],
                             done={}, activeAfter=self.slot - 120, groups={})

    def plan(self, seconds, previous=None, handled=(), **overrides):
        now = self.mid + timedelta(seconds=seconds)
        previous = None if previous is None else self.slot + previous
        skips, launch = scheduler.plan_daily({**self.settings, **overrides}, now, previous, set(),
                                             {self.slot + offset for offset in handled})
        return [slot - self.slot for slot, _ in skips], (launch[0] - self.slot, launch[1]) if launch else None

    def test_new_year_order_and_dedup(self):
        self.assertEqual(self.plan(-57, -77), ([], (-60, "on_time")))
        self.assertEqual(self.plan(3, -17, [-60]), ([], (0, "on_time")))
        self.assertEqual(self.plan(5, None, [-60, 0]), ([], None))
        self.assertEqual(self.plan(64, 44, [-60, 0]), ([], (60, "on_time")))

    def test_sleep_catches_only_latest(self):
        self.assertEqual(self.plan(70, -87), ([-60, 0], (60, "catch_up")))
        self.assertEqual(self.plan(70, -87, catchUpMode="skip"), ([-60, 0, 60], None))

    def test_catch_up_limit_is_inclusive(self):
        self.assertEqual(self.plan(120, catchUpMinutes=1), ([-60, 0], (60, "catch_up")))
        self.assertEqual(self.plan(121, catchUpMinutes=1), ([-60, 0, 60], None))

    def test_legacy_done_and_skipped_yesterday(self):
        done = {"2026-12-31": ["23:59"]}
        self.assertEqual(self.plan(5, -15, done=done, skipDate="2026-12-31"), ([], (0, "on_time")))
        self.assertEqual(self.plan(5, -15, done=done, skipDate="2027-01-01"), ([0], None))

    def test_edited_slot_on_skipped_day_is_not_replayed_after_midnight(self):
        plan = dict(times=["23:59"], done={"2026-12-31": ["23:55"]}, skipDate="2026-12-31")
        self.assertEqual(self.plan(3, **plan), ([-60], None))
        self.assertEqual(self.plan(3, -17, **plan), ([-60], None))

    def test_skip_after_dispatch_blocks_claim_and_retry(self):
        with patch.object(history, "_claim", return_value=None) as claim, \
                patch.object(history.time, "time", return_value=self.slot + 3):
            for day in ("2026-12-31", "2027-01-01"):
                schedule.save(dict(self.settings, skipDate=day))
                for kind in ("on_time", "catch_up", "retry"):
                    self.assertEqual(history.run(self.data, "daily", self.slot - 60, kind), history.BUSY_EXIT)
            claim.assert_not_called()
            schedule.save(dict(self.settings, skipDate="2026-12-31"))
            history.run(self.data, "daily", self.slot, "on_time")
            claim.assert_called_once()

    def test_history_aggregates_each_account_once(self):
        events = [{"type": "accounts", "emails": ["A@example.com", "b@example.com"]},
                  {"type": "success", "email": "a@example.com", "points": 8},
                  {"type": "success", "email": "b@example.com", "points": -8},
                  {"type": "run_ended", "failed": False}]
        (self.data / "events.jsonl").write_text("\n".join(map(json.dumps, events)), encoding="utf-8")
        status, accounts, points, _ = history._results(self.data, 0)
        self.assertEqual((status, len(accounts), points), ("success", 2, 0))
        self.assertEqual(history._points_outcome(status, points, accounts), "net_zero")

    def test_weekend_and_next_weekday(self):
        self.mid = datetime(2027, 1, 2)  # Saturday
        self.slot = int(self.mid.timestamp())
        self.assertEqual(self.plan(3, weekdaysOnly=True, activeAfter=self.slot - 80), ([-60], None))
        plan = {**self.settings, "weekdaysOnly": True}
        self.assertEqual(schedule.next_run_text(plan, self.mid, []), "2027-01-04 00:00")

    def test_leap_day_and_next_run(self):
        self.mid = datetime(2028, 2, 29)
        self.slot = int(self.mid.timestamp())
        self.assertEqual(self.plan(4, -16, activeAfter=self.slot - 10), ([], (0, "on_time")))
        self.assertEqual(schedule.next_run_text(self.settings, self.mid.replace(hour=23, minute=59), []),
                         "2028-03-01 00:00")

    def test_expired_pause_does_not_backfill_paused_slots(self):
        schedule.save(dict(self.settings, paused=True, pausedUntil=self.slot))
        self.assertTrue(schedule.load(now=self.slot - 1)["paused"])
        self.settings = schedule.load(now=self.slot)
        self.assertFalse(self.settings["paused"])
        self.assertEqual(self.plan(3), ([], (0, "catch_up")))

    def test_tomorrow_uses_local_midnight(self):
        schedule.save(self.settings)
        now = self.mid - timedelta(minutes=10)

        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return now

        with patch.object(schedule, "datetime", Clock), patch.object(schedule.time, "time", return_value=now.timestamp()):
            self.assertTrue(schedule.set_paused(True, "tomorrow")["ok"])
            self.assertEqual(schedule.load()["pausedUntil"], self.slot)

    def test_paused_and_previous_plan_never_claim(self):
        schedule.save(dict(self.settings, paused=True))
        self.assertEqual(history.run(self.data, "daily", self.slot, "on_time"), history.BUSY_EXIT)
        schedule.save(dict(self.settings, activeAfter=self.slot + 1))
        self.assertEqual(history.run(self.data, "daily", self.slot, "catch_up"), history.BUSY_EXIT)
        self.assertEqual(history.read(self.data), [])

    def test_duplicate_claim_and_restart(self):
        history.set_participation(self.data, "reminder")
        def claim(_):
            return history._claim(self.data, "daily", self.slot, "on_time", mode="reminder")

        with ThreadPoolExecutor(4) as pool:
            winners = [item for item in pool.map(claim, range(8)) if item is not None]
        self.assertEqual(len(winners), 1)
        history._finish(self.data, winners[0], "reminded", [], None, 0, None)
        self.assertIsNone(claim(None))
        self.assertEqual(history.processed_slots(self.data, self.slot - 90), {self.slot})
        self.assertEqual(history.scheduled_retry_state(self.data, self.slot), "done")

    def test_record_skips_is_idempotent(self):
        for _ in range(2):
            history.record_skips(self.data, [(self.slot, "skipped")])
        self.assertEqual(len(history.read(self.data)), 1)
        self.assertEqual(history.processed_slots(self.data, self.slot), {self.slot})


if __name__ == "__main__":
    root = Path(sys.argv.pop(1)).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(root))
    with tempfile.TemporaryDirectory(prefix="rp-scheduler-root-") as sandbox:
        os.environ.update(REWARDS_DATA_DIR=sandbox, REWARDS_APP_ROOT=str(root), REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1")
        import scheduler
        import run_history as history
        from panel import schedule
        unittest.main(verbosity=2)
