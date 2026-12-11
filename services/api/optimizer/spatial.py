"""Physical constraints and independent layout evaluation in metres."""

from collections import deque
from dataclasses import dataclass
from functools import lru_cache
from heapq import heappop, heappush
from math import ceil, floor, isfinite

CELL = 0.1
EPS = 1e-8
OBJECTIVES = ("accessibility", "movement", "open_space", "ergonomics", "preferences")
PROFILES = {
    "student": (20, 20, 15, 20, 25),
    "accessibility": (45, 25, 10, 15, 5),
    "work_from_home": (15, 20, 10, 30, 25),
    "maximum_space": (15, 15, 50, 10, 10),
}
# Local +Y is the front. The long side of a wide bed is its local +Y edge.
ZONE_DEPTHS = {"wardrobe": .75, "desk": .85, "chair": .65, "bed": .65,
               "drawer": .75, "dresser": .75, "sofa": .65, "table": .65, "shelf": .55}


def weights_for(profile, custom=None):
    if profile == "custom":
        if custom is None or set(custom) != set(OBJECTIVES):
            raise ValueError("Custom weights must specify all five objectives")
        values = [custom[name] for name in OBJECTIVES]
    else:
        values = PROFILES[profile]
    if any(not isfinite(value) or value < 0 for value in values) or not max(values):
        raise ValueError("Weights must be finite, non-negative and include a positive value")
    scaled = [value / max(values) for value in values]
    return dict(zip(OBJECTIVES, (value / sum(scaled) for value in scaled)))


@dataclass(frozen=True)
class Box:
    x: float
    y: float
    right: float
    bottom: float

    @classmethod
    def sized(cls, x, y, w, d):
        return cls(x, y, x + w, y + d)

    def overlaps(self, other):
        return (min(self.right, other.right) - max(self.x, other.x) > EPS
                and min(self.bottom, other.bottom) - max(self.y, other.y) > EPS)

    def distance2(self, other):
        dx = max(self.x - other.right, other.x - self.right, 0)
        dy = max(self.y - other.bottom, other.y - self.bottom, 0)
        return dx * dx + dy * dy

    def inside(self, room):
        return (0 <= self.x < self.right <= room.right + EPS
                and 0 <= self.y < self.bottom <= room.bottom + EPS)

    def values(self):
        return [self.x, self.y, self.right, self.bottom]


def rotations(item):
    return tuple(dict.fromkeys(r for r in item.get("rotations", [0, 90])
                               if r in (0, 90, 180, 270)))


def footprint(item, pose):
    rot = pose["rotation_deg"]
    w, d = item["width_m"], item["depth_m"]
    if rot % 180 == 90:
        w, d = d, w
    return Box.sized(pose["x_m"], pose["y_m"], w, d)


def access_zone(item, pose, depth):
    w, d = item["width_m"], item["depth_m"]
    # The bed uses a side rather than its foot, based on which axis is longer.
    local = (Box(w, 0, w + depth, d) if item.get("type") == "bed" and d > w
             else Box(0, d, w, d + depth))
    rot = pose["rotation_deg"]
    x, y = pose["x_m"], pose["y_m"]
    a, b, c, e = local.values()
    offsets = {0: (a, b, c, e), 90: (d - e, a, d - b, c),
               180: (w - c, d - e, w - a, d - b), 270: (b, w - c, e, w - a)}
    a, b, c, e = offsets[rot]
    return Box(x + a, y + b, x + c, y + e)


def opening_zone(item, pose):
    kind = item.get("type")
    if kind == "wardrobe":
        depth = max(.35, item["width_m"] / 2)
    elif kind in ("drawer", "dresser"):
        depth = max(.30, item["depth_m"])
    else:
        return None
    # Leave room for a person beyond the fully open leaf or drawer.
    return access_zone(item, pose, depth + .45)


