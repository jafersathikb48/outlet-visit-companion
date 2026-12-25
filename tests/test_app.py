import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import build
import server


class Cleaning(unittest.TestCase):
    def test_dates(self):
        for raw in ("2026-05-04", "04/05/2026", "04-May-26"):
            self.assertEqual(build.clean_date(raw), date(2026, 5, 4))
        self.assertIsNone(build.clean_date("31/31/2026"))

    def test_phones(self):
        self.assertEqual(build.clean_phone("+91 62606 11554"), "6260611554")
        self.assertEqual(build.clean_phone("62215-26210"), "6221526210")
        self.assertIsNone(build.clean_phone("0"))

    def test_towns_and_credit(self):
        self.assertEqual(build.clean_town(" Mdu "), "Madurai")
        self.assertIsNone(build.clean_credit(""))
        self.assertEqual(build.clean_credit("30"), build.clean_credit("30 days"))


class RealData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app, cls.rows = build.build()

    def test_no_row_lost(self):
        self.assertEqual(len(self.app["outlets"]), 820)
        self.assertEqual(len(self.rows["visits"]), 5904)
        self.assertEqual(sum(sum(o["value"]) for o in self.app["outlets"]),
                         sum(int(b["Value"]) for b in build.read("billing-monthly.csv")))

    def test_every_value_understood(self):
        towns = {b["territory"] for b in self.app["bdms"]}
        self.assertTrue(all(o["town"] in towns for o in self.app["outlets"]))
        self.assertTrue(all(v["date"] != "None" for v in self.rows["visits"]))

    def test_counter_codes_are_unique(self):
        self.assertEqual(len({o["sticker"] for o in self.app["outlets"]}), 820)

    def test_zero_value_rows_are_not_billing(self):
        self.assertEqual(self.app["audit"]["billedLastMonth"], 279)

    def test_burst(self):
        flags = {v["raw"]["Visit ID"]: v["flags"] for v in self.rows["visits"]}
        day = [v["raw"] for v in self.rows["visits"] if v["raw"]["BDM Code"] == "BDM002" and v["date"] == "2026-05-08"]
        burst = [v for v in day if "burst" in flags[v["Visit ID"]]]
        self.assertEqual(len(day), 26)
        self.assertGreaterEqual(len(burst), 16)


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.s = server.start("127.0.0.1", 0, os.path.join(cls.tmp.name, "t.db"))
        cls.url = f"http://127.0.0.1:{cls.s.server_port}"
        threading.Thread(target=cls.s.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.s.shutdown()
        cls.s.server_close()
        cls.tmp.cleanup()

    def call(self, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(self.url + path, data=data), timeout=10) as r:
                return r.status, r.headers["Content-Type"], r.read()
        except urllib.error.HTTPError as e:
            with e:
                return e.code, "", e.read()

    def test_resend_is_stored_once(self):
        r = {"id": "abcdefgh1", "bdm": "BDM002", "shop": "OA0812", "outcome": "absent", "end": "2026-08-01T10:00:00Z"}
        for _ in range(2):
            self.assertEqual(self.call("/api/records", [r])[0], 200)
        self.assertEqual(sum(x["id"] == r["id"] for x in json.loads(self.call("/api/records")[2])), 1)

    def test_bad_records_refused(self):
        good = {"id": "abcdefgh2", "bdm": "BDM002", "shop": "OA0812", "outcome": "absent", "end": "x"}
        for change in ({"shop": "NOPE"}, {"bdm": "NOPE"}, {"outcome": "won"}, {"id": 5}, {"outcome": "met"}):
            self.assertEqual(self.call("/api/records", [{**good, **change}])[0], 400)

    def test_files(self):
        self.assertIn("javascript", self.call("/app.js")[1])
        self.assertEqual(self.call("/../server.py")[0], 404)
        self.assertEqual(self.call("/visits.db")[0], 404)


if __name__ == "__main__":
    unittest.main()
