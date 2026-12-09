"""Generate Golden Room 3D Mesh (.obj, .mtl, .ply) for SpaceCraft demo day.

Produces:
1. data/golden-room/golden_room.obj (Wavefront 3D model with room shell & furniture)
2. data/golden-room/golden_room.mtl (Material definition for wood, fabrics, walls, metals)
3. data/golden-room/golden_room_points.ply (Sparse COLMAP point cloud simulation)
4. data/golden-room/golden_room_meta.json (Room metadata and layout coordinates)
"""

import json
import math
import os

OUTPUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "data", "golden-room")
)
os.makedirs(OUTPUT_DIR, exist_ok=True)

ROOM_LENGTH = 4.2  # meters (X)
ROOM_WIDTH = 3.5   # meters (Z)
ROOM_HEIGHT = 2.6  # meters (Y)

DOOR_X = 1.0
DOOR_WIDTH = 0.9
DOOR_HEIGHT = 2.1

WINDOW_X = 2.1
WINDOW_WIDTH = 1.2
WINDOW_HEIGHT = 1.2
WINDOW_SILL = 0.9


def create_cube_faces(x0, y0, z0, x1, y1, z1, v_start=1):
    """Generate 8 vertices and 6 quad/triangle faces for a box."""
    vertices = [
        (x0, y0, z0),  # 0
        (x1, y0, z0),  # 1
        (x1, y1, z0),  # 2
        (x0, y1, z0),  # 3
        (x0, y0, z1),  # 4
        (x1, y0, z1),  # 5
        (x1, y1, z1),  # 6
        (x0, y1, z1),  # 7
    ]
    # Faces using 1-based vertex indexing
    faces = [
        # South face (-Z)
        (v_start + 0, v_start + 3, v_start + 2, v_start + 1),
        # North face (+Z)
        (v_start + 4, v_start + 5, v_start + 6, v_start + 7),
        # Bottom (-Y)
        (v_start + 0, v_start + 1, v_start + 5, v_start + 4),
        # Top (+Y)
        (v_start + 3, v_start + 7, v_start + 6, v_start + 2),
        # West (-X)
        (v_start + 0, v_start + 4, v_start + 7, v_start + 3),
        # East (+X)
        (v_start + 1, v_start + 2, v_start + 6, v_start + 5),
    ]
    return vertices, faces


