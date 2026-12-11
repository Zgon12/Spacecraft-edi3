"""Rooms router — create and read rooms."""

import base64
import binascii
import json
import uuid

from fastapi import APIRouter, HTTPException, Response
from database import get_db
from models import CaptureIn, CapturedFurnitureIn, DoorIn, RoomCreate, RoomOut, Surface, WindowIn
from optimizer.spatial import Box, access_zone, footprint, opening_zone, placement_conflicts, room_door_zone, rotations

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


BED_SIDE_CLEARANCE = .55
STORAGE_TYPES = {"wardrobe", "drawer", "dresser"}


def _placement_priority(item):
    placed = item["x_m"] is not None and item["y_m"] is not None
    priority = 0 if item["type"] == "bed" else 1 if item["type"] in STORAGE_TYPES else 2
    # An unlocated cabinet should find a wall around furniture the scan already located.
    if not placed and priority != 0:
        priority += 2
    return priority, -item["width_m"] * item["depth_m"]


def _bed_sides(item, pose, box):
    side = access_zone(item, pose, BED_SIDE_CLEARANCE)
    other = Box(box.x + box.right - side.right, box.y + box.bottom - side.bottom,
                box.x + box.right - side.x, box.y + box.bottom - side.y)
    return side, other


def _place_detected_furniture(item, room, obstacles, placements):
    def fits(pose):
        box, opening = footprint(item, pose), opening_zone(item, pose)
        return (box.inside(room)
                and (opening is None or opening.inside(room))
                and not any(placement_conflicts(box, opening, obstacle, None) for obstacle in obstacles)
                and not any(placement_conflicts(box, opening, *other) for other in placements))

    bed = item["type"] == "bed"
    storage = item["type"] in STORAGE_TYPES
    has_pose = item["x_m"] is not None and item["y_m"] is not None
    if not (bed or storage) and has_pose and item["rotation_deg"] in rotations(item) and fits(item):
        return item, None
    preferred = footprint(item, item) if has_pose else None
    candidates = []
    for rotation in rotations(item):
        shape = footprint(item, {"x_m": 0, "y_m": 0, "rotation_deg": rotation})
        limit_x, limit_y = room.right - shape.right, room.bottom - shape.bottom
        if limit_x < 0 or limit_y < 0:
            continue
        # Include exact wall positions and bound the search for large rooms.
        xs = {limit_x * i / 24 for i in range(25)}
        ys = {limit_y * i / 24 for i in range(25)}
        if preferred:
            target_x = (preferred.x + preferred.right - shape.right) / 2
            target_y = (preferred.y + preferred.bottom - shape.bottom) / 2
            xs.add(max(0, min(limit_x, target_x)))
            ys.add(max(0, min(limit_y, target_y)))
        for x in xs:
            for y in ys:
                gaps = (y, limit_x - x, limit_y - y, x)  # south, east, north, west
                if preferred:
                    cost = (x - target_x) ** 2 + (y - target_y) ** 2
                else:
                    cost = min(gaps)
                if bed:
                    head = 1 if item["width_m"] > item["depth_m"] else 2
                    cost += 4 * gaps[(head + rotation // 90) % 4]
                elif storage:
                    cost += 3 * gaps[rotation // 90]
                candidates.append((cost, rotation != item["rotation_deg"], x, y, rotation))
    fallback = None
    for _, _, x, y, rotation in sorted(candidates):
        pose = {**item, "x_m": x, "y_m": y, "rotation_deg": rotation}
        if not fits(pose):
            continue
        if bed:
            for side in _bed_sides(item, pose, footprint(item, pose)):
                if (side.inside(room) and not any(side.overlaps(o) for o in obstacles)
                        and all(not side.overlaps(box) for box, _ in placements)):
                    return pose, side
        elif storage:
            opening = opening_zone(item, pose)
            if all(zone is None or not opening.overlaps(zone) for _, zone in placements):
                return pose, None
        else:
            return pose, None
        if fallback is None:
            fallback = pose
    return fallback or {**item, "x_m": None, "y_m": None}, None


def _layout_obstacles(room, doors, obstacles):
    occupied = [Box.sized(o["x_m"], o["y_m"], o["width_m"], o["depth_m"]) for o in obstacles]
    for door in doors:
        wall = door["wall"]
        horizontal = wall in ("north", "south")
        center = door["center"][0 if horizontal else 1]
        span = room.right if horizontal else room.bottom
        start, end = max(0, center - door["width"] / 2), min(span, center + door["width"] / 2)
        if wall in ("north", "south", "east", "west") and end > start:
            occupied.append(room_door_zone(room, wall, start, end))
    return occupied


async def _store_detected_furniture(db, room_id: str, items: list[CapturedFurnitureIn],
                                   room: Box, doors: list[dict], obstacles: list[dict]):
    if not items:
        return
    cursor = await db.execute("SELECT * FROM furniture WHERE room_id = ?", (room_id,))
    existing = [dict(row) for row in await cursor.fetchall()]
    placements = []
    for item in existing:
        if item["x_m"] is not None and item["y_m"] is not None:
            pose = {**item, "rotation_deg": item["rotation_deg"] or 0}
            box = footprint(item, pose)
            opening = opening_zone(item, pose) if pose["rotation_deg"] in (0, 90, 180, 270) else None
            placements.append((box, opening))
    occupied = _layout_obstacles(room, doors, obstacles)
    names = {(item["type"], item["name"].strip().casefold()): item for item in existing}
    rows = []
    seen = set()
    for item in sorted(items, key=lambda item: _placement_priority(item.model_dump())):
        name_key = (item.type, item.name.strip().casefold())
        if name_key in seen:
            continue
        seen.add(name_key)
        previous = names.get(name_key)
        if previous is not None:
            if previous["x_m"] is None or previous["y_m"] is None:
                turns = [angle for angle in json.loads(previous["rotations"]) if angle in (0, 90, 180, 270)] or [0, 90]
                pose, side = _place_detected_furniture(
                    {**previous, "x_m": item.x_m, "y_m": item.y_m,
                     "rotation_deg": item.rotation_deg if item.rotation_deg in turns else turns[0],
                     "rotations": turns}, room, occupied, placements)
                if pose["x_m"] is not None:
                    await db.execute("UPDATE furniture SET x_m = ?, y_m = ?, rotation_deg = ? WHERE id = ?",
                                     (pose["x_m"], pose["y_m"], pose["rotation_deg"], previous["id"]))
                    placements.append((footprint(pose, pose), opening_zone(pose, pose) or side))
            continue
        pose, side = _place_detected_furniture(
            {**item.model_dump(), "rotations": (0, 90, 180, 270)}, room, occupied, placements)
        if pose["x_m"] is not None:
            placements.append((footprint(pose, pose), opening_zone(pose, pose) or side))
        new_id = str(uuid.uuid4())[:8]
        rows.append((new_id, room_id, item.name, item.type, item.width_m, item.depth_m,
                     item.height_m, "[0, 90, 180, 270]", pose["x_m"], pose["y_m"], pose["rotation_deg"]))
    await db.executemany(
        """INSERT INTO furniture
           (id, room_id, name, type, width_m, depth_m, height_m, rotations, x_m, y_m, rotation_deg)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", rows,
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
            await _store_detected_furniture(db, room_id, body.capture.furniture, Box.sized(0, 0, body.length_m, body.width_m),
                                            json.loads(doors_json), obstacles)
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
        cursor = await db.execute("SELECT length_m, width_m, doors_json, obstacles_json FROM rooms WHERE id = ?", (room_id,))
        room = await cursor.fetchone()
        if room is None:
            raise HTTPException(404, "Room not found")
        await _store_capture(db, room_id, body.height_m, images)
        await _store_detected_furniture(db, room_id, body.furniture, Box.sized(0, 0, room["length_m"], room["width_m"]),
                                        json.loads(room["doors_json"]), json.loads(room["obstacles_json"]))
        await db.commit()
        cursor = await db.execute(ROOMS_QUERY + " WHERE rooms.id = ?", (room_id,))
        return _room_out(await cursor.fetchone())
    finally:
        await db.close()


@router.post("/{room_id}/arrange")
async def arrange_room(room_id: str):
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        cursor = await db.execute("SELECT * FROM rooms WHERE id = ?", (room_id,))
        room = await cursor.fetchone()
        if room is None:
            raise HTTPException(404, "Room not found")
        bounds = Box.sized(0, 0, room["length_m"], room["width_m"])
        obstacles = _layout_obstacles(bounds, json.loads(room["doors_json"]), json.loads(room["obstacles_json"]))
        cursor = await db.execute("SELECT * FROM furniture WHERE room_id = ? ORDER BY rowid", (room_id,))
        items = [dict(row) for row in await cursor.fetchall()]
        if not items or len(items) > 30:
            raise HTTPException(422, "Arrange works with 1 to 30 furniture pieces.")
        placements = []
        updates = []
        for item in sorted(items, key=_placement_priority):
            item["rotations"] = json.loads(item["rotations"])
            item["rotation_deg"] = item["rotation_deg"] or 0
            pose, side = _place_detected_furniture(item, bounds, obstacles, placements)
            if pose["x_m"] is None:
                if item["x_m"] is not None and item["y_m"] is not None:
                    raise HTTPException(409, "Could not fit all placed pieces with their opening space.")
                continue
            placements.append((footprint(pose, pose), opening_zone(pose, pose) or side))
            updates.append((pose["x_m"], pose["y_m"], pose["rotation_deg"], item["id"]))
        await db.executemany("UPDATE furniture SET x_m = ?, y_m = ?, rotation_deg = ? WHERE id = ?", updates)
        await db.commit()
        return {"placed": len(updates), "unplaced": len(items) - len(updates)}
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
