# Focused panel data regressions. No real logs, accounts, scheduler or network.
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

root = Path(sys.argv.pop(1)).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root / "panel"), str(root)]
temp = tempfile.TemporaryDirectory(prefix="panel-data-")
base = Path(temp.name)
os.environ.update(REWARDS_APP_ROOT=str(base), REWARDS_DATA_DIR=str(base / "data"),
                  REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1", REWARDS_PORT="0")
import server


def tearDownModule():
    temp.cleanup()


class PanelDataTests(unittest.TestCase):
    def test_masked_points_and_short_names(self):
        server.LOG_DIR.mkdir(parents=True, exist_ok=True)
        for email in ("sam1@example.test", "sam2@example.test", "ab@example.test", "Sarah@example.test"):
            server.acct.add(email)
        lines = [
            f"{datetime.now():%Y-%m-%d %H:%M:%S}.000 [demo] [{mask}****] [INFO] MOBILE "
            f"[DAILY-CHECK-IN] pointsGained={gain} | currentBalance={value}\n"
            for mask, gain, value in (("sam", 3, 103), ("sam", 4, 104), ("a", 5, 205), ("SAR", 8, 408))
        ]
        server.log_path().write_text("".join(lines), encoding="utf-8")
        data = server.acct.summary([])
        rows = {a["email"].lower().split("@")[0]: a for a in data["items"]}
        self.assertEqual(data["totalPoints"], 20)
        self.assertEqual(data["totalPoints"], server.parse_log()["gained"])
        self.assertEqual(rows["ab"]["points"], 5)
        self.assertEqual(rows["ab"]["balance"], 205)
        self.assertEqual(rows["sarah"]["points"], 8)
        for key in ("sam1", "sam2"):
            self.assertIsNone(rows[key]["points"])
            self.assertIsNone(rows[key]["balance"])

    def test_settings_are_validated_before_saving(self):
        example = {"clusters": 2, "headless": True, "searchSettings": {"readDelay": {"min": "2s", "max": "4s"}}}
        server.CONFIG_FILE.parent.mkdir(exist_ok=True, parents=True)
        server.CONFIG_FILE.write_text(json.dumps(example), encoding="utf-8")
        before = server.CONFIG_FILE.read_bytes()
        for items in ({"headless": "false"}, {"clusters": 0}, {"clusters": True}, {"clusters": 9},
                      {"searchSettings.readDelay.min": "5s", "headless": False}, {"browserChannel": "other"}):
            with self.subTest(items=items):
                self.assertFalse(server.set_config_batch(items)["ok"])
                self.assertEqual(server.CONFIG_FILE.read_bytes(), before)
        changed = {"clusters": 3, "headless": False, "searchSettings.readDelay.min": "3sec"}
        self.assertTrue(server.set_config_batch(changed)["ok"])
        self.assertTrue(changed.items() <= server.get_config()["items"].items())
        self.assertTrue(server.export_settings()["ok"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