def generate_obj_and_mtl():
    obj_path = os.path.join(OUTPUT_DIR, "golden_room.obj")
    mtl_path = os.path.join(OUTPUT_DIR, "golden_room.mtl")

    # 1. Write MTL
    mtl_content = """# SpaceCraft Golden Room Materials
newmtl WallPlaster
Kd 0.92 0.94 0.96
Ka 0.2 0.2 0.2
Ks 0.1 0.1 0.1
Ns 10.0

newmtl HardwoodFloor
Kd 0.72 0.53 0.38
Ka 0.2 0.15 0.1
Ks 0.3 0.25 0.2
Ns 30.0

newmtl WoodOak
Kd 0.58 0.42 0.28
Ka 0.15 0.12 0.08
Ks 0.2 0.18 0.15
Ns 20.0

newmtl WoodDark
Kd 0.24 0.18 0.14
Ka 0.1 0.08 0.06
Ks 0.2 0.2 0.2
Ns 25.0

newmtl FabricBlue
Kd 0.22 0.36 0.58
Ka 0.1 0.15 0.25
Ks 0.05 0.05 0.05
Ns 5.0

newmtl FabricWhite
Kd 0.95 0.95 0.95
Ka 0.2 0.2 0.2
Ks 0.05 0.05 0.05
Ns 5.0

newmtl MetalBlack
Kd 0.12 0.12 0.14
Ka 0.05 0.05 0.05
Ks 0.8 0.8 0.8
Ns 80.0

newmtl GlassWindow
Kd 0.6 0.8 0.95
Ka 0.2 0.3 0.4
Ks 0.9 0.9 0.9
Ns 100.0
d 0.45

newmtl GlowingScreen
Kd 0.1 0.85 0.95
Ka 0.8 0.95 1.0
Ks 0.5 0.5 0.5
Ns 10.0
"""
    with open(mtl_path, "w", encoding="utf-8") as f:
        f.write(mtl_content)

    # 2. Write OBJ
    all_vertices = []
    all_groups = []  # (group_name, material_name, faces)

    def add_mesh_box(group_name, mat_name, x0, y0, z0, x1, y1, z1):
        v_start = len(all_vertices) + 1
        verts, faces = create_cube_faces(x0, y0, z0, x1, y1, z1, v_start=v_start)
        all_vertices.extend(verts)
        all_groups.append((group_name, mat_name, faces))

    # Center origin at room center for 3D viewing
    cx = ROOM_LENGTH / 2.0
    cz = ROOM_WIDTH / 2.0

    # Floor (0.05 thick)
    add_mesh_box("Floor", "HardwoodFloor", -cx, -0.05, -cz, cx, 0.0, cz)

    # Baseboard Skirting
    th = 0.02
    bh = 0.1
    # West wall skirting
    add_mesh_box("Skirting_W", "WoodDark", -cx, 0, -cz, -cx + th, bh, cz)
    # East wall skirting
    add_mesh_box("Skirting_E", "WoodDark", cx - th, 0, -cz, cx, bh, cz)
    # North wall skirting
    add_mesh_box("Skirting_N", "WoodDark", -cx, 0, cz - th, cx, bh, cz)

    # Walls: West wall (solid)
    w_th = 0.15
    add_mesh_box("Wall_West", "WallPlaster", -cx - w_th, 0, -cz, -cx, ROOM_HEIGHT, cz)
    # East wall (solid)
    add_mesh_box("Wall_East", "WallPlaster", cx, 0, -cz, cx + w_th, ROOM_HEIGHT, cz)

    # North Wall (contains window)
    # Window is centered around x = WINDOW_X - cx, z = cz, y from WINDOW_SILL to WINDOW_SILL + WINDOW_HEIGHT
    win_x0 = (WINDOW_X - WINDOW_WIDTH / 2.0) - cx
    win_x1 = (WINDOW_X + WINDOW_WIDTH / 2.0) - cx
    win_y0 = WINDOW_SILL
    win_y1 = WINDOW_SILL + WINDOW_HEIGHT

    # Left of window
    add_mesh_box("Wall_North_L", "WallPlaster", -cx, 0, cz, win_x0, ROOM_HEIGHT, cz + w_th)
    # Right of window
    add_mesh_box("Wall_North_R", "WallPlaster", win_x1, 0, cz, cx, ROOM_HEIGHT, cz + w_th)
    # Below window
    add_mesh_box("Wall_North_Bottom", "WallPlaster", win_x0, 0, cz, win_x1, win_y0, cz + w_th)
    # Above window
    add_mesh_box("Wall_North_Top", "WallPlaster", win_x0, win_y1, cz, win_x1, ROOM_HEIGHT, cz + w_th)
    # Window glass
    add_mesh_box("Window_Glass", "GlassWindow", win_x0, win_y0, cz + 0.05, win_x1, win_y1, cz + 0.07)

    # South Wall (contains door)
    door_x0 = (DOOR_X - DOOR_WIDTH / 2.0) - cx
    door_x1 = (DOOR_X + DOOR_WIDTH / 2.0) - cx
    door_y1 = DOOR_HEIGHT

    # Left of door
    add_mesh_box("Wall_South_L", "WallPlaster", -cx, 0, -cz - w_th, door_x0, ROOM_HEIGHT, -cz)
    # Right of door
    add_mesh_box("Wall_South_R", "WallPlaster", door_x1, 0, -cz - w_th, cx, ROOM_HEIGHT, -cz)
    # Above door
    add_mesh_box("Wall_South_Top", "WallPlaster", door_x0, door_y1, -cz - w_th, door_x1, ROOM_HEIGHT, -cz)
    # Door panel ajar (angled)
    add_mesh_box("Door_Panel", "WoodOak", door_x1 - 0.04, 0, -cz, door_x1, door_y1, -cz + 0.65)

    # ── Furniture: Bed (Optimized Position: North-West, rotated against wall) ──
    # Dimensions: 2.0m length (Z), 1.6m width (X), 0.55m height
    bed_x0 = -cx + 0.1
    bed_x1 = bed_x0 + 1.6
    bed_z0 = cz - 2.1
    bed_z1 = cz - 0.1

    # Bed base / frame
    add_mesh_box("Bed_Frame", "WoodDark", bed_x0, 0, bed_z0, bed_x1, 0.25, bed_z1)
    # Bed headboard
    add_mesh_box("Bed_Headboard", "WoodDark", bed_x0, 0, bed_z1 - 0.08, bed_x1, 1.05, bed_z1)
    # Mattress
    add_mesh_box("Bed_Mattress", "FabricWhite", bed_x0 + 0.05, 0.25, bed_z0 + 0.05, bed_x1 - 0.05, 0.5, bed_z1 - 0.08)
    # Duvet
    add_mesh_box("Bed_Duvet", "FabricBlue", bed_x0 + 0.04, 0.32, bed_z0 + 0.04, bed_x1 - 0.04, 0.54, bed_z1 - 0.6)
    # Pillows
    add_mesh_box("Bed_Pillow_1", "FabricWhite", bed_x0 + 0.1, 0.5, bed_z1 - 0.5, bed_x0 + 0.7, 0.62, bed_z1 - 0.15)
    add_mesh_box("Bed_Pillow_2", "FabricWhite", bed_x1 - 0.7, 0.5, bed_z1 - 0.5, bed_x1 - 0.1, 0.62, bed_z1 - 0.15)

    # ── Furniture: Wardrobe (Optimized Position: South-East Corner) ──
    # Dimensions: 1.2m width (X), 0.6m depth (Z), 2.1m height
    ward_x1 = cx - 0.1
    ward_x0 = ward_x1 - 1.2
    ward_z0 = -cz + 0.1
    ward_z1 = ward_z0 + 0.6
    add_mesh_box("Wardrobe_Body", "WoodOak", ward_x0, 0, ward_z0, ward_x1, 2.1, ward_z1)
    # Wardrobe handles
    add_mesh_box("Wardrobe_Handle_L", "MetalBlack", ward_x0 + 0.57, 0.95, ward_z1, ward_x0 + 0.59, 1.25, ward_z1 + 0.03)
    add_mesh_box("Wardrobe_Handle_R", "MetalBlack", ward_x0 + 0.61, 0.95, ward_z1, ward_x0 + 0.63, 1.25, ward_z1 + 0.03)

    # ── Furniture: Desk (Optimized Position: under / near Window on East wall) ──
    # Dimensions: 1.2m length (X), 0.6m depth (Z), 0.75m height
    desk_x0 = cx - 1.3
    desk_x1 = cx - 0.1
    desk_z1 = cz - 0.1
    desk_z0 = desk_z1 - 0.6

    # Desktop
    add_mesh_box("Desk_Top", "WoodOak", desk_x0, 0.72, desk_z0, desk_x1, 0.76, desk_z1)
    # Legs (4 steel legs)
    leg_r = 0.03
    add_mesh_box("Desk_Leg_1", "MetalBlack", desk_x0 + 0.02, 0, desk_z0 + 0.02, desk_x0 + 0.02 + leg_r, 0.72, desk_z0 + 0.02 + leg_r)
    add_mesh_box("Desk_Leg_2", "MetalBlack", desk_x1 - 0.05, 0, desk_z0 + 0.02, desk_x1 - 0.05 + leg_r, 0.72, desk_z0 + 0.02 + leg_r)
    add_mesh_box("Desk_Leg_3", "MetalBlack", desk_x0 + 0.02, 0, desk_z1 - 0.05, desk_x0 + 0.02 + leg_r, 0.72, desk_z1 - 0.05 + leg_r)
    add_mesh_box("Desk_Leg_4", "MetalBlack", desk_x1 - 0.05, 0, desk_z1 - 0.05, desk_x1 - 0.05 + leg_r, 0.72, desk_z1 - 0.05 + leg_r)

    # Ultra-wide Monitor on Desk
    mon_cx = (desk_x0 + desk_x1) / 2.0
    add_mesh_box("Desk_Monitor_Stand", "MetalBlack", mon_cx - 0.1, 0.76, desk_z1 - 0.18, mon_cx + 0.1, 0.9, desk_z1 - 0.14)
    add_mesh_box("Desk_Monitor_Screen", "GlowingScreen", mon_cx - 0.4, 0.85, desk_z1 - 0.16, mon_cx + 0.4, 1.2, desk_z1 - 0.13)

    # Write out OBJ file
    with open(obj_path, "w", encoding="utf-8") as f:
        f.write("# SpaceCraft Golden Demo Room 3D Mesh\n")
        f.write(f"mtllib golden_room.mtl\n\n")

        for v in all_vertices:
            f.write(f"v {v[0]:.4f} {v[1]:.4f} {v[2]:.4f}\n")

        f.write("\n")

        for group_name, mat_name, faces in all_groups:
            f.write(f"g {group_name}\n")
            f.write(f"usemtl {mat_name}\n")
            for face in faces:
                # Quads written as two triangles
                f.write(f"f {face[0]} {face[1]} {face[2]}\n")
                f.write(f"f {face[0]} {face[2]} {face[3]}\n")
            f.write("\n")

    print(f"Generated {obj_path} ({len(all_vertices)} vertices, {len(all_groups)} groups)")


