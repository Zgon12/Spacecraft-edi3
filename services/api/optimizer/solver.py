"""Solver — grid-search optimizer that places furniture and returns top 3 layouts.

Follows PRE-BUILD.md Section 8.2:
- Rotation 0 and 90 only
- Slide items along walls in 10 cm steps, plus some middle positions
- Sort furniture: largest area first, constrained items even earlier
- Nested loops with budget cap (2000 attempts)
- Return top 3 layouts by score, or failure report
"""

from __future__ import annotations
import math
import random
from typing import Optional

from optimizer.grid import Grid
from optimizer.scoring import score_layout


MAX_CANDIDATES_PER_ITEM = 30
MAX_COMPLETE_ATTEMPTS = 2000
TOP_N = 3


def _item_size_cells(item: dict, rotation: int) -> tuple[int, int]:
    """Return (w_cells, d_cells) for a piece at given rotation."""
    w = item["width_m"]
    d = item["depth_m"]
    if rotation % 180 == 90:
        w, d = d, w
    return max(1, round(w / Grid.CELL)), max(1, round(d / Grid.CELL))


def _generate_candidates(
    grid: Grid,
    item: dict,
    occupied: set[tuple[int, int]],
    preferences: dict,
    rng=random,
) -> list[dict]:
    """Generate candidate poses for one furniture item."""
    candidates = []
    item_type = item.get("type", "")
    rotations = item.get("rotations", [0, 90])

    for rot in rotations:
        w_cells, d_cells = _item_size_cells(item, rot)

        # Piece that fills the room exactly (beginner fit test).
        if w_cells == grid.cols and d_cells == grid.rows:
            if grid.can_place(0, 0, w_cells, d_cells, occupied):
                candidates.append({"col": 0, "row": 0, "rot": rot,
                                   "w_cells": w_cells, "d_cells": d_cells})

        # Slide along all four walls in 10 cm (1 cell) steps
        step = 1

        # South wall (row near 0)
        for c in range(0, grid.cols - w_cells + 1, step):
            for r in [1]:  # Just inside wall margin
                if grid.can_place(c, r, w_cells, d_cells, occupied):
                    candidates.append({"col": c, "row": r, "rot": rot,
                                       "w_cells": w_cells, "d_cells": d_cells})

        # North wall
        for c in range(0, grid.cols - w_cells + 1, step):
            r = grid.rows - d_cells - 1
            if r >= 0 and grid.can_place(c, r, w_cells, d_cells, occupied):
                candidates.append({"col": c, "row": r, "rot": rot,
                                   "w_cells": w_cells, "d_cells": d_cells})

        # West wall
        for r in range(0, grid.rows - d_cells + 1, step):
            if grid.can_place(1, r, w_cells, d_cells, occupied):
                candidates.append({"col": 1, "row": r, "rot": rot,
                                   "w_cells": w_cells, "d_cells": d_cells})

        # East wall
        for r in range(0, grid.rows - d_cells + 1, step):
            c = grid.cols - w_cells - 1
            if c >= 0 and grid.can_place(c, r, w_cells, d_cells, occupied):
                candidates.append({"col": c, "row": r, "rot": rot,
                                   "w_cells": w_cells, "d_cells": d_cells})

        # A few middle positions (for tables/desks)
        if item_type in ("table", "desk"):
            mid_c = (grid.cols - w_cells) // 2
            mid_r = (grid.rows - d_cells) // 2
            for dc in range(-3, 4, 3):
                for dr in range(-3, 4, 3):
                    c, r = mid_c + dc, mid_r + dr
                    if 0 <= c < grid.cols and 0 <= r < grid.rows:
                        if grid.can_place(c, r, w_cells, d_cells, occupied):
                            candidates.append({"col": c, "row": r, "rot": rot,
                                               "w_cells": w_cells, "d_cells": d_cells})

    # Apply preference filters
    corner = preferences.get("wardrobe_corner")
    if corner and corner != "any_wall" and item_type == "wardrobe":
        candidates = [c for c in candidates
                      if grid.is_near_corner(c["col"], c["row"],
                                             c["w_cells"], c["d_cells"], corner)]

    if preferences.get("bed_not_door") and item_type == "bed" and grid.doors:
        door = grid.doors[0]
        door_col = round(door["center"][0] / Grid.CELL)
        # Remove candidates directly in front of door (within 1m)
        candidates = [c for c in candidates
                      if abs(c["col"] - door_col) > round(1.0 / Grid.CELL)]

    if preferences.get("desk_near_window") and item_type == "desk":
        window_candidates = []
        for c in candidates:
            for win in grid.windows:
                if grid.is_on_wall(c["col"], c["row"],
                                   c["w_cells"], c["d_cells"],
                                   win.get("wall", "north")):
                    window_candidates.append(c)
                    break
        if window_candidates:
            candidates = window_candidates

    # Deduplicate by (col, row, rot)
    seen = set()
    unique = []
    for c in candidates:
        key = (c["col"], c["row"], c["rot"])
        if key not in seen:
            seen.add(key)
            unique.append(c)
    candidates = unique

    # Shuffle and limit
    rng.shuffle(candidates)
    return candidates[:MAX_CANDIDATES_PER_ITEM]


