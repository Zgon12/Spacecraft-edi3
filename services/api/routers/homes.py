"""A home groups named room slots while room optimization stays independent."""

import uuid

from fastapi import APIRouter, HTTPException

from database import get_db
from models import HomeCreate, HomeOut, HomeSlotCreate

router = APIRouter(prefix="/homes", tags=["homes"])


async def read_home(db, home_id: str) -> HomeOut:
    cursor = await db.execute("SELECT * FROM homes WHERE id = ?", (home_id,))
    home = await cursor.fetchone()
    if home is None:
        raise HTTPException(404, "Home not found")
    cursor = await db.execute(
        """SELECT home_slots.id, home_slots.name, home_slots.room_id,
                  rooms.length_m, rooms.width_m, room_captures.room_id IS NOT NULL AS captured
           FROM home_slots
           LEFT JOIN rooms ON rooms.id = home_slots.room_id
           LEFT JOIN room_captures ON room_captures.room_id = rooms.id
           WHERE home_slots.home_id = ? ORDER BY home_slots.rowid""", (home_id,)
    )
    return HomeOut(**dict(home), rooms=[dict(row) for row in await cursor.fetchall()])


@router.get("", response_model=list[HomeOut])
async def list_homes():
    db = await get_db()
    try:
        cursor = await db.execute("SELECT id FROM homes ORDER BY rowid DESC")
        return [await read_home(db, row["id"]) for row in await cursor.fetchall()]
    finally:
        await db.close()


@router.post("", response_model=HomeOut, status_code=201)
async def create_home(body: HomeCreate):
    home_id = uuid.uuid4().hex
    db = await get_db()
    try:
        await db.execute("INSERT INTO homes VALUES (?, ?, ?)",
                         (home_id, body.name.strip() or "My home", body.bhk))
        names = ["Living room", "Kitchen", *[f"Bedroom {n}" for n in range(1, body.bhk + 1)]]
        await db.executemany("INSERT INTO home_slots (id, home_id, name) VALUES (?, ?, ?)",
                             [(uuid.uuid4().hex, home_id, name) for name in names])
        await db.commit()
        return await read_home(db, home_id)
    finally:
        await db.close()


@router.get("/{home_id}", response_model=HomeOut)
async def get_home(home_id: str):
    db = await get_db()
    try:
        return await read_home(db, home_id)
    finally:
        await db.close()


@router.post("/{home_id}/rooms", response_model=HomeOut, status_code=201)
async def add_home_slot(home_id: str, body: HomeSlotCreate):
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Enter a room name")
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        home = await read_home(db, home_id)
        if len(home.rooms) >= 30:
            raise HTTPException(422, "This home already has 30 rooms")
        await db.execute("INSERT INTO home_slots (id, home_id, name) VALUES (?, ?, ?)",
                         (uuid.uuid4().hex, home_id, name))
        await db.commit()
        return await read_home(db, home_id)
    finally:
        await db.close()
