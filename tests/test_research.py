"""Geometry, scoring, heuristic search and reproducibility regression tests."""

import unittest

from benchmark import fixtures, run_case
from optimizer.research import optimize, select_alternatives
from optimizer.spatial import OBJECTIVES, SpatialModel, access_zone, weights_for


def item(fid="desk", width=1, depth=.5, kind="desk"):
    return {"id": fid, "name": fid, "type": kind, "width_m": width, "depth_m": depth,
            "height_m": .75, "rotations": [0, 90, 180, 270]}


def pose(fid="desk", x=2, y=1, angle=0):
    return {"furniture_id": fid, "x_m": x, "y_m": y, "rotation_deg": angle}


def room(length=4, width=3, door_width=.9, obstacles=()):
    return {"length_m": length, "width_m": width, "doors": [
        {"id": "door", "wall": "south", "width": door_width, "center": [.9, 0]}],
        "windows": [], "obstacles": list(obstacles)}


def analyze(model, placements):
    return model.evaluate(placements, weights_for("student"), {}, details=True)


class SpatialTests(unittest.TestCase):
    def test_physical_constraints(self):
        model = SpatialModel(room(), [item(), item("chair")])
        self.assertTrue(model.is_valid([pose(), pose("chair", 3, 1)]))
        self.assertFalse(model.is_valid([pose(), pose("chair", 2.95, 1)]))
        self.assertFalse(model.is_valid([pose(), pose("chair", 3.001, 1)]))
        self.assertFalse(model.is_valid([pose(), pose("chair", .9, .2)]))
        self.assertFalse(model.is_valid([pose(), pose("chair", 3, 1, 45)]))
        with self.assertRaises(ValueError):
            SpatialModel(room(), [item(width=0)])

    def test_fixed_obstacle_and_furniture(self):
        r = room(obstacles=[{"x_m": 3.1, "y_m": 2, "width_m": .7, "depth_m": .4}])
        anchor = pose("chair", 2, 2)
        model = SpatialModel(r, [item(), item("chair")], fixed=[anchor])
        self.assertFalse(model.is_valid([pose(x=2, y=1.8), anchor]))
        self.assertFalse(model.is_valid([pose(x=3, y=2), anchor]))
        self.assertFalse(model.is_valid([pose(), pose("chair", 2, 2.1)]))
        self.assertTrue(model.is_valid([pose(), anchor]))

    def test_fixed_obstacle_blocks_required_opening(self):
        r = room(obstacles=[{"x_m": .85, "y_m": .1, "width_m": .2, "depth_m": .2}])
        with self.assertRaisesRegex(ValueError, "obstructs a required door"):
            SpatialModel(r, [item()])

    def test_clearance_limits_routes_and_heatmap(self):
        obstacle = {"x_m": 0, "y_m": 1.2, "width_m": 3.55, "depth_m": .3}
        r = room(obstacles=[obstacle])
        positions = [pose(x=1.5, y=1.8)]
        model = SpatialModel(r, [item()], clearance=.6)
        blocked = analyze(model, positions)
        narrow = analyze(SpatialModel(r, [item()], clearance=.25), positions)
        self.assertEqual(blocked["objectives"]["accessibility"], 0)
        self.assertEqual(blocked["objectives"]["movement"], 0)
        self.assertEqual(blocked["average_distance_m"], 7)
        self.assertTrue(blocked["destinations"][0]["clearance_limited"])
        self.assertTrue(narrow["destinations"][0]["reachable"])
        self.assertGreater(narrow["usable_area_m2"], blocked["usable_area_m2"])
        grid = blocked["heatmap"]
        states = [state for state, count in grid["runs"] for _ in range(count)]
        self.assertEqual(len(states), grid["cols"] * grid["rows"])
        self.assertEqual(set(states), {0, 1, 2, 3})
        self.assertEqual(states[0 * grid["cols"] + 8], 1)
        self.assertEqual(states[13 * grid["cols"] + 8], 3)
        self.assertEqual(states[20 * grid["cols"] + 8], 0)
        self.assertAlmostEqual(states.count(1) * .01, blocked["usable_area_m2"])
        route = narrow["destinations"][0]["path"]
        self.assertEqual(route[0][1], 0)
        self.assertGreater(route[-1][1], 2.3)

    def test_exit_blocked_by_insufficient_clearance(self):
        model = SpatialModel(room(door_width=.45), [item()], clearance=.6)
        info = analyze(model, [pose()])
        self.assertEqual(info["blocked_exits"], ["door"])
        self.assertEqual(info["usable_area_m2"], 0)

    def test_all_entrance_walls(self):
        for wall, point, axis in (("north", (1, 3), 1), ("east", (4, 1.5), 0),
                                  ("west", (0, 1.5), 0), ("south", (1, 0), 1)):
            with self.subTest(wall=wall):
                r = room()
                r["doors"] = [{"id": "d", "wall": wall, "width": 1, "center": point}]
                metrics = analyze(SpatialModel(r, [item()]), [pose()])
                self.assertEqual(metrics["blocked_exits"], [])
                self.assertEqual(metrics["destinations"][0]["path"][0][axis], point[axis])

    def test_zones_rotate_and_detect_conflicts(self):
        cabinet = item("cabinet", kind="wardrobe")
        for angle, expected in (
            (0, (2, 1.5, 3, 2.25)), (90, (1.25, 1, 2, 2)),
            (180, (2, .25, 3, 1)), (270, (2.5, 1, 3.25, 2)),
        ):
            self.assertEqual(tuple(access_zone(cabinet, pose("cabinet", angle=angle), .75).values()), expected)
        positions = [pose("cabinet"), pose("stool", 2.1, 2.5)]
        pieces = [cabinet, item("stool", .4, .4)]
        model = SpatialModel(room(), pieces, zone_depths={"wardrobe": 1.2})
        self.assertTrue(model.is_valid(positions))
        self.assertEqual(analyze(model, positions)["destinations"][0]["conflicts"], ["stool"])
        self.assertTrue(analyze(SpatialModel(room(), pieces, zone_depths={"wardrobe": .1}),
                                positions)["destinations"][0]["usable"])

    def test_custom_weight_normalization(self):
        weights = weights_for("custom", dict(zip(OBJECTIVES, [2, 3, 4, 0, 1])))
        self.assertAlmostEqual(sum(weights.values()), 1)
        self.assertAlmostEqual(weights["open_space"], .4)
        for bad in (dict.fromkeys(OBJECTIVES, 0), dict.fromkeys(OBJECTIVES, -1), {}):
            with self.assertRaises(ValueError):
                weights_for("custom", bad)


