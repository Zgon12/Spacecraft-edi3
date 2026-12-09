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
