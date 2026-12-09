"""Rooms router — create and read rooms."""

import base64
import binascii
import json
import uuid

from fastapi import APIRouter, HTTPException, Response
from database import get_db
from models import CaptureIn, DoorIn, RoomCreate, RoomOut, Surface, WindowIn

router = APIRouter(prefix="/rooms", tags=["rooms"])


def _build_floor(length: float, width: float) -> list[list[float]]:
    """Rectangle polygon: 4 corners clockwise from origin."""
    return [[0, 0], [length, 0], [length, width], [0, width]]


def _doors_to_json(doors, width_m: float) -> str:
    result = []
    for i, d in enumerate(doors):
        result.append({
            "id": f"d{i+1}",
            "wall": d.wall,
            "center": [d.center_x, d.center_y],
            "width": d.width,
        })
    return json.dumps(result)


def _windows_to_json(windows) -> str:
    result = []
    for i, w in enumerate(windows):
        result.append({
            "id": f"w{i+1}",
            "wall": w.wall,
            "center": [w.center_x, w.center_y],
            "width": w.width,
        })
    return json.dumps(result)


ROOMS_QUERY = """
SELECT rooms.*, home_slots.home_id, room_captures.height_m,
       (SELECT group_concat(face) FROM room_surfaces WHERE room_id = rooms.id) AS surfaces
FROM rooms LEFT JOIN home_slots ON home_slots.room_id = rooms.id
LEFT JOIN room_captures ON room_captures.room_id = rooms.id
"""


def _room_out(row) -> RoomOut:
    return RoomOut(
        id=row["id"], name=row["name"], unit=row["unit"],
        length_m=row["length_m"], width_m=row["width_m"],
        floor=json.loads(row["floor_json"]), doors=json.loads(row["doors_json"]),
        windows=json.loads(row["windows_json"]), obstacles=json.loads(row["obstacles_json"]),
        home_id=row["home_id"], height_m=row["height_m"] or 2.6,
        captured_surfaces=row["surfaces"].split(",") if row["surfaces"] else [],
    )


def _capture_images(body: CaptureIn) -> dict[str, bytes]:
    images = {}
    for face, encoded in body.surfaces.items():
        try:
            content = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise HTTPException(422, "Invalid image data for " + face) from exc
        if not (content.startswith(b"\xff\xd8\xff") and content.endswith(b"\xff\xd9")):
            raise HTTPException(422, "Capture surfaces must be JPEG images")
        images[face] = content
    return images


async def _store_capture(db, room_id: str, height: float, images: dict[str, bytes]):
    await db.execute(
        """INSERT INTO room_captures (room_id, height_m) VALUES (?, ?)
           ON CONFLICT(room_id) DO UPDATE SET height_m = excluded.height_m""", (room_id, height)
    )
    await db.executemany(
        """INSERT INTO room_surfaces (room_id, face, jpeg) VALUES (?, ?, ?)
           ON CONFLICT(room_id, face) DO UPDATE SET jpeg = excluded.jpeg""",
        [(room_id, face, jpeg) for face, jpeg in images.items()],
    )


