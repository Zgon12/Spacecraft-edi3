"""Search orchestration. Both proposed searches use the independent evaluator."""

from math import ceil
from random import Random
from time import perf_counter

from optimizer.grid import Grid
from optimizer.scoring import score_layout
from optimizer.solver import solve
from optimizer.spatial import SpatialModel, footprint, rotations, weights_for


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
        boxes = model.fixed_boxes + [footprint(model.items[p["furniture_id"]], p) for p in placed]
        return model.can_place(item, pose, boxes)

    if algorithm in ("baseline", "multi_grid"):
        def evaluate_grid(grid, placements, prefs):
            if algorithm == "baseline":
                fixed_grid = []
                for pose, box in zip(model.fixed, model.fixed_boxes):
                    col, row = int(box.x / Grid.CELL), int(box.y / Grid.CELL)
                    fixed_grid.append({**pose, "col": col, "row": row,
                                       "w_cells": ceil(box.right / Grid.CELL) - col,
                                       "d_cells": ceil(box.bottom / Grid.CELL) - row,
                                       "name": model.items[pose["furniture_id"]]["name"],
                                       "type": model.items[pose["furniture_id"]]["type"]})
                score, checklist, accepted = score_layout(grid, placements + fixed_grid, prefs)
            else:
                score, checklist, accepted = fitness(placements), {}, True
            register(placements, score, checklist, accepted)
            return score, checklist, accepted

        # All candidates pass exact physical checks before a fitness call.
        result = solve(room, movable, preferences, seed=seed, budget=budget,
                       evaluator=evaluate_grid, accept_pose=accept_pose,
                       candidate_preferences=preferences if algorithm == "baseline" else {},
                       node_budget=max(500, budget * 20))
        search_steps = result["nodes"]
        termination = "evaluation budget" if evaluated == budget else "grid search ended"
    else:
        search_steps, termination = genetic_search(
            model, movable, fitness, register, Random(seed), budget)
    runtime_ms = (perf_counter() - started) * 1000
    layouts = []
    for score, placements, checklist in sorted(ranked.values(), key=lambda row: -row[0])[:3]:
        metrics = model.evaluate(placements + model.fixed, weights, preferences, profile, details=True)
        layouts.append({"score": round(score, 4), "placements": placements,
                        "checklist": checklist, "analysis": metrics})
    return {
        "layouts": layouts, "algorithm": algorithm, "seed": seed, "budget": budget,
        "evaluations": evaluated, "valid_evaluations": valid, "search_steps": search_steps,
        "runtime_ms": runtime_ms, "convergence": curve, "termination": termination,
    }


def genetic_search(model, items, fitness, register, rng, budget):
    """Index chromosomes decoded with bounded random repair and valid-only ranking."""
    population_size, generations, mutation, tournament, elites = 30, 40, .15, 3, 2
    items = sorted(items, key=lambda item: -item["width_m"] * item["depth_m"])
    pools = []
    for item in items:
        candidates = []
        for rotation in rotations(item):
            w, d = item["width_m"], item["depth_m"]
            if rotation % 180 == 90:
                w, d = d, w
            # A 20 cm lattice and exact edge poses. Pool generation is deterministic.
            max_x, max_y = model.room.right - w, model.room.bottom - d
            if max_x < -1e-8 or max_y < -1e-8:
                continue
            xs = sorted({round(i * .2, 6) for i in range(int(max_x / .2) + 1)} | {max(0, max_x)})
            ys = sorted({round(i * .2, 6) for i in range(int(max_y / .2) + 1)} | {max(0, max_y)})
            for y in ys:
                for x in xs:
                    pose = {"furniture_id": item["id"], "x_m": x, "y_m": y, "rotation_deg": rotation}
                    box = footprint(item, pose)
                    if model.can_place(item, pose, model.fixed_boxes, box):
                        candidates.append((pose, box))
        if not candidates:
            return 0, "no legal pose for " + item["name"]
        pools.append(candidates)

    scores = {}
    attempts = 0

    def evaluate(genes):
        nonlocal attempts
        attempts += 1
        occupied = model.fixed_boxes.copy()
        repaired, placed = [], []
        for pool, gene in zip(pools, genes):
            alternatives = rng.sample(range(len(pool)), min(len(pool), 36))
            for index in [gene, *alternatives]:
                pose, box = pool[index]
                if not any(box.overlaps(other) for other in occupied):
                    repaired.append(index)
                    placed.append(pose)
                    occupied.append(box)
                    break
            else:
                return None
        key = tuple(repaired)
        if key in scores:
            return None
        scores[key] = register(placed, fitness(placed), {}, True)
        return scores[key], key

    population = []
    for _ in range(min(budget * 8, population_size * 12)):
        result = evaluate([rng.randrange(len(pool)) for pool in pools])
        if result is not None:
            population.append(result)
        if len(population) >= min(population_size, budget):
            break
    if not population:
        return attempts, "initialization found no valid complete layout"

    best = max(population)[0]
    stalled = 0
    for _ in range(generations):
        if len(scores) >= budget:
            return attempts, "evaluation budget"
        if attempts >= budget * 12:
            return attempts, "repair attempt budget"
        population.sort(reverse=True)
        next_population = population[:elites]
        for _ in range(population_size * 4):
            first, second = (max(rng.choices(population, k=tournament))[1] for _ in range(2))
            genes = [
                rng.randrange(len(pool)) if rng.random() < mutation else rng.choice((a, b))
                for pool, a, b in zip(pools, first, second)
            ]
            result = evaluate(genes)
            if result is not None:
                next_population.append(result)
            if (len(next_population) >= population_size or len(scores) >= budget
                    or attempts >= budget * 12):
                break
        population = next_population
        latest = max(population)[0]
        stalled = stalled + 1 if latest <= best + 1e-9 else 0
        best = max(latest, best)
        if stalled >= 8:
            return attempts, "eight generations without improvement"
    return attempts, "generation limit"