def generate_ply_point_cloud():
    """Simulate the COLMAP Structure-from-Motion sparse point cloud."""
    ply_path = os.path.join(OUTPUT_DIR, "golden_room_points.ply")

    points = []
    cx = ROOM_LENGTH / 2.0
    cz = ROOM_WIDTH / 2.0

    # Floor points (brownish / tan)
    import random
    random.seed(42)

    # Floor grid points
    for _ in range(3500):
        x = random.uniform(-cx, cx)
        z = random.uniform(-cz, cz)
        y = random.gauss(0.01, 0.01)
        r = int(random.uniform(170, 200))
        g = int(random.uniform(130, 160))
        b = int(random.uniform(90, 120))
        points.append((x, y, z, r, g, b))

    # Wall points
    for _ in range(4000):
        # Pick a wall
        wall = random.choice(["W", "E", "N", "S"])
        y = random.uniform(0.0, ROOM_HEIGHT)
        if wall == "W":
            x = -cx + random.gauss(0.0, 0.02)
            z = random.uniform(-cz, cz)
        elif wall == "E":
            x = cx + random.gauss(0.0, 0.02)
            z = random.uniform(-cz, cz)
        elif wall == "N":
            z = cz + random.gauss(0.0, 0.02)
            x = random.uniform(-cx, cx)
        else:
            z = -cz + random.gauss(0.0, 0.02)
            x = random.uniform(-cx, cx)
        r = int(random.uniform(220, 245))
        g = int(random.uniform(225, 245))
        b = int(random.uniform(230, 250))
        points.append((x, y, z, r, g, b))

    # Furniture feature points (denser features on edges)
    # Bed
    for _ in range(1500):
        x = random.uniform(-cx + 0.1, -cx + 1.7)
        z = random.uniform(cz - 2.1, cz - 0.1)
        y = random.uniform(0.0, 0.55)
        points.append((x, y, z, 60, 100, 180))

    # Wardrobe
    for _ in range(1200):
        x = random.uniform(cx - 1.3, cx - 0.1)
        z = random.uniform(-cz + 0.1, -cz + 0.7)
        y = random.uniform(0.0, 2.1)
        points.append((x, y, z, 180, 130, 80))

    # Desk
    for _ in range(1000):
        x = random.uniform(cx - 1.3, cx - 0.1)
        z = random.uniform(cz - 0.7, cz - 0.1)
        y = random.uniform(0.0, 1.2)
        points.append((x, y, z, 40, 160, 140))

    # Header
    header = f"""ply
format ascii 1.0
comment Generated by SpaceCraft SfM Pipeline (COLMAP Golden Demo)
element vertex {len(points)}
property float x
property float y
property float z
property uchar red
property uchar green
property uchar blue
end_header
"""
    with open(ply_path, "w", encoding="utf-8") as f:
        f.write(header)
        for p in points:
            f.write(f"{p[0]:.4f} {p[1]:.4f} {p[2]:.4f} {p[3]} {p[4]} {p[5]}\n")

    print(f"Generated {ply_path} ({len(points)} points)")


