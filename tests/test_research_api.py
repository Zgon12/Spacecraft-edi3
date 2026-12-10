"""Exercise legacy and research API entry points against a temporary SQLite database."""

import sys
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "api"))

from fastapi.testclient import TestClient

from main import app


class ResearchApiTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        tmp = stack.enter_context(tempfile.TemporaryDirectory())
        stack.enter_context(patch("database.DB_PATH", str(Path(tmp) / "test.db")))
        self.client = stack.enter_context(TestClient(app))
        self.assertEqual(self.client.get("/health").json(), {"status": "ok"})
        response = self.client.post("/rooms/demo")
        self.assertEqual(response.status_code, 201, response.text)
        self.room = "/rooms/" + response.json()["id"]

    def test_legacy_response_shape_and_apply(self):
        response = self.client.post(self.room + "/optimize", json={})
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()[0]
        self.assertEqual(set(result), {"id", "score", "placements", "checklist"})
        response = self.client.post(self.room + "/layouts/" + result["id"] + "/apply")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["count"], 3)
        items = self.client.get(self.room + "/furniture").json()
        expected = {p["furniture_id"]: p["x_m"] for p in result["placements"]}
        self.assertEqual({item["id"]: item["x_m"] for item in items}, expected)

    def test_comparison_and_snapshot_conflict(self):
        response = self.client.post(self.room + "/optimize/compare", json={
            "budget": 45, "profile": "work_from_home", "clearance_m": .55,
            "preferences": {"keep_walkway": False},
        })
        self.assertEqual(response.status_code, 200, response.text)
        results = response.json()
        self.assertEqual(set(results), {"baseline", "multi_grid", "genetic"})
        for name, result in results.items():
            metrics = result["layouts"][0]["analysis"]
            self.assertEqual(metrics["clearance_m"], .55)
            self.assertEqual(metrics["weights"]["ergonomics"], .3)
            self.assertEqual(result["algorithm"], name)
            self.assertLessEqual(result["evaluations"], 45)
        layout = results["genetic"]["layouts"][0]
        fid = layout["placements"][0]["furniture_id"]
        self.client.put(self.room + "/furniture/" + fid, json={"width_m": 20})
        response = self.client.post(self.room + "/layouts/" + layout["id"] + "/apply")
        self.assertEqual(response.status_code, 409, response.text)

    def test_fixed_placement_and_request_validation(self):
        item = self.client.get(self.room + "/furniture").json()[0]
        fid = item["id"]
        response = self.client.post(self.room + "/optimize", json={
            "algorithm": "genetic", "fixed_furniture_ids": [fid], "budget": 15,
        })
        self.assertEqual(response.status_code, 422, response.text)
        self.client.put(self.room + "/furniture/" + fid, json={"x_m": 2.5, "y_m": 1.8})
        response = self.client.post(self.room + "/optimize", json={
            "algorithm": "genetic", "fixed_furniture_ids": [fid], "budget": 15,
        })
        self.assertEqual(response.status_code, 200, response.text)
        layout = response.json()[0]
        self.assertNotIn(fid, [p["furniture_id"] for p in layout["placements"]])
        self.assertIn(fid, [d["furniture_id"] for d in layout["analysis"]["destinations"]])
        response = self.client.post(self.room + "/layouts/" + layout["id"] + "/apply")
        self.assertEqual(response.status_code, 200, response.text)
        response = self.client.post(self.room + "/optimize", json={
            "algorithm": "genetic", "profile": "custom", "custom_weights": {}, "budget": 15,
        })
        self.assertEqual(response.status_code, 422, response.text)

    def test_room_obstacles_are_persisted_and_analyzed(self):
        obstacle = {"x_m": 2, "y_m": 1, "width_m": .5, "depth_m": .5}
        response = self.client.post("/rooms", json={
            "length_m": 4, "width_m": 3, "doors": [{}], "obstacles": [obstacle],
        })
        self.assertEqual(response.status_code, 201, response.text)
        room_url = "/rooms/" + response.json()["id"]
        self.assertEqual(self.client.get(room_url).json()["obstacles"], [obstacle])
        self.client.post(room_url + "/furniture", json={
            "name": "Desk", "type": "desk", "width_m": 1, "depth_m": .5, "height_m": .7,
        })
        layout = self.client.post(room_url + "/optimize", json={
            "algorithm": "multi_grid", "budget": 15,
        })
        self.assertEqual(layout.status_code, 200, layout.text)
        self.assertEqual(layout.json()[0]["analysis"]["obstacles"], [[2, 1, 2.5, 1.5]])