class SearchTests(unittest.TestCase):
    def test_deterministic_valid_layouts_with_fixed_seed(self):
        _, r, items = next(fixtures())
        model = SpatialModel(r, items)
        for algorithm in ("baseline", "multi_grid", "genetic"):
            with self.subTest(algorithm=algorithm):
                options = {"algorithm": algorithm, "seed": 19, "budget": 45}
                first = optimize(r, items, {"keep_walkway": False}, **options)
                replay = optimize(r, items, {"keep_walkway": False}, **options)
                self.assertEqual(first["layouts"], replay["layouts"])
                self.assertEqual(first["convergence"], replay["convergence"])
                self.assertEqual(len(first["layouts"]), 3)
                self.assertLessEqual(first["evaluations"], 45)
                self.assertTrue(all(model.is_valid(l["placements"]) for l in first["layouts"]))

    def test_profiles_change_ranked_layout(self):
        _, r, items = next(fixtures())
        accessible = optimize(r, items, {}, algorithm="genetic", profile="accessibility", budget=80)
        spacious = optimize(r, items, {}, algorithm="genetic", profile="maximum_space", budget=80)
        a, b = accessible["layouts"][0], spacious["layouts"][0]
        self.assertNotEqual(a["placements"], b["placements"])
        self.assertGreaterEqual(b["analysis"]["usable_area_m2"], a["analysis"]["usable_area_m2"])

    def test_infeasible_layouts_return_no_result(self):
        for algorithm in ("baseline", "multi_grid", "genetic"):
            with self.subTest(algorithm=algorithm):
                result = optimize(room(2, 2), [item(width=3, depth=3)], {}, algorithm=algorithm, budget=10)
                self.assertEqual(result["layouts"], [])
                self.assertEqual(result["evaluations"], 0)

    def test_exact_fit_between_fixed_obstacles_off_the_lattice(self):
        obstacles = [
            {"x_m": 0, "y_m": 0, "width_m": .55, "depth_m": 2.1},
            {"x_m": 1.13, "y_m": 0, "width_m": .97, "depth_m": 2.1},
            {"x_m": .55, "y_m": 0, "width_m": .58, "depth_m": .43},
            {"x_m": .55, "y_m": 1.23, "width_m": .58, "depth_m": .87},
        ]
        r = {"length_m": 2.1, "width_m": 2.1, "obstacles": obstacles}
        piece = {**item(width=.58, depth=.8), "rotations": [0]}
        for algorithm in ("multi_grid", "genetic"):
            with self.subTest(algorithm=algorithm):
                result = optimize(r, [piece], {}, algorithm=algorithm, budget=12)
                self.assertEqual(result["evaluations"], 1)
                self.assertEqual(len(result["layouts"]), 1)
                placement = result["layouts"][0]["placements"][0]
                self.assertAlmostEqual(placement["x_m"], .55)
                self.assertAlmostEqual(placement["y_m"], .43)
                self.assertTrue(SpatialModel(r, [piece]).is_valid([placement]))

    def test_layout_alternatives_prefer_meaningful_changes(self):
        ranked = [
            ((("desk", x, 0, 0),), (score, [], {}))
            for x, score in [(0, 85), (.1, 84.8), (.2, 84.7), (.5, 84.2), (1.0, 82)]
        ]
        self.assertEqual([layout[0][0][1] for layout in select_alternatives(ranked)], [0, .5, 1.0])

    def test_benchmark_run_reproducibility_except_timing(self):
        name, r, items = next(fixtures())
        first = run_case(name, r, items, "genetic", 7, 20)
        replay = run_case(name, r, items, "genetic", 7, 20)
        del first["runtime_ms"], replay["runtime_ms"]
        self.assertEqual(first, replay)



class OpeningClearanceTests(unittest.TestCase):
    def test_drawer_and_wardrobe_cannot_be_blocked_by_other_furniture(self):
        for kind in ("drawer", "wardrobe"):
            cabinet = {**item(), "id": "cabinet", "type": kind}
            chair = {**item(), "id": "chair", "type": "chair", "width_m": .4, "depth_m": .4}
            positions = [{"furniture_id": "cabinet", "x_m": 2, "y_m": 1, "rotation_deg": 0},
                         {"furniture_id": "chair", "x_m": 2, "y_m": 1.8, "rotation_deg": 0}]
            model = SpatialModel(room(), [cabinet, chair])
            self.assertFalse(model.is_valid(positions))
            self.assertFalse(model.is_valid(list(reversed(positions))))
            positions[1]["x_m"] = .1
            self.assertTrue(model.is_valid(positions))

    def test_full_width_of_room_door_remains_clear(self):
        wide = room(door_width=1.2)
        self.assertFalse(SpatialModel(wide, [item()]).is_valid([pose(x=1.3, y=1.0)]))
