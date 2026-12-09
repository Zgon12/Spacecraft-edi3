"""Furniture router — CRUD for furniture items in a room."""

import json
import uuid

from fastapi import APIRouter, HTTPException
from database import get_db
from models import FurnitureCreate, FurnitureUpdate, FurnitureOut

router = APIRouter(prefix="/rooms/{room_id}/furniture", tags=["furniture"])


def _row_to_out(r) -> FurnitureOut:
    return FurnitureOut(
        id=r["id"], room_id=r["room_id"],
        name=r["name"], type=r["type"],
        width_m=r["width_m"], depth_m=r["depth_m"], height_m=r["height_m"],
        rotations=json.loads(r["rotations"]),
        x_m=r["x_m"], y_m=r["y_m"],
        rotation_deg=r["rotation_deg"] or 0,
    )


@router.post("", response_model=FurnitureOut, status_code=201)
async def add_furniture(room_id: str, body: FurnitureCreate):
    fid = str(uuid.uuid4())[:8]
    db = await get_db()
    try:
        # Verify room exists
        cursor = await db.execute("SELECT id FROM rooms WHERE id = ?", (room_id,))
        if not await cursor.fetchone():
            raise HTTPException(404, "Room not found")

        await db.execute(
            """INSERT INTO furniture (id, room_id, name, type, width_m, depth_m, height_m, rotations)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (fid, room_id, body.name, body.type,
             body.width_m, body.depth_m, body.height_m,
             json.dumps(body.rotations)),
        )
        await db.commit()

        cursor = await db.execute("SELECT * FROM furniture WHERE id = ?", (fid,))
        row = await cursor.fetchone()
    finally:
        await db.close()

    return _row_to_out(row)


@router.get("", response_model=list[FurnitureOut])
async def list_furniture(room_id: str):
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT * FROM furniture WHERE room_id = ? ORDER BY created_at", (room_id,)
        )
        rows = await cursor.fetchall()
    finally:
        await db.close()

    return [_row_to_out(r) for r in rows]


@router.put("/{fid}", response_model=FurnitureOut)
async def update_furniture(room_id: str, fid: str, body: FurnitureUpdate):
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT * FROM furniture WHERE id = ? AND room_id = ?", (fid, room_id)
        )
        existing = await cursor.fetchone()
        if not existing:
            raise HTTPException(404, "Furniture not found")

        updates = {}
        for field, value in body.model_dump(exclude_unset=True).items():
            updates[field] = value

        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            values = list(updates.values()) + [fid]
            await db.execute(
                f"UPDATE furniture SET {set_clause} WHERE id = ?", values
            )
            await db.commit()

        cursor = await db.execute("SELECT * FROM furniture WHERE id = ?", (fid,))
        row = await cursor.fetchone()
    finally:
        await db.close()

    return _row_to_out(row)


@router.delete("/{fid}", status_code=204)
async def delete_furniture(room_id: str, fid: str):
    db = await get_db()
    try:
        await db.execute(
            "DELETE FROM furniture WHERE id = ? AND room_id = ?", (fid, room_id)
        )
        await db.commit()
    finally:
        await db.close()