@router.post("/demo", response_model=RoomOut, status_code=201)
async def create_demo_room():
    """The beginner check room from PRE-BUILD.md section 8.6."""
    body = RoomCreate(
        name="Demo bedroom",
        length_m=4.2,
        width_m=3.5,
        doors=[DoorIn(wall="south", center_x=1.0, center_y=0.0, width=0.9)],
        windows=[WindowIn(wall="north", center_x=2.1, center_y=3.5, width=1.2)],
    )
    room = await create_room(body)
    db = await get_db()
    try:
        samples = [
            ("Wardrobe", "wardrobe", 1.2, 0.6, 2.1),
            ("Bed", "bed", 2.0, 1.6, 0.5),
            ("Desk", "desk", 1.2, 0.6, 0.75),
        ]
        for name, kind, w, d, h in samples:
            fid = str(uuid.uuid4())[:8]
            await db.execute(
                """INSERT INTO furniture
                   (id, room_id, name, type, width_m, depth_m, height_m, rotations)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (fid, room.id, name, kind, w, d, h, "[0, 90]"),
            )
        await db.commit()
    finally:
        await db.close()
    return room


@router.post("", response_model=RoomOut, status_code=201)
async def create_room(body: RoomCreate):
    room_id = str(uuid.uuid4())[:8]
    floor = _build_floor(body.length_m, body.width_m)

    # Default door on south wall if none provided
    if not body.doors:
        body.doors = []

    # Default window: none
    if not body.windows:
        body.windows = []

    doors_json = _doors_to_json(body.doors, body.width_m)
    windows_json = _windows_to_json(body.windows)

    if any(o.x_m + o.width_m > body.length_m or o.y_m + o.depth_m > body.width_m
           for o in body.obstacles):
        raise HTTPException(422, "Fixed obstacles must lie inside the room")
    obstacles = [o.model_dump() for o in body.obstacles]

    images = _capture_images(body.capture) if body.capture else None
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        if body.home_id and body.slot_id:
            cursor = await db.execute(
                "SELECT room_id FROM home_slots WHERE id = ? AND home_id = ?",
                (body.slot_id, body.home_id),
            )
            slot = await cursor.fetchone()
            if slot is None:
                raise HTTPException(404, "Home room slot not found")
            if slot["room_id"] is not None:
                raise HTTPException(409, "This home room is already set up")
        await db.execute(
            """INSERT INTO rooms (id, name, unit, length_m, width_m, floor_json, doors_json, windows_json, obstacles_json)
               VALUES (?, ?, 'm', ?, ?, ?, ?, ?, ?)""",
            (room_id, body.name, body.length_m, body.width_m,
             json.dumps(floor), doors_json, windows_json, json.dumps(obstacles)),
        )
        if body.home_id and body.slot_id:
            await db.execute("UPDATE home_slots SET room_id = ? WHERE id = ?", (room_id, body.slot_id))
        if images is not None and body.capture is not None:
            await _store_capture(db, room_id, body.capture.height_m, images)
        await db.commit()
        cursor = await db.execute(ROOMS_QUERY + " WHERE rooms.id = ?", (room_id,))
        return _room_out(await cursor.fetchone())
    finally:
        await db.close()


@router.get("", response_model=list[RoomOut])
async def list_rooms():
    db = await get_db()
    try:
        cursor = await db.execute(ROOMS_QUERY + " ORDER BY rooms.created_at DESC")
        return [_room_out(row) for row in await cursor.fetchall()]
    finally:
        await db.close()


@router.get("/{room_id}", response_model=RoomOut)
async def get_room(room_id: str):
    db = await get_db()
    try:
        cursor = await db.execute(ROOMS_QUERY + " WHERE rooms.id = ?", (room_id,))
        row = await cursor.fetchone()
        if row is None:
            raise HTTPException(404, "Room not found")
        return _room_out(row)
    finally:
        await db.close()


@router.put("/{room_id}/capture", response_model=RoomOut)
async def save_capture(room_id: str, body: CaptureIn):
    images = _capture_images(body)
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        cursor = await db.execute("SELECT id FROM rooms WHERE id = ?", (room_id,))
        if await cursor.fetchone() is None:
            raise HTTPException(404, "Room not found")
        await _store_capture(db, room_id, body.height_m, images)
        await db.commit()
        cursor = await db.execute(ROOMS_QUERY + " WHERE rooms.id = ?", (room_id,))
        return _room_out(await cursor.fetchone())
    finally:
        await db.close()


@router.get("/{room_id}/capture/{face}")
async def room_surface(room_id: str, face: Surface):
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT jpeg FROM room_surfaces WHERE room_id = ? AND face = ?", (room_id, face)
        )
        row = await cursor.fetchone()
        if row is None:
            raise HTTPException(404, "Room surface not found")
        return Response(row["jpeg"], media_type="image/jpeg",
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
    finally:
        await db.close()


@router.delete("/{room_id}", status_code=204)
async def delete_room(room_id: str):
    db = await get_db()
    try:
        await db.execute("DELETE FROM rooms WHERE id = ?", (room_id,))
        await db.commit()
    finally:
        await db.close()
