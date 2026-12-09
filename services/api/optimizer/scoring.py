"""Scoring — hard rules and soft scores for a furniture layout.

Follows PRE-BUILD.md Section 8.3:
- Walkway from door (hard rule, +30 if exists)
- Wall alignment (+10 per piece)
- Desk near window (+15)
- Corner obeyed (hard filter done in solver)
- Open middle (up to +20)
- No overlap / inside room (hard rules enforced by grid)
"""

from __future__ import annotations
from optimizer.grid import Grid

# ── Tunable weights ──────────────────────────────────────────────────
WALKWAY_BONUS = 30
WALL_ALIGN_BONUS = 10
DESK_WINDOW_BONUS = 15
OPEN_MIDDLE_MAX = 20


def score_layout(
    grid: Grid,
    placements: list[dict],
    preferences: dict,
) -> tuple[float, dict, bool]:
    """Score a complete layout.

    Returns (total_score, checklist_dict, is_legal).
    If is_legal is False, the layout should be discarded.
    """
    checklist = {}
    total = 0.0
    is_legal = True

    # Collect all occupied cells
    occupied: set[tuple[int, int]] = set()
    for p in placements:
        col, row = p["col"], p["row"]
        w_cells, d_cells = p["w_cells"], p["d_cells"]
        occupied |= grid.get_occupied_cells(col, row, w_cells, d_cells)

    # ── Hard rule: walkway from door to center ──
    if grid.doors:
        door = grid.doors[0]
        cx, cy = door.get("center", [0, 0])
        door_col = round(cx / Grid.CELL)
        door_row = round(cy / Grid.CELL)
        # Clamp to grid bounds
        door_col = max(0, min(door_col, grid.cols - 1))
        door_row = max(0, min(door_row, grid.rows - 1))
        has_path = grid.has_walkway(occupied, door_col, door_row)
        checklist["walkway"] = has_path
        if has_path:
            total += WALKWAY_BONUS
        else:
            if preferences.get("keep_walkway", True):
                is_legal = False
    else:
        checklist["walkway"] = True
        total += WALKWAY_BONUS

    # ── Soft: wall alignment per piece ──
    wall_aligned = 0
    for p in placements:
        if p.get("type") in ("wardrobe", "bed", "shelf"):
            if grid.touches_wall(p["col"], p["row"], p["w_cells"], p["d_cells"]):
                wall_aligned += 1
                total += WALL_ALIGN_BONUS
    checklist["wall_aligned_count"] = wall_aligned

    # ── Soft: desk near window ──
    desk_window = False
    for p in placements:
        if p.get("type") == "desk":
            for win in grid.windows:
                win_wall = win.get("wall", "north")
                if grid.is_on_wall(p["col"], p["row"], p["w_cells"], p["d_cells"], win_wall):
                    desk_window = True
                    total += DESK_WINDOW_BONUS
                    break
    checklist["desk_near_window"] = desk_window

    # ── Soft: open middle ──
    free_center = grid.count_free_center(occupied)
    total_center = grid.total_center_cells()
    openness = free_center / total_center if total_center > 0 else 0
    middle_score = round(openness * OPEN_MIDDLE_MAX, 1)
    total += middle_score
    checklist["open_middle_pct"] = round(openness * 100)

    checklist["total_score"] = round(total, 1)
    checklist["reasons"] = explain_placements(grid, placements, preferences, checklist)
    return round(total, 1), checklist, is_legal


def explain_placements(
    grid: Grid,
    placements: list[dict],
    preferences: dict,
    checklist: dict,
) -> list[dict]:
    """One plain sentence per piece. Templates only — no language model."""
    corner = preferences.get("wardrobe_corner")
    reasons = []
    for p in placements:
        name = p.get("name") or "This piece"
        kind = p.get("type") or "item"
        if kind == "wardrobe" and corner and corner != "any_wall":
            text = f"{name} is in the {corner.upper()} corner because you asked for that corner."
        elif kind == "desk" and checklist.get("desk_near_window"):
            text = f"{name} is on the window wall so the desk gets light."
        elif kind == "bed" and preferences.get("bed_not_door"):
            text = f"{name} is kept off the door so the door can open."
        elif grid.touches_wall(p["col"], p["row"], p["w_cells"], p["d_cells"]):
            text = f"{name} sits against a wall so the middle of the room stays open."
        else:
            text = f"{name} is placed where it fits without overlapping other furniture."
        reasons.append({"furniture_id": p["furniture_id"], "text": text})
    return reasons
