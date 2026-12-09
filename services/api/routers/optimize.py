"""Persist and compare room optimization results."""

import json
import uuid

from fastapi import APIRouter, HTTPException
from starlette.concurrency import run_in_threadpool

from database import get_db
from models import OptimizeRequest, LayoutOut, Placement
from optimizer.research import optimize
from optimizer.spatial import SpatialModel

router = APIRouter(tags=["optimize"])


async def load_geometry(db, room_id):
    cursor = await db.execute("SELECT * FROM rooms WHERE id = ?", (room_id,))
    row = await cursor.fetchone()
    if not row:
        raise HTTPException(404, "Room not found")
    room = {"length_m": row["length_m"], "width_m": row["width_m"]}
    for key in ("doors", "windows", "obstacles"):
        room[key] = json.loads(row[key + "_json"])
    cursor = await db.execute("SELECT * FROM furniture WHERE room_id = ? ORDER BY rowid", (room_id,))
    items = [{**dict(item), "rotations": json.loads(item["rotations"])}
             for item in await cursor.fetchall()]
    return room, items


def current_pose(item):
    return {"furniture_id": item["id"], "x_m": item["x_m"], "y_m": item["y_m"],
            "rotation_deg": item["rotation_deg"]}


def snapshot(room, items, moving):
    # Poses of movable items do not affect a saved solution.
    return [room, [
        [i[k] for k in ("id", "type", "width_m", "depth_m", "height_m", "rotations")]
        + ([i[k] for k in ("x_m", "y_m", "rotation_deg")] if i["id"] not in moving else [])
        for i in items
    ]]


@router.post("/rooms/{room_id}/layouts/{layout_id}/apply")
async def apply_layout(room_id: str, layout_id: str):
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        cursor = await db.execute(
            "SELECT placements, checklist FROM layouts WHERE id = ? AND room_id = ?",
            (layout_id, room_id),
        )
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(404, "Layout not found")
        placements = json.loads(row["placements"])
        moving = {p["furniture_id"] for p in placements}
        room, items = await load_geometry(db, room_id)
        saved = json.loads(row["checklist"]).get("_geometry")
        if saved is not None and saved != snapshot(room, items, moving):
            raise HTTPException(409, "Room or furniture changed. Run optimization again.")
        if not moving.issubset({i["id"] for i in items}):
            raise HTTPException(409, "Furniture changed. Run optimization again.")
        fixed = [current_pose(i) for i in items if i["id"] not in moving and i["x_m"] is not None
                 and i["y_m"] is not None]
        participating = moving | {p["furniture_id"] for p in fixed}
        try:
            model = SpatialModel(room, [i for i in items if i["id"] in participating], fixed=fixed)
            valid = model.is_valid(placements + fixed)
        except ValueError:
            valid = False
        if not valid:
            raise HTTPException(409, "The saved layout no longer fits. Run optimization again.")
        for p in placements:
            await db.execute(
                """UPDATE furniture SET x_m = ?, y_m = ?, rotation_deg = ?
                   WHERE id = ? AND room_id = ?""",
                (p["x_m"], p["y_m"], p["rotation_deg"], p["furniture_id"], room_id),
            )
        await db.commit()
    finally:
        await db.close()
    return {"applied": layout_id, "count": len(placements)}


async def run_searches(room_id, body, algorithms):
    db = await get_db()
    try:
        room, items = await load_geometry(db, room_id)
    finally:
        await db.close()
    ids = {item["id"] for item in items}
    fixed_ids = set(body.fixed_furniture_ids)
    selected = set(body.furniture_ids) or ids
    if not (selected | fixed_ids).issubset(ids):
        raise HTTPException(422, "Selected furniture does not belong to this room")
    moving = selected - fixed_ids
    if not moving:
        raise HTTPException(400, "No movable furniture to optimize")
    fixed = []
    for item in items:
        fid = item["id"]
        placed = item["x_m"] is not None and item["y_m"] is not None
        if fid in fixed_ids and not placed:
            raise HTTPException(422, "Position fixed furniture in the 2D plan first")
        if fid not in moving and placed:
            fixed.append(current_pose(item))
    participating = moving | {p["furniture_id"] for p in fixed}
    inputs = [item for item in items if item["id"] in participating]
    baseline_legacy = len(algorithms) == 1 and body.algorithm is None
    options = {
        "profile": body.profile, "custom_weights": body.custom_weights,
        "clearance": body.clearance_m, "seed": body.seed,
        "budget": body.budget or (2000 if baseline_legacy else 150),
        "zone_depths": body.zone_depths, "fixed": fixed,
    }
    try:
        results = await run_in_threadpool(lambda: {
            algo: optimize(room, inputs, body.preferences.model_dump(), algorithm=algo, **options)
            for algo in algorithms
        })
    except (ValueError, KeyError, TypeError, OverflowError) as exc:
        raise HTTPException(422, str(exc)) from exc

    original_state = snapshot(room, items, moving)
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        new_room, new_items = await load_geometry(db, room_id)
        if snapshot(new_room, new_items, moving) != original_state:
            raise HTTPException(409, "Room or furniture changed during optimization. Run it again.")
        for result in results.values():
            out = []
            stats = {key: value for key, value in result.items() if key != "layouts"}
            for layout in result["layouts"]:
                layout_id = uuid.uuid4().hex
                placements = [Placement.model_validate(p) for p in layout["placements"]]
                persisted = {**layout["checklist"], "_geometry": original_state}
                await db.execute(
                    """INSERT INTO layouts (id, room_id, placements, score, checklist)
                       VALUES (?, ?, ?, ?, ?)""",
                    (layout_id, room_id, json.dumps([p.model_dump() for p in placements]),
                     layout["score"], json.dumps(persisted)),
                )
                out.append(LayoutOut(
                    id=layout_id, score=layout["score"], placements=placements,
                    checklist=layout["checklist"],
                    analysis=None if baseline_legacy else layout["analysis"],
                    search=None if baseline_legacy else stats,
                ))
            result["layouts"] = out
        await db.commit()
    finally:
        await db.close()
    return results


@router.post("/rooms/{room_id}/optimize", response_model=list[LayoutOut], response_model_exclude_none=True)
async def optimize_room(room_id: str, body: OptimizeRequest):
    algorithm = body.algorithm or "baseline"
    results = await run_searches(room_id, body, [algorithm])
    result = results[algorithm]
    if not result["layouts"]:
        raise HTTPException(422, f"No valid layout found within the search limits ({result['termination']})")
    return result["layouts"]


@router.post("/rooms/{room_id}/optimize/compare")
async def compare_room(room_id: str, body: OptimizeRequest):
    return await run_searches(room_id, body, ["baseline", "multi_grid", "genetic"])