def _sort_items(items: list[dict], preferences: dict) -> list[dict]:
    """Sort: constrained items first, then largest area first."""
    def sort_key(item):
        area = item["width_m"] * item["depth_m"]
        # Constrained items get priority (lower = earlier)
        constrained = 0
        if item.get("type") == "wardrobe" and preferences.get("wardrobe_corner"):
            constrained = -1000
        return (constrained, -area)

    return sorted(items, key=sort_key)


def solve(
    room: dict,
    items: list[dict],
    preferences: dict,
    *,
    seed=None,
    budget=MAX_COMPLETE_ATTEMPTS,
    evaluator=None,
    accept_pose=None,
    candidate_preferences=None,
    node_budget=None,
) -> dict:
    """Run the optimizer. Returns {"layouts": [...], "errors": [...]}.

    Each layout has "placements", "score", "checklist".
    """
    grid = Grid(
        length_m=room["length_m"],
        width_m=room["width_m"],
        doors=room.get("doors", []),
        windows=room.get("windows", []),
    )

    rng = random if seed is None else random.Random(seed)
    candidate_preferences = preferences if candidate_preferences is None else candidate_preferences
    sorted_items = _sort_items(items, candidate_preferences)
    errors: list[str] = []
    all_layouts: list[dict] = []
    attempts = 0
    nodes = 0
    errors_seen = set()

    def _search(idx: int, placed: list[dict], occupied: set[tuple[int, int]]):
        nonlocal attempts, nodes
        if attempts >= budget or (node_budget is not None and nodes >= node_budget):
            return

        nodes += 1
        if idx == len(sorted_items):
            # Complete layout — score it
            attempts += 1
            if evaluator is None:
                score_val, checklist, is_legal = score_layout(grid, placed, preferences)
            else:
                score_val, checklist, is_legal = evaluator(grid, placed, preferences)
            if is_legal:
                all_layouts.append({
                    "placements": [dict(p) for p in placed],
                    "score": score_val,
                    "checklist": checklist,
                })
            return

        item = sorted_items[idx]
        candidates = _generate_candidates(grid, item, occupied, candidate_preferences, rng)

        if not candidates and item["id"] not in errors_seen:
            errors_seen.add(item["id"])
            errors.append(
                f"No legal position for '{item['name']}' ({item['type']}). "
                f"Room may be too small or preferences too strict."
            )
            return

        for cand in candidates:
            if attempts >= budget or (node_budget is not None and nodes >= node_budget):
                return
            new_occupied = occupied | grid.get_occupied_cells(
                cand["col"], cand["row"], cand["w_cells"], cand["d_cells"]
            )
            placement = {
                "furniture_id": item["id"],
                "name": item["name"],
                "type": item.get("type", ""),
                "col": cand["col"],
                "row": cand["row"],
                "w_cells": cand["w_cells"],
                "d_cells": cand["d_cells"],
                "rotation_deg": cand["rot"],
                "x_m": round(cand["col"] * Grid.CELL, 2),
                "y_m": round(cand["row"] * Grid.CELL, 2),
            }
            if accept_pose is None or accept_pose(item, placement, placed):
                _search(idx + 1, placed + [placement], new_occupied)

    _search(0, [], set())

    # Sort by score descending, take top 3
    all_layouts.sort(key=lambda l: l["score"], reverse=True)

    # Deduplicate very similar layouts (same positions rounded to 10cm)
    unique_layouts = []
    seen_keys = set()
    for layout in all_layouts:
        key = tuple(
            (p["furniture_id"], p["col"], p["row"], p["rotation_deg"])
            for p in layout["placements"]
        )
        if key not in seen_keys:
            seen_keys.add(key)
            unique_layouts.append(layout)
        if len(unique_layouts) >= TOP_N:
            break

    return {
        "layouts": unique_layouts[:TOP_N],
        "errors": errors,
        "attempts": attempts,
        "nodes": nodes,
    }
