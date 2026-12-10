"""Budgeted multi-start construction and refinement for proposed layout searches."""

from dataclasses import dataclass
from functools import partial
from math import ceil, sqrt

from optimizer.spatial import EPS, Box, access_zone, footprint, opening_zone, placement_conflicts

GRID_STEP = .2
CONSTRUCTION_TRIALS = 18


@dataclass(frozen=True, slots=True)
class Candidate:
    pose: dict
    box: Box
    zone: Box
    opening: Box | None
    preference: float


def make_candidate(model, item, preferences, pose):
    box = footprint(item, pose)
    if not model.can_place(item, pose, model.fixed_boxes, box):
        return None
    kind = item.get("type", "")
    zone = access_zone(item, pose, model.zone_depths.get(kind, .65))
    checks = list(model.preference_checks(kind, box, preferences))
    ergonomic = zone.inside(model.room) and not any(
        zone.overlaps(other) for other in (*model.obstacles, *model.fixed_boxes)
    )
    gap = min(box.x, box.y, model.room.right - box.right, model.room.bottom - box.bottom)
    # Rank samples for construction. The full evaluator alone ranks complete layouts.
    merit = 2 * ergonomic + max(0, 1 - gap / .6)
    if checks:
        merit += sum(checks) / len(checks)
    return Candidate(pose, box, zone, opening_zone(item, pose), merit)


def conflicts(candidate, other):
    return placement_conflicts(candidate.box, candidate.opening, other.box, other.opening)


def axis_points(limit, spacing):
    if limit < -EPS:
        return []
    end = max(0.0, limit)
    return sorted({round(step * spacing, 6) for step in range(int((end + EPS) / spacing) + 1)}
                  | {round(end, 8)})


def get_pool(model, item, prepare):
    result = []
    area = model.room.right * model.room.bottom
    spacing = max(GRID_STEP, ceil(10 * sqrt(area / 1600)) / 10)
    obstacles = (*model.obstacles, *model.fixed_boxes, *(door[4] for door in model.doors))
    for turn in item["rotations"]:
        width, depth = item["width_m"], item["depth_m"]
        if turn % 180 == 90:
            width, depth = depth, width
        xs = axis_points(model.room.right - width, spacing)
        ys = axis_points(model.room.bottom - depth, spacing)
        if not xs or not ys:
            continue
        # Add poses flush with obstacles or door reservations, even between grid lines.
        contact_x = {round(other.x - width, 8) for other in obstacles} | {
            round(other.right, 8) for other in obstacles
        }
        contact_y = {round(other.y - depth, 8) for other in obstacles} | {
            round(other.bottom, 8) for other in obstacles
        }
        contact_x = sorted(x for x in contact_x if 0 <= x <= xs[-1] + EPS)
        contact_y = sorted(y for y in contact_y if 0 <= y <= ys[-1] + EPS)
        points = dict.fromkeys((x, y) for y in ys for x in xs)
        points.update(dict.fromkeys((x, y) for x in contact_x for y in ys))
        points.update(dict.fromkeys((x, y) for y in contact_y for x in xs))

        def candidates(coordinates):
            for x, y in coordinates:
                pose = {"furniture_id": item["id"], "x_m": x, "y_m": y, "rotation_deg": turn}
                candidate = prepare(pose)
                if candidate is not None:
                    yield candidate

        poses = list(candidates(points))
        if not poses:
            # A tightly fitted piece may need contacts on both axes. Try those
            # intersections when the lattice and single-axis offsets yield nothing.
            poses.extend(candidates((x, y) for x in contact_x for y in contact_y if (x, y) not in points))
        result.extend(poses)
    return result


