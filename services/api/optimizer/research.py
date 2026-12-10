"""Search orchestration. Both proposed searches use the independent evaluator."""

from math import ceil, hypot
from random import Random
from time import perf_counter

from optimizer.grid import Grid
from optimizer.layout_search import search
from optimizer.scoring import score_layout
from optimizer.solver import solve
from optimizer.spatial import SpatialModel, footprint, opening_zone, placement_conflicts, rotations, weights_for


def optimize(room, items, preferences, *, algorithm="multi_grid", profile="student",
             custom_weights=None, clearance=.60, seed=42, budget=150, fixed=(),
             zone_depths=None):
    started = perf_counter()
    model = SpatialModel(room, items, clearance, zone_depths, fixed)
    weights = weights_for(profile, custom_weights)
    movable = [{**item, "rotations": rotations(item)} for item in items
               if item["id"] not in model.fixed_ids]
    if not movable:
        raise ValueError("At least one piece of furniture must be movable")
    if len(movable) > 30:
        raise ValueError("Select at most 30 movable furniture items")
    ranked = {}
    curve = []
    evaluated = 0
    valid = 0
    best = None

    def register(placements, score, checklist, accepted):
        nonlocal evaluated, valid, best
        evaluated += 1
        if accepted:
            valid += 1
            key = tuple(sorted((p["furniture_id"], p["x_m"], p["y_m"], p["rotation_deg"])
                               for p in placements))
            ranked[key] = (score, placements, checklist)
            if best is None or score > best:
                best = score
                curve.append([evaluated, score])
        return score

    def fitness(placements):
        return model.evaluate(placements + model.fixed, weights, preferences, profile)

    def accept_pose(item, pose, placed):
        box, opening = footprint(item, pose), opening_zone(item, pose)
        if not model.can_place(item, pose, model.fixed_boxes, box):
            return False
        for other in placed:
            piece = model.items[other["furniture_id"]]
            if placement_conflicts(box, opening, footprint(piece, other), opening_zone(piece, other)):
                return False
        return True

    if algorithm == "baseline":
        fixed_grid = []
        for pose, box in zip(model.fixed, model.fixed_boxes):
            col, row = int(box.x / Grid.CELL), int(box.y / Grid.CELL)
            fixed_grid.append({**pose, "col": col, "row": row,
                               "w_cells": ceil(box.right / Grid.CELL) - col,
                               "d_cells": ceil(box.bottom / Grid.CELL) - row,
                               "name": model.items[pose["furniture_id"]]["name"],
                               "type": model.items[pose["furniture_id"]]["type"]})

        def evaluate_grid(grid, placements, prefs):
            score, checklist, accepted = score_layout(grid, placements + fixed_grid, prefs)
            register(placements, score, checklist, accepted)
            return score, checklist, accepted

        result = solve(room, movable, preferences, seed=seed, budget=budget,
                       evaluator=evaluate_grid, accept_pose=accept_pose,
                       node_budget=max(500, budget * 20))
        search_steps = result["nodes"]
        termination = "evaluation budget" if evaluated == budget else "grid search ended"
    else:
        search_steps, termination = search(
            model, movable, preferences, fitness, register, Random(seed), budget, algorithm)
    runtime_ms = (perf_counter() - started) * 1000
    layouts = []
    ordered = sorted(ranked.items(), key=lambda entry: -entry[1][0])
    selected = ordered[:3] if algorithm == "baseline" else select_alternatives(ordered)
    for _, (score, placements, checklist) in selected:
        metrics = model.evaluate(placements + model.fixed, weights, preferences, profile, details=True)
        layouts.append({"score": round(score, 4), "placements": placements,
                        "checklist": checklist, "analysis": metrics})
    return {
        "layouts": layouts, "algorithm": algorithm, "seed": seed, "budget": budget,
        "evaluations": evaluated, "valid_evaluations": valid, "search_steps": search_steps,
        "runtime_ms": runtime_ms, "convergence": curve, "termination": termination,
    }


def select_alternatives(ranked):
    """Keep the top score and prefer clearly different, similarly scoring layouts."""
    if not ranked:
        return []
    selected = ranked[:1]
    best_score = selected[0][1][0]
    for entry in ranked[1:]:
        if best_score - entry[1][0] > 4:
            break
        if all(layout_difference(entry[0], previous[0]) >= .35 for previous in selected):
            selected.append(entry)
            if len(selected) == 3:
                return selected
    used = {key for key, _ in selected}
    selected.extend(entry for entry in ranked if entry[0] not in used)
    return sorted(selected[:3], key=lambda entry: -entry[1][0])


def layout_difference(left, right):
    # Each layout key is sorted by furniture ID, so poses line up by index.
    return max(
        hypot(a[1] - b[1], a[2] - b[2]) + (.35 if a[3] != b[3] else 0)
        for a, b in zip(left, right)
    )
