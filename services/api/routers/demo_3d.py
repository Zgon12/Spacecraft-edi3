"""SpaceCraft 3D Demo Router — serves 3D Golden Room model and dynamic room OBJ exports."""

import json
import os
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, PlainTextResponse

from database import get_db

router = APIRouter(prefix="/demo-3d", tags=["3d-demo"])

GOLDEN_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "golden-room")
)


@router.get("/golden-room")
async def get_golden_room_spec():
    """Returns the metadata and candidate layouts for the Golden Demo Room."""
    meta_path = os.path.join(GOLDEN_DIR, "golden_room_meta.json")
    if not os.path.isfile(meta_path):
        raise HTTPException(404, "Golden room metadata not found on disk")
    with open(meta_path, encoding="utf-8") as f:
        return json.load(f)


@router.get("/golden-room/mesh")
async def get_golden_room_mesh():
    """Download the 3D Wavefront OBJ mesh of the Golden Demo Room."""
    obj_path = os.path.join(GOLDEN_DIR, "golden_room.obj")
    if not os.path.isfile(obj_path):
        raise HTTPException(404, "Golden room OBJ model not found")
    return FileResponse(
        obj_path,
        media_type="text/plain",
        filename="spacecraft_golden_room.obj",
    )


@router.get("/golden-room/points")
async def get_golden_room_points():
    """Download the COLMAP Structure-from-Motion PLY point cloud."""
    ply_path = os.path.join(GOLDEN_DIR, "golden_room_points.ply")
    if not os.path.isfile(ply_path):
        raise HTTPException(404, "Golden room PLY points not found")
    return FileResponse(
        ply_path,
        media_type="application/octet-stream",
        filename="spacecraft_golden_room_colmap.ply",
    )


@router.get("/rooms/{room_id}/obj")
async def export_room_obj(room_id: str):
    """Dynamically generates a Wavefront OBJ representation for any saved room and its placed furniture."""
    db = await get_db()
    try:
        cursor = await db.execute("SELECT * FROM rooms WHERE id = ?", (room_id,))
        room = await cursor.fetchone()
        if not room:
            raise HTTPException(404, "Room not found")

        cursor = await db.execute("SELECT * FROM furniture WHERE room_id = ?", (room_id,))
        furniture_rows = await cursor.fetchall()
    finally:
        await db.close()

    length_m = room["length_m"]
    width_m = room["width_m"]
    height_m = 2.6
    cx = length_m / 2.0
    cz = width_m / 2.0

    lines = [
        f"# SpaceCraft 3D Room Export — Room: {room['name']} ({room_id})",
        f"# Dimensions: {length_m:.2f}m x {width_m:.2f}m x {height_m:.2f}m",
        "",
    ]

    v_count = 0

    def add_box(name, x0, y0, z0, x1, y1, z1):
        nonlocal v_count
        lines.append(f"g {name}")
        verts = [
            (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
            (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
        ]
        for v in verts:
            lines.append(f"v {v[0]:.4f} {v[1]:.4f} {v[2]:.4f}")
        s = v_count + 1
        v_count += 8
        faces = [
            (s+0, s+3, s+2, s+1), (s+4, s+5, s+6, s+7),
            (s+0, s+1, s+5, s+4), (s+3, s+7, s+6, s+2),
            (s+0, s+4, s+7, s+3), (s+1, s+2, s+6, s+5),
        ]
        for f in faces:
            lines.append(f"f {f[0]} {f[1]} {f[2]}")
            lines.append(f"f {f[0]} {f[2]} {f[3]}")
        lines.append("")

    # Floor
    add_box("Floor", -cx, -0.05, -cz, cx, 0, cz)
    # Walls
    w_th = 0.15
    add_box("Wall_West", -cx - w_th, 0, -cz, -cx, height_m, cz)
    add_box("Wall_East", cx, 0, -cz, cx + w_th, height_m, cz)
    add_box("Wall_North", -cx, 0, cz, cx, height_m, cz + w_th)
    add_box("Wall_South", -cx, 0, -cz - w_th, cx, height_m, -cz)

    # Furniture
    for f in furniture_rows:
        if f["x_m"] is None or f["y_m"] is None:
            continue
        rot = f["rotation_deg"] or 0
        w = f["depth_m"] if rot == 90 else f["width_m"]
        d = f["width_m"] if rot == 90 else f["depth_m"]
        h = f["height_m"] or 0.8
        fx0 = (f["x_m"] - cx)
        fz0 = (f["y_m"] - cz)
        fx1 = fx0 + w
        fz1 = fz0 + d
        item_name = f"{f['name']}_{f['id']}".replace(" ", "_")
        add_box(item_name, fx0, 0, fz0, fx1, h, fz1)

    return PlainTextResponse(
        "\n".join(lines),
        media_type="text/plain",
        headers={"Content-Disposition": f'attachment; filename="room_{room_id}.obj"'},
    )