def construct(pools, rng, guided, parents=None):
    current = []
    for index, pool in enumerate(pools):
        if parents is not None:
            first, second = parents
            choices = (first[index], second[index]) if rng.random() < .5 else (second[index], first[index])
            inherited = next((pose for pose in choices
                              if not any(conflicts(pose, other) for other in current)), None)
            if inherited is not None:
                current.append(inherited)
                continue

        def feasible(candidate):
            return not any(conflicts(candidate, other) for other in current)

        sample = rng.sample(pool, min(len(pool), CONSTRUCTION_TRIALS))
        fits = [c for c in sample if feasible(c)]
        if not fits:
            # In a packed room, try a broader sample before restarting.
            fallback = rng.sample(pool, min(len(pool), 100))
            first_fit = next((c for c in fallback if feasible(c)), None)
            if first_fit is None:
                return None
            fits = [first_fit]
        if not guided:
            current.append(fits[0])
            continue

        def ranking(candidate):
            conflicts = sum(candidate.zone.overlaps(other.box) or other.zone.overlaps(candidate.box)
                            for other in current)
            return candidate.preference - 1.25 * conflicts + rng.random() * 1.75

        current.append(max(fits, key=ranking))
    return tuple(current)


def refine(layout, items, prepare, rng):
    index = rng.randrange(len(layout))
    original = layout[index]
    x, y, turn = (original.pose[key] for key in ("x_m", "y_m", "rotation_deg"))
    # Try axis and diagonal moves on the 10 cm grid, plus rotations at either
    # the original corner or the original centre of the furniture.
    moves = [(dx, dy, turn) for dx, dy in (
        (.1, 0), (-.1, 0), (0, .1), (0, -.1), (.2, 0), (-.2, 0),
        (0, .2), (0, -.2), (.1, .1), (-.1, .1), (.1, -.1), (-.1, -.1)
    )]
    for angle in items[index]["rotations"]:
        if angle != turn:
            moves.append((0, 0, angle))
            if (angle - turn) % 180:
                delta = (original.box.right - original.box.x - original.box.bottom + original.box.y) / 2
                moves.append((delta, -delta, angle))
    rng.shuffle(moves)
    others = [c for i, c in enumerate(layout) if i != index]
    for dx, dy, angle in moves:
        replacement = prepare[index]({**original.pose, "x_m": round(x + dx, 8),
                                       "y_m": round(y + dy, 8), "rotation_deg": angle})
        if replacement is not None and not any(conflicts(replacement, other) for other in others):
            yield layout[:index] + (replacement,) + layout[index + 1:]


def key_for(layout):
    return tuple((c.pose["x_m"], c.pose["y_m"], c.pose["rotation_deg"]) for c in layout)


def search(model, items, preferences, fitness, register, rng, budget, algorithm):
    prepare = [partial(make_candidate, model, item, preferences) for item in items]
    pools = [get_pool(model, item, candidate) for item, candidate in zip(items, prepare)]
    for item, pool in zip(items, pools):
        if not pool:
            return 0, "no legal pose for " + item["name"]
    # Place the most constrained pieces first so small pieces cannot exhaust
    # the only valid space for a large or fixed-orientation piece.
    order = sorted(range(len(items)), key=lambda i: len(pools[i]))
    items = [items[i] for i in order]
    pools = [pools[i] for i in order]
    prepare = [prepare[i] for i in order]
    population = []
    seen = set()
    warmup = min(14, max(3, budget // 5))
    limit = max(50, budget * 8)

    def select():
        return max(rng.choices(population, k=3), key=lambda entry: entry[0])[1]

    for attempt in range(limit):
        if len(seen) >= budget:
            return attempt, "evaluation budget"
        mode = rng.random() if len(population) >= warmup or (population and attempt >= warmup * 3) else 0
        if mode < (.25 if algorithm == "multi_grid" else .13):
            layout = construct(pools, rng, guided=attempt % 5 != 0)
        elif algorithm == "genetic" and mode < .36:
            layout = construct(pools, rng, guided=True, parents=(select(), select()))
        else:
            parent = select()
            layout = next((trial for trial in refine(parent, items, prepare, rng)
                           if key_for(trial) not in seen), None)
            if layout is None:
                layout = construct(pools, rng, guided=False)
        if layout is None:
            continue
        key = key_for(layout)
        if key in seen:
            continue
        seen.add(key)
        poses = [c.pose for c in layout]
        score = register(poses, fitness(poses), {}, True)
        population.append((score, layout))
        population.sort(key=lambda entry: -entry[0])
        del population[16:]
    return limit, "construction attempt budget"