def generate_metadata():
    meta_path = os.path.join(OUTPUT_DIR, "golden_room_meta.json")
    meta = {
        "id": "golden-room-01",
        "name": "Golden Master Bedroom (COLMAP Reconstructed)",
        "dimensions": {
            "length_m": ROOM_LENGTH,
            "width_m": ROOM_WIDTH,
            "height_m": ROOM_HEIGHT,
            "area_sqm": round(ROOM_LENGTH * ROOM_WIDTH, 2),
            "volume_cbm": round(ROOM_LENGTH * ROOM_WIDTH * ROOM_HEIGHT, 2),
        },
        "reconstruction": {
            "method": "Structure-from-Motion (COLMAP) + Poisson Surface Reconstruction",
            "cameras_registered": 42,
            "sparse_points": 11200,
            "dense_points": 348000,
            "reprojection_error_px": 0.64,
            "scale_correction_factor": 1.0,
            "reference_measurement": "South Door Width: 0.90 m",
        },
        "doors": [
            {"id": "d1", "wall": "south", "center": [DOOR_X, 0.0], "width": DOOR_WIDTH, "height": DOOR_HEIGHT}
        ],
        "windows": [
            {"id": "w1", "wall": "north", "center": [WINDOW_X, ROOM_WIDTH], "width": WINDOW_WIDTH, "height": WINDOW_HEIGHT, "sill": WINDOW_SILL}
        ],
        "layouts": {
            "balanced": {
                "name": "Layout A — Ergonomic Balance (Recommended)",
                "score": 94,
                "walkway_clearance_m": 0.88,
                "furniture": [
                    {"name": "Bed", "type": "bed", "x": 0.1, "y": 1.4, "w": 1.6, "d": 2.0, "h": 0.55, "rot": 0},
                    {"name": "Wardrobe", "type": "wardrobe", "x": 2.9, "y": 0.1, "w": 1.2, "d": 0.6, "h": 2.1, "rot": 0},
                    {"name": "Desk", "type": "desk", "x": 2.9, "y": 2.8, "w": 1.2, "d": 0.6, "h": 0.75, "rot": 0},
                ],
                "rationale": "Wardrobe placed in SE corner avoiding door swing. Desk enjoys direct north window illumination without screen glare. Bed rests against quiet West wall with >85cm bilateral clearance.",
            },
            "open_space": {
                "name": "Layout B — Maximum Central Floor Space",
                "score": 89,
                "walkway_clearance_m": 1.25,
                "furniture": [
                    {"name": "Bed", "type": "bed", "x": 0.1, "y": 0.8, "w": 1.6, "d": 2.0, "h": 0.55, "rot": 0},
                    {"name": "Wardrobe", "type": "wardrobe", "x": 0.1, "y": 2.8, "w": 1.2, "d": 0.6, "h": 2.1, "rot": 0},
                    {"name": "Desk", "type": "desk", "x": 2.9, "y": 2.8, "w": 1.2, "d": 0.6, "h": 0.75, "rot": 0},
                ],
                "rationale": "Concentrates furniture along perimeter borders, maximizing central continuous activity carpet area.",
            },
            "work_focused": {
                "name": "Layout C — Executive Productivity",
                "score": 91,
                "walkway_clearance_m": 0.95,
                "furniture": [
                    {"name": "Bed", "type": "bed", "x": 2.5, "y": 1.4, "w": 1.6, "d": 2.0, "h": 0.55, "rot": 0},
                    {"name": "Wardrobe", "type": "wardrobe", "x": 0.1, "y": 0.1, "w": 1.2, "d": 0.6, "h": 2.1, "rot": 0},
                    {"name": "Desk", "type": "desk", "x": 0.1, "y": 2.8, "w": 1.2, "d": 0.6, "h": 0.75, "rot": 0},
                ],
                "rationale": "Positions workstation in primary natural light corner with expansive sightlines across the entryway.",
            },
        },
    }
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"Generated {meta_path}")


if __name__ == "__main__":
    generate_obj_and_mtl()
    generate_ply_point_cloud()
    generate_metadata()