def room_door_zone(room, wall, start, end):
    depth = end - start
    if wall == "south":
        return Box(start, 0, end, min(depth, room.bottom))
    if wall == "north":
        return Box(start, max(0, room.bottom - depth), end, room.bottom)
    if wall == "west":
        return Box(0, start, min(depth, room.right), end)
    return Box(max(0, room.right - depth), start, room.right, end)


def placement_conflicts(box, opening, other_box, other_opening):
    return (box.overlaps(other_box) or (opening is not None and opening.overlaps(other_box))
            or (other_opening is not None and other_opening.overlaps(box)))


class SpatialModel:
    def __init__(self, room, items, clearance=.60, zone_depths=None, fixed=()):
        length, width = room["length_m"], room["width_m"]
        if not all(isfinite(v) and v > 0 for v in (length, width, clearance)):
            raise ValueError("Room dimensions and clearance must be finite and positive")
        self.cols, self.rows = ceil(length / CELL - EPS), ceil(width / CELL - EPS)
        if self.cols * self.rows > 22500:
            raise ValueError("Room exceeds the optimizer grid limit of 22,500 cells")
        self.room = Box(0, 0, length, width)
        self.room_data = room
        self.items = {item["id"]: item for item in items}
        if len(self.items) != len(items):
            raise ValueError("Furniture IDs must be unique")
        for item in items:
            if (not rotations(item) or not all(isfinite(item[key]) and item[key] > 0
                   for key in ("width_m", "depth_m", "height_m") if key in item)):
                raise ValueError(f"Invalid dimensions or orientations for {item['name']}")
        self.clearance = clearance
        self.radius = clearance / 2
        self.zone_depths = ZONE_DEPTHS | (zone_depths or {})
        self.fixed = list(fixed)
        self.fixed_ids = {p["furniture_id"] for p in self.fixed}
        self.obstacles = [Box.sized(o["x_m"], o["y_m"], o["width_m"], o["depth_m"])
                          for o in room.get("obstacles", [])]
        if any(not box.inside(self.room) for box in self.obstacles):
            raise ValueError("Fixed obstacles must have positive dimensions and lie inside the room")
        self.doors = []
        self.walls = []
        for wall, span in (("south", length), ("north", length), ("west", width), ("east", width)):
            openings = []
            for door in room.get("doors", []):
                if door["wall"] != wall:
                    continue
                t = door["center"][0 if wall in ("south", "north") else 1]
                half = door["width"] / 2
                start, end = max(0, t - half), min(span, t + half)
                if not isfinite(half) or not isfinite(t) or end - start <= EPS:
                    raise ValueError("Door opening must intersect its specified wall")
                openings.append((start, end))
                self.doors.append((door["id"], wall, start, end, room_door_zone(self.room, wall, start, end)))
            cursor = 0
            for start, end in sorted(openings):
                if cursor < start:
                    self.walls.append(self.wall_box(wall, cursor, start))
                cursor = max(cursor, end)
            if cursor < span:
                self.walls.append(self.wall_box(wall, cursor, span))
        if len(self.doors) != len(room.get("doors", [])):
            raise ValueError("Door wall must be south, north, west or east")
        if any(box.overlaps(door[4]) for box in self.obstacles for door in self.doors):
            raise ValueError("A fixed obstacle obstructs a required door opening or swing")

        self.cells = [
            Box(c * CELL, r * CELL, min((c + 1) * CELL, length), min((r + 1) * CELL, width))
            for r in range(self.rows) for c in range(self.cols)
        ]
        self.areas = [(b.right - b.x) * (b.bottom - b.y) for b in self.cells]
        self.points = [((b.x + b.right) / 2, (b.y + b.bottom) / 2) for b in self.cells]
        self.neighbors = []
        self.rasterize = lru_cache(maxsize=128)(self._rasterize)
        for k in range(len(self.cells)):
            row, col = divmod(k, self.cols)
            x, y = self.points[k]
            self.neighbors.append([
                (j, abs(self.points[j][0] - x) + abs(self.points[j][1] - y))
                for j, valid in (
                    (k - 1, col > 0), (k + 1, col + 1 < self.cols),
                    (k - self.cols, row > 0), (k + self.cols, row + 1 < self.rows)
                ) if valid
            ])
        self.base = bytearray(len(self.cells))
        for wall in self.walls:
            self.mark(self.base, wall, solid=False)
        for obstacle in self.obstacles:
            self.mark(self.base, obstacle)
        self.entrances = []
        self.opening_cells = set()
        for door_id, wall, start, end, swing in self.doors:
            strip = self.wall_box(wall, start, end, CELL)
            seeds = []
            for j in self.indices(strip):
                x, y = self.points[j]
                t = x if wall in ("south", "north") else y
                # The entry cell's entire cross-section must clear both jambs.
                b = self.cells[j]
                lo, hi = (b.x, b.right) if wall in ("south", "north") else (b.y, b.bottom)
                touches = {"south": b.y, "north": width - b.bottom,
                           "west": b.x, "east": length - b.right}[wall]
                if touches < EPS and start < t < end:
                    self.opening_cells.add(j)
                    if lo >= start + self.radius - EPS and hi <= end - self.radius + EPS:
                        depth = {"south": y, "north": width - y, "west": x, "east": length - x}[wall]
                        seeds.append((j, depth, self.wall_box(wall, t, t).values()[:2]))
            self.entrances.append((door_id, seeds))

        self.fixed_boxes = []
        self.fixed_openings = []
        for pose in self.fixed:
            item = self.items[pose["furniture_id"]]
            box = footprint(item, pose)
            if not self.can_place(item, pose, self.fixed_boxes, box):
                raise ValueError(f"Fixed furniture has an invalid placement: {item['name']}")
            self.fixed_boxes.append(box)
            self.fixed_openings.append(opening_zone(item, pose))

    def wall_box(self, wall, start, end, depth=0):
        if wall == "south":
            return Box(start, 0, end, min(depth, self.room.bottom))
        if wall == "north":
            return Box(start, max(0, self.room.bottom - depth), end, self.room.bottom)
        if wall == "west":
            return Box(0, start, min(depth, self.room.right), end)
        return Box(max(0, self.room.right - depth), start, self.room.right, end)

    def indices(self, box, pad=0):
        c0, c1 = max(0, floor((box.x - pad) / CELL)), min(self.cols, ceil((box.right + pad) / CELL))
        r0, r1 = max(0, floor((box.y - pad) / CELL)), min(self.rows, ceil((box.bottom + pad) / CELL))
        for row in range(r0, r1):
            yield from range(row * self.cols + c0, row * self.cols + c1)

    def mark(self, mask, box, solid=True):
        limit = self.radius ** 2 - EPS
        for j in self.indices(box, self.radius):
            cell = self.cells[j]
            if solid and cell.overlaps(box):
                mask[j] = 3
            elif not mask[j] and cell.distance2(box) < limit:
                mask[j] = 2

    def _rasterize(self, box):
        solid, clearance = [], []
        limit = self.radius ** 2 - EPS
        for j in self.indices(box, self.radius):
            cell = self.cells[j]
            if cell.overlaps(box):
                solid.append(j)
            elif cell.distance2(box) < limit:
                clearance.append(j)
        return solid, clearance

    def mark_furniture(self, mask, box):
        # Refined layouts commonly reuse most poses. Avoid caching large walls
        # or large furniture footprints to keep per-search memory bounded.
        area = (box.right - box.x + self.clearance) * (box.bottom - box.y + self.clearance)
        if area > 6:
            self.mark(mask, box)
            return
        solid, clearance = self.rasterize(box)
        for j in solid:
            mask[j] = 3
        for j in clearance:
            if not mask[j]:
                mask[j] = 2

    def can_place(self, item, pose, occupied, box=None):
        if pose["rotation_deg"] not in rotations(item):
            return False
        box = box or footprint(item, pose)
        opening = opening_zone(item, pose)
        obstacles = (*occupied, *self.obstacles, *(door[4] for door in self.doors))
        if not box.inside(self.room) or any(box.overlaps(o) for o in obstacles):
            return False
        if any(zone is not None and zone.overlaps(box) for zone in self.fixed_openings):
            return False
        return opening is None or (opening.inside(self.room) and
                                   all(not opening.overlaps(o) for o in obstacles))

    def is_valid(self, placements):
        ids = [pose["furniture_id"] for pose in placements]
        if set(ids) != self.items.keys() or len(ids) != len(self.items):
            return False
        by_id = {pose["furniture_id"]: pose for pose in placements}
        if any(by_id[p["furniture_id"]] != p for p in self.fixed):
            return False
        checked = []
        for pose in placements:
            if pose["furniture_id"] in self.fixed_ids:
                continue
            item = self.items[pose["furniture_id"]]
            box = footprint(item, pose)
            opening = opening_zone(item, pose)
            if (not self.can_place(item, pose, self.fixed_boxes, box) or
                    any(placement_conflicts(box, opening, *other) for other in checked)):
                return False
            checked.append((box, opening))
        return True

    def evaluate(self, placements, weights, preferences, profile="student", details=False):
        geom = [(self.items[p["furniture_id"]], p, footprint(self.items[p["furniture_id"]], p))
                for p in placements]
        mask = self.base[:]
        for _, _, box in geom:
            self.mark_furniture(mask, box)

        # Multi-source shortest paths on an orthogonal grid. Partial edge cells
        # and entrance offsets have unequal lengths, so use Dijkstra.
        n = len(mask)
        distances = [float("inf")] * n
        prev = [-1] * n
        thresholds = {}
        queue = []
        blocked = []
        for door_id, seeds in self.entrances:
            walkable = False
            for j, depth, point in seeds:
                if mask[j] == 0:
                    walkable = True
                    if depth < distances[j]:
                        distances[j] = depth
                        thresholds[j] = point
                        heappush(queue, (depth, j))
            if not walkable:
                blocked.append(door_id)
        reachable_area = 0.0
        while queue:
            dist, j = heappop(queue)
            if dist != distances[j]:
                continue
            reachable_area += self.areas[j]
            mask[j] = 1
            for k, step in self.neighbors[j]:
                if mask[k]:
                    continue
                candidate = dist + step
                if candidate + EPS < distances[k]:
                    distances[k], prev[k] = candidate, j
                    heappush(queue, (candidate, k))

        # A second flood through every non-solid cell distinguishes lost
        # connections caused by the clearance threshold from a solid barrier.
        point_reachable = set()
        if details:
            point_reachable = {j for j in self.opening_cells if mask[j] != 3}
            pending = deque(sorted(point_reachable))
            while pending:
                for j, _ in self.neighbors[pending.popleft()]:
                    if mask[j] != 3 and j not in point_reachable:
                        point_reachable.add(j)
                        pending.append(j)

        destinations, checks = [], []
        penalty = self.room.right + self.room.bottom
        movement_quality, move_weights = [], []
        for item, pose, box in geom:
            kind = item.get("type", "")
            zone = access_zone(item, pose, self.zone_depths.get(kind, .65))
            conflicts = [other["name"] for other, _, obstacle in geom
                         if other["id"] != item["id"] and zone.overlaps(obstacle)]
            conflicts.extend("Fixed obstacle" for obstacle in self.obstacles if zone.overlaps(obstacle))
            if not zone.inside(self.room):
                conflicts.append("Room boundary")
            zone_cells = [j for j in self.indices(zone)
                          if (mask[j] == 1 or (details and j in point_reachable))
                          and zone.x - EPS <= self.points[j][0] <= zone.right + EPS
                          and zone.y - EPS <= self.points[j][1] <= zone.bottom + EPS]
            target = min((j for j in zone_cells if mask[j] == 1),
                         key=distances.__getitem__, default=None)
            dist = None if target is None else distances[target]
            importance = 2 if kind in {"student": ("bed", "desk"),
                                       "work_from_home": ("desk", "chair")}.get(profile, ()) else 1
            movement_quality.append(0 if dist is None else max(0, 1 - dist / penalty))
            move_weights.append(importance)
            path = []
            if details and target is not None:
                while prev[target] != -1:
                    path.append(self.points[target])
                    target = prev[target]
                path.extend((self.points[target], thresholds[target]))
                path.reverse()
            destinations.append({"furniture_id": item["id"], "reachable": dist is not None,
                                 "distance_m": None if dist is None else round(dist, 3),
                                 "clearance_limited": dist is None and bool(zone_cells),
                                 "usable": not conflicts, "conflicts": conflicts,
                                 "zone": zone.values(), "path": path})
            checks.extend(self.preference_checks(kind, box, preferences))
        if preferences.get("keep_walkway") and self.entrances:
            checks.append(1 - len(blocked) / len(self.entrances))
        count = len(destinations) or 1
        scores = dict(zip(OBJECTIVES, (
            100 * sum(d["reachable"] for d in destinations) / count,
            100 * sum(v * w for v, w in zip(movement_quality, move_weights)) / (sum(move_weights) or 1),
            100 * reachable_area / (self.room.right * self.room.bottom),
            100 * sum(d["usable"] for d in destinations) / count,
            100 * sum(checks) / len(checks) if checks else 100,
        )))
        score = min(100, sum(scores[key] * weights[key] for key in OBJECTIVES))
        if not details:
            return score
        # Run-length encoding in row-major order. 0 disconnected, 1 reachable,
        # 2 insufficient clearance, 3 solid.
        runs = []
        for state in mask:
            if runs and runs[-1][0] == state:
                runs[-1][1] += 1
            else:
                runs.append([state, 1])
        mean_dist = sum(d["distance_m"] if d["reachable"] else penalty for d in destinations) / count
        return {
            "score": score, "objectives": scores, "weights": weights, "profile": profile,
            "clearance_m": self.clearance, "usable_area_m2": reachable_area,
            "average_distance_m": mean_dist if self.doors and destinations else None,
            "unreachable_penalty_m": penalty, "blocked_exits": blocked,
            "entrance_count": len(self.doors), "destinations": destinations,
            "heatmap": {"cols": self.cols, "rows": self.rows, "cell_m": CELL, "runs": runs},
            "obstacles": [b.values() for b in self.obstacles],
            "door_zones": [door[4].values() for door in self.doors],
        }

    def preference_checks(self, kind, box, prefs):
        gaps = {"w": box.x, "e": self.room.right - box.right,
                "s": box.y, "n": self.room.bottom - box.bottom}
        corner = prefs.get("wardrobe_corner")
        if kind == "wardrobe" and corner:
            yield float(min(gaps.values()) <= .3 + EPS if corner == "any_wall"
                        else all(gaps[g] <= .3 + EPS for g in corner))
        if kind == "desk" and prefs.get("desk_near_window") and self.room_data.get("windows"):
            yield float(any(
                box.distance2(self.wall_box(win["wall"],
                    win["center"][0 if win["wall"] in ("south", "north") else 1] - win["width"] / 2,
                    win["center"][0 if win["wall"] in ("south", "north") else 1] + win["width"] / 2)) <= .5 ** 2
                for win in self.room_data["windows"]))
        if kind == "bed" and prefs.get("bed_not_door") and self.doors:
            yield float(all(not box.overlaps(self.wall_box(wall, start, end, 1.3))
                            for _, wall, start, end, _ in self.doors))
