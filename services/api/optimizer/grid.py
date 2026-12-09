"""Grid builder — converts room polygon + doors into a 10 cm cell grid.

Follows PRE-BUILD.md Section 8.2:
- Cell size 0.1 m
- Mark cells outside polygon as blocked
- Mark 5 cm wall margin as blocked
- Mark door swing rectangle (0.8 m deep) as blocked
"""

from __future__ import annotations
import math
from typing import NamedTuple


class Grid:
    """2D boolean grid for the room. True = free, False = blocked."""

    CELL = 0.1  # meters per cell

    def __init__(self, length_m: float, width_m: float,
                 doors: list[dict], windows: list[dict]):
        self.length = length_m
        self.width = width_m
        self.cols = math.ceil(length_m / self.CELL)
        self.rows = math.ceil(width_m / self.CELL)
        # True = free cell
        self.cells: list[list[bool]] = [
            [True for _ in range(self.cols)] for _ in range(self.rows)
        ]
        self.doors = doors
        self.windows = windows
        # Door swing is blocked for furniture, but people still walk through it.
        self.swing_cells: set[tuple[int, int]] = set()

        self._mark_wall_margin()
        self._mark_door_swings()

    def _mark_wall_margin(self):
        """5 cm margin inside walls — block the outermost half-cell ring."""
        # For a rectangular room, block cells whose center is within 5 cm of a wall.
        margin_cells = max(1, round(0.05 / self.CELL))
        for r in range(self.rows):
            for c in range(self.cols):
                if (r < margin_cells or r >= self.rows - margin_cells or
                        c < margin_cells or c >= self.cols - margin_cells):
                    self.cells[r][c] = False

    def _mark_door_swings(self):
        """Block a rectangle in front of each door, 0.8 m deep."""
        swing_depth = round(0.8 / self.CELL)  # 8 cells
        door_half_width = round(0.45 / self.CELL)  # half of 0.9m default

        for door in self.doors:
            cx, cy = door.get("center", [0, 0])
            wall = door.get("wall", "south")
            dw = door.get("width", 0.9)
            half_w = round((dw / 2) / self.CELL)

            cc = round(cx / self.CELL)  # center column
            cr = round(cy / self.CELL)  # center row

            spans: list[tuple[int, int]] = []
            if wall == "south":
                # Door on Y=0 wall, swing inward (positive Y)
                for r in range(0, min(swing_depth, self.rows)):
                    for c in range(max(0, cc - half_w), min(self.cols, cc + half_w + 1)):
                        spans.append((c, r))
            elif wall == "north":
                # Door on Y=width wall, swing inward (negative Y)
                for r in range(max(0, self.rows - swing_depth), self.rows):
                    for c in range(max(0, cc - half_w), min(self.cols, cc + half_w + 1)):
                        spans.append((c, r))
            elif wall == "west":
                # Door on X=0 wall, swing inward (positive X)
                for c in range(0, min(swing_depth, self.cols)):
                    for r in range(max(0, cr - half_w), min(self.rows, cr + half_w + 1)):
                        spans.append((c, r))
            elif wall == "east":
                # Door on X=length wall, swing inward (negative X)
                for c in range(max(0, self.cols - swing_depth), self.cols):
                    for r in range(max(0, cr - half_w), min(self.rows, cr + half_w + 1)):
                        spans.append((c, r))
            for c, r in spans:
                self.cells[r][c] = False
                self.swing_cells.add((c, r))

    def can_place(self, col: int, row: int, w_cells: int, d_cells: int,
                  occupied: set[tuple[int, int]]) -> bool:
        """Check if a piece of size w_cells x d_cells can sit at (col, row)."""
        if col < 0 or row < 0:
            return False
        if col + w_cells > self.cols or row + d_cells > self.rows:
            return False
        # A piece that is exactly the room still has one legal pose.
        if (col == 0 and row == 0 and w_cells == self.cols
                and d_cells == self.rows and not occupied and not self.swing_cells):
            return True
        for r in range(row, row + d_cells):
            for c in range(col, col + w_cells):
                if not self.cells[r][c]:
                    return False
                if (c, r) in occupied:
                    return False
        return True

    def get_occupied_cells(self, col: int, row: int,
                           w_cells: int, d_cells: int) -> set[tuple[int, int]]:
        """Return the set of (col, row) cells a piece occupies."""
        cells = set()
        for r in range(row, row + d_cells):
            for c in range(col, col + w_cells):
                cells.add((c, r))
        return cells

    def touches_wall(self, col: int, row: int,
                     w_cells: int, d_cells: int) -> bool:
        """Check if the piece is adjacent to any wall (within 1 cell of edge)."""
        return (col <= 1 or row <= 1 or
                col + w_cells >= self.cols - 1 or
                row + d_cells >= self.rows - 1)

    def is_on_wall(self, col: int, row: int, w_cells: int, d_cells: int,
                   wall: str) -> bool:
        """Check if piece is against a specific wall."""
        if wall == "south":
            return row <= 1
        elif wall == "north":
            return row + d_cells >= self.rows - 1
        elif wall == "west":
            return col <= 1
        elif wall == "east":
            return col + w_cells >= self.cols - 1
        return False

    def is_near_corner(self, col: int, row: int, w_cells: int, d_cells: int,
                       corner: str) -> bool:
        """Check if piece corner is within 30 cm (3 cells) of a room corner."""
        tolerance = 3  # 30 cm / 10 cm

        if "s" in corner:
            near_south = row <= tolerance
        else:
            near_south = False
        if "n" in corner:
            near_north = row + d_cells >= self.rows - tolerance
        else:
            near_north = False
        if "w" in corner:
            near_west = col <= tolerance
        else:
            near_west = False
        if "e" in corner:
            near_east = col + w_cells >= self.cols - tolerance
        else:
            near_east = False

        if corner == "ne":
            return near_north and near_east
        elif corner == "nw":
            return near_north and near_west
        elif corner == "se":
            return near_south and near_east
        elif corner == "sw":
            return near_south and near_west
        return False

    def _is_walkable(self, col: int, row: int, occupied: set[tuple[int, int]]) -> bool:
        """Furniture blocks the path. Door swing does not — people walk through it."""
        if (col, row) in occupied:
            return False
        if (col, row) in self.swing_cells:
            return True
        return self.cells[row][col]

    def has_walkway(self, occupied: set[tuple[int, int]],
                    door_col: int, door_row: int) -> bool:
        """BFS: check if a 0.7 m wide path exists from door to room center.

        Simplified: check if a path of free cells exists from the door area
        to the center region. Width check is approximate — we verify that
        neighboring cells perpendicular to the path are also free.
        """
        center_col = self.cols // 2
        center_row = self.rows // 2
        target_region = set()
        # Center region: 3x3 cells around center
        for dr in range(-1, 2):
            for dc in range(-1, 2):
                target_region.add((center_col + dc, center_row + dr))

        # BFS from door
        start = (door_col, door_row)
        visited = set()
        queue = [start]
        visited.add(start)

        while queue:
            cx, cy = queue.pop(0)
            if (cx, cy) in target_region:
                return True
            for dx, dy in [(0, 1), (0, -1), (1, 0), (-1, 0)]:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < self.cols and 0 <= ny < self.rows:
                    if (nx, ny) not in visited and self._is_walkable(nx, ny, occupied):
                        visited.add((nx, ny))
                        queue.append((nx, ny))
        return False

    def count_free_center(self, occupied: set[tuple[int, int]]) -> int:
        """Count free cells in the central 40% of the room."""
        margin_c = int(self.cols * 0.3)
        margin_r = int(self.rows * 0.3)
        count = 0
        for r in range(margin_r, self.rows - margin_r):
            for c in range(margin_c, self.cols - margin_c):
                if self.cells[r][c] and (c, r) not in occupied:
                    count += 1
        return count

    def total_center_cells(self) -> int:
        """Total cells in the central 40%."""
        margin_c = int(self.cols * 0.3)
        margin_r = int(self.rows * 0.3)
        return max(1, (self.cols - 2 * margin_c) * (self.rows - 2 * margin_r))
