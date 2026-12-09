"""SpaceCraft API — database setup (SQLite with aiosqlite)."""

import aiosqlite
import os
from contextvars import ContextVar

DB_PATH = os.getenv("SPACECRAFT_DB_PATH") or os.path.join(
    os.path.dirname(__file__), "..", "..", "data", "spacecraft.db"
)


request_db_path: ContextVar[str | None] = ContextVar("request_db_path", default=None)


async def get_db() -> aiosqlite.Connection:
    """Return a connection. Caller must close or use as context manager."""
    db = await aiosqlite.connect(request_db_path.get() or DB_PATH)
    db.row_factory = aiosqlite.Row
    await db.execute("PRAGMA journal_mode=WAL")
    await db.execute("PRAGMA foreign_keys=ON")
    return db


async def init_db():
    """Create tables if they don't exist."""
    path = request_db_path.get() or DB_PATH
    os.makedirs(os.path.dirname(path), exist_ok=True)
    async with aiosqlite.connect(path) as db:
        await db.executescript(
            """
            CREATE TABLE IF NOT EXISTS rooms (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL DEFAULT 'My Room',
                unit        TEXT NOT NULL DEFAULT 'm',
                length_m    REAL NOT NULL,
                width_m     REAL NOT NULL,
                floor_json  TEXT NOT NULL,
                doors_json  TEXT NOT NULL DEFAULT '[]',
                windows_json TEXT NOT NULL DEFAULT '[]',
                obstacles_json TEXT NOT NULL DEFAULT '[]',
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS homes (
                id   TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                bhk  INTEGER NOT NULL CHECK (bhk BETWEEN 1 AND 3)
            );

            CREATE TABLE IF NOT EXISTS home_slots (
                id      TEXT PRIMARY KEY,
                home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
                name    TEXT NOT NULL,
                room_id TEXT UNIQUE REFERENCES rooms(id) ON DELETE SET NULL
            );
            CREATE INDEX IF NOT EXISTS home_slots_home ON home_slots(home_id);

            CREATE TABLE IF NOT EXISTS room_captures (
                room_id  TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
                height_m REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS room_surfaces (
                room_id TEXT NOT NULL REFERENCES room_captures(room_id) ON DELETE CASCADE,
                face    TEXT NOT NULL,
                jpeg    BLOB NOT NULL,
                PRIMARY KEY (room_id, face)
            );

            CREATE TABLE IF NOT EXISTS furniture (
                id          TEXT PRIMARY KEY,
                room_id     TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
                name        TEXT NOT NULL,
                type        TEXT NOT NULL,
                width_m     REAL NOT NULL,
                depth_m     REAL NOT NULL,
                height_m    REAL NOT NULL,
                rotations   TEXT NOT NULL DEFAULT '[0, 90]',
                x_m         REAL,
                y_m         REAL,
                rotation_deg REAL DEFAULT 0,
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS layouts (
                id          TEXT PRIMARY KEY,
                room_id     TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
                placements  TEXT NOT NULL,
                score       REAL NOT NULL DEFAULT 0,
                checklist   TEXT NOT NULL DEFAULT '{}',
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS jobs (
                id          TEXT PRIMARY KEY,
                room_id     TEXT REFERENCES rooms(id),
                status      TEXT NOT NULL DEFAULT 'queued',
                known_length_m REAL,
                known_length_note TEXT,
                log         TEXT DEFAULT '',
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            );
            """
        )
        await db.commit()
