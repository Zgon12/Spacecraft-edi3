"""Beginner checks from docs/PRE-BUILD.md section 15."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "api"))

from optimizer.grid import Grid
from optimizer.solver import solve


def _item(fid, name, kind, width, depth):
    return {
        "id": fid,
        "name": name,
        "type": kind,
        "width_m": width,
        "depth_m": depth,
        "height_m": 1.0,
        "rotations": [0, 90],
    }


class OptimizerTests(unittest.TestCase):
    def test_exact_fit_has_a_pose(self):
        room = {"length_m": 1.0, "width_m": 1.0, "doors": [], "windows": []}
        result = solve(room, [_item("a", "Box", "table", 1.0, 1.0)], {"keep_walkway": False})
        self.assertTrue(result["layouts"], result["errors"])
        self.assertEqual(len(result["layouts"][0]["placements"]), 1)

    def test_oversized_item_does_not_fit(self):
        room = {"length_m": 1.0, "width_m": 1.0, "doors": [], "windows": []}
        result = solve(room, [_item("a", "Big", "table", 1.2, 0.5)], {"keep_walkway": False})
        self.assertEqual(result["layouts"], [])
        self.assertTrue(any("No legal position" in e for e in result["errors"]))

    def test_two_items_do_not_overlap(self):
        room = {"length_m": 4.0, "width_m": 3.0, "doors": [], "windows": []}
        items = [
            _item("a", "A", "shelf", 1.0, 0.5),
            _item("b", "B", "shelf", 1.0, 0.5),
        ]
        result = solve(room, items, {"keep_walkway": False})
        self.assertTrue(result["layouts"])
        grid = Grid(4.0, 3.0, [], [])
        for layout in result["layouts"]:
            occupied = set()
            for p in layout["placements"]:
                cells = grid.get_occupied_cells(p["col"], p["row"], p["w_cells"], p["d_cells"])
                self.assertTrue(occupied.isdisjoint(cells))
                occupied |= cells

    def test_door_blocks_furniture(self):
        doors = [{"id": "d1", "wall": "south", "center": [1.0, 0.0], "width": 0.9}]
        grid = Grid(4.0, 3.0, doors, [])
        # Cell in the door swing must reject a piece.
        self.assertFalse(grid.can_place(8, 1, 4, 4, set()))

    def test_scale_formula(self):
        model_distance = 2.0
        real_meters = 4.0
        scale = real_meters / model_distance
        self.assertEqual(scale, 2.0)


if __name__ == "__main__":
    unittest.main()
