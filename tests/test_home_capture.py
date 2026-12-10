"""Exercise home creation and saved capture surfaces through the public API."""

from base64 import b64decode
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from tests.test_research_api import app

JPEG = (
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsL"
    "DBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/"
    "wAALCAACAAIBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAA"
    "AAAAAAAAAAAA/9oACAEBAAA/AK4Ad//Z"
)


class HomeCaptureTests(TestCase):
    def test_all_bhk_presets_and_custom_slot(self):
        with TemporaryDirectory() as folder, patch("database.DB_PATH", str(Path(folder) / "test.db")):
            with TestClient(app) as client:
                for bedrooms in (1, 2, 3):
                    response = client.post("/homes", json={"name": "Flat", "bhk": bedrooms})
                    self.assertEqual(response.status_code, 201, response.text)
                    home = response.json()
                    names = [room["name"] for room in home["rooms"]]
                    self.assertEqual(names, ["Living room", "Kitchen"] + [
                        f"Bedroom {n}" for n in range(1, bedrooms + 1)
                    ])
                response = client.post(f"/homes/{home['id']}/rooms", json={"name": "Bathroom"})
                self.assertEqual(response.json()["rooms"][-1]["name"], "Bathroom")

    def test_room_surfaces_are_saved_and_slot_is_atomic(self):
        with TemporaryDirectory() as folder, patch("database.DB_PATH", str(Path(folder) / "test.db")):
            with TestClient(app) as client:
                home = client.post("/homes", json={"name": "Flat", "bhk": 2}).json()
                draft = {"name": "Living room", "length_m": 4, "width_m": 3,
                         "home_id": home["id"], "slot_id": home["rooms"][0]["id"]}
                bad_capture = {**draft, "capture": {"height_m": 2.8, "surfaces": {"floor": "x" * 32}}}
                self.assertEqual(client.post("/rooms", json=bad_capture).status_code, 422)
                self.assertEqual(client.get("/rooms").json(), [])
                capture = {"height_m": 2.8, "surfaces": {"floor": JPEG}}
                response = client.post("/rooms", json={**draft, "capture": capture})
                self.assertEqual(response.status_code, 201, response.text)
                room = response.json()
                self.assertEqual(room["captured_surfaces"], ["floor"])
                self.assertEqual(room["height_m"], 2.8)
                self.assertEqual(room["home_id"], home["id"])
                self.assertEqual(client.post("/rooms", json=draft).status_code, 409)
                room_path = f"/rooms/{room['id']}"
                image = client.get(room_path + "/capture/floor")
                self.assertEqual(image.content, b64decode(JPEG))
                self.assertEqual(image.headers["content-type"], "image/jpeg")
                updated = client.put(room_path + "/capture", json={
                    "height_m": 2.8, "surfaces": {"north": JPEG},
                }).json()
                self.assertEqual(set(updated["captured_surfaces"]), {"floor", "north"})
                slot = client.get(f"/homes/{home['id']}").json()["rooms"][0]
                self.assertTrue(slot["captured"])
                self.assertEqual(slot["room_id"], room["id"])
                self.assertEqual(client.delete(room_path).status_code, 204)
                self.assertIsNone(client.get(f"/homes/{home['id']}").json()["rooms"][0]["room_id"])

    def test_detected_furniture_persists_with_surfaces_and_respects_existing_layout(self):
        with TemporaryDirectory() as folder, patch("database.DB_PATH", str(Path(folder) / "test.db")):
            with TestClient(app) as client:
                desk = {"type": "desk", "name": "Desk", "width_m": 1.2, "depth_m": .6, "height_m": .75,
                        "x_m": .2, "y_m": 1.2, "rotation_deg": 90}
                chair = {**desk, "type": "chair", "name": "Chair", "width_m": .5, "depth_m": .5,
                         "x_m": .3, "y_m": 1.3, "rotation_deg": 0}
                drawer = {**chair, "type": "drawer", "name": "Drawer", "x_m": None, "y_m": None}
                draft = {"name": "Scanned room", "length_m": 4, "width_m": 3, "capture": {
                    "height_m": 2.6, "surfaces": {"north": JPEG, "floor": JPEG}, "furniture": [desk, chair, drawer],
                }}
                response = client.post("/rooms", json=draft)
                self.assertEqual(response.status_code, 201, response.text)
                room_path = f"/rooms/{response.json()['id']}"
                furniture_path = room_path + "/furniture"
                items = {item["name"]: item for item in client.get(furniture_path).json()}
                self.assertEqual((items["Desk"]["x_m"], items["Desk"]["rotation_deg"]), (.2, 90))
                self.assertIsNotNone(items["Chair"]["x_m"])
                self.assertIsNotNone(items["Chair"]["y_m"])
                self.assertNotEqual((items["Chair"]["x_m"], items["Chair"]["y_m"]), (.3, 1.3))
                self.assertIsNotNone(items["Drawer"]["x_m"])
                self.assertIsNotNone(items["Drawer"]["y_m"])
                updated = client.put(room_path + "/capture", json={**draft["capture"], "surfaces": {"west": JPEG}})
                self.assertEqual(updated.status_code, 200, updated.text)
                self.assertEqual(set(updated.json()["captured_surfaces"]), {"north", "west", "floor"})
                self.assertEqual(len(client.get(furniture_path).json()), 3)
                bad_pose = {**desk, "name": "Broken pose", "x_m": None}
                self.assertEqual(client.put(room_path + "/capture", json={
                    "height_m": 2.6, "furniture": [bad_pose],
                }).status_code, 422)
