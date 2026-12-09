"""
Build the SpaceCraft presentation directly using the official college PPTX template:
presentation template_mid_Sem.pptx

This guarantees 100% 1-to-1 color, layout, master style, and font matching.
"""

import os
import pptx
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.enum.shapes import MSO_SHAPE

def build_presentation(template_path="presentation template_mid_Sem.pptx", output_path="SpaceCraft_Official_Template_Presentation.pptx"):
    prs = pptx.Presentation(template_path)
    
    # Official Palette
    NAVY_BANNER = RGBColor(15, 45, 107)      # #0F2D6B Left banner text / accents
    HEADER_BLUE = RGBColor(47, 109, 174)     # #2F6DAE Template blue
    CARD_BG     = RGBColor(255, 255, 255)
    ALT_ROW_BG  = RGBColor(241, 245, 249)    # #F1F5F9
    BORDER_COL  = RGBColor(203, 213, 225)    # #CBD5E1
    TEXT_DARK   = RGBColor(20, 20, 20)
    TEXT_WHITE  = RGBColor(255, 255, 255)
    GUIDE_RED   = RGBColor(192, 0, 0)        # #C00000

    layout_content = prs.slide_layouts[11]   # 1_Title and Content
    layout_blank   = prs.slide_layouts[6]    # Blank

    # =========================================================================
    # SLIDE 1: Title Slide (Update existing Slide 1 placeholders)
    # =========================================================================
    s1 = prs.slides[0]
    for shape in s1.shapes:
        if shape.name == "Title 5" and shape.has_text_frame and "EDI Project" in shape.text_frame.text:
            shape.text_frame.word_wrap = True
            p0 = shape.text_frame.paragraphs[0]
            p0.text = "EDI Project"
            p0.font.name = "Verdana"
            p0.font.size = Pt(22)
            p0.font.bold = True
            p0.font.color.rgb = TEXT_WHITE
            p0.alignment = PP_ALIGN.CENTER

            p1 = shape.text_frame.add_paragraph()
            p1.text = "SpaceCraft — Smart Room Space Optimizer"
            p1.font.name = "Verdana"
            p1.font.size = Pt(20)
            p1.font.bold = True
            p1.font.color.rgb = TEXT_WHITE
            p1.alignment = PP_ALIGN.CENTER
            p1.space_before = Pt(4)

        elif shape.name == "Subtitle 6" and shape.has_text_frame:
            shape.text_frame.word_wrap = True
            p = shape.text_frame.paragraphs[0]
            p.text = "Guide : Mrs. Sonali Bhoite"
            p.font.name = "Verdana"
            p.font.size = Pt(17)
            p.font.bold = True
            p.font.color.rgb = GUIDE_RED
            p.alignment = PP_ALIGN.RIGHT

        elif shape.name == "TextBox 7" and shape.has_text_frame:
            shape.text_frame.word_wrap = True
            p0 = shape.text_frame.paragraphs[0]
            p0.text = "Students Names :"
            p0.font.name = "Verdana"
            p0.font.size = Pt(15)
            p0.font.bold = True
            p0.font.color.rgb = TEXT_DARK

            students = [
                ("1.", "Aayush Omkar Kajale", "Roll No. 04"),
                ("2.", "Govind Shriram Agrawal", "Roll No. 12"),
                ("3.", "Ridham Anand Agrawal", "Roll No. 13"),
                ("4.", "Yug Anupkumar Agrawal", "Roll No. 14")
            ]
            for num, name, roll in students:
                p = shape.text_frame.add_paragraph()
                p.text = f"\t{num} {name} , {roll}"
                p.font.name = "Verdana"
                p.font.size = Pt(13)
                p.font.color.rgb = TEXT_DARK
                p.space_before = Pt(3)

    # Slide 2 is already the Content slide with the exact syllabus table of contents!
    # Slide 3 is the empty content slide in the template - we will populate Slide 3 with "Introduction".
    # Slide 4 is the template's "Thank You" slide. We'll drop Slide 4 temporarily and recreate it at the end.
    rId4 = prs.slides._sldIdLst[3].rId
    prs.part.drop_rel(rId4)
    del prs.slides._sldIdLst[3]

    # Helper function to add a content slide with title and clear content area
    def setup_slide(title_text, slide_obj=None):
        if slide_obj is None:
            slide_obj = prs.slides.add_slide(layout_content)
        
        # Clear out any default content placeholders
        for sh in list(slide_obj.shapes):
            if sh != slide_obj.shapes.title and sh.name.startswith("Content Placeholder"):
                # Hide or clear text
                if sh.has_text_frame:
                    sh.text_frame.text = ""

        # Set title in the blue pill
        if slide_obj.shapes.title:
            slide_obj.shapes.title.text = title_text
            p = slide_obj.shapes.title.text_frame.paragraphs[0]
            p.font.name = "Verdana"
            p.font.size = Pt(18)
            p.font.bold = True
            p.font.color.rgb = TEXT_WHITE
            p.alignment = PP_ALIGN.CENTER
            
        return slide_obj

    # =========================================================================
    # SLIDE 3: Introduction
    # =========================================================================
    s3 = setup_slide("Introduction", prs.slides[2])
    intro_box = s3.shapes.add_textbox(Inches(0.95), Inches(1.18), Inches(8.6), Inches(5.6))
    tf3 = intro_box.text_frame
    tf3.word_wrap = True

    intro_points = [
        ("Intelligent Spatial Planning Platform: ", "SpaceCraft is an automated spatial-planning solution that transforms standard smartphone video walkthroughs into metric 3D digital twins and computes optimized, ergonomic furniture layouts."),
        ("Eliminating Manual Trial-and-Error: ", "Replaces the physical exhaustion of moving heavy furniture and the inaccuracies of manual tape measurements with algorithmic layout synthesis."),
        ("Accessible Web-First Architecture: ", "Requires no specialized CAD software or high-end desktop hardware; runs smoothly across desktop and mobile web browsers."),
        ("Real-World Metric Grounding: ", "Fuses Structure-from-Motion (SfM) photogrammetry with user ground-truth scale calibration to guarantee true centimeter accuracy."),
        ("Broad Target Domains: ", "Ideal for compact urban apartments, student dormitories, co-living hostels, corporate office planning, and real-estate virtual staging.")
    ]
    for i, (head, body) in enumerate(intro_points):
        p = tf3.paragraphs[0] if i == 0 else tf3.add_paragraph()
        p.space_before = Pt(13)
        r1 = p.add_run()
        r1.text = "• " + head
        r1.font.bold = True
        r1.font.size = Pt(12)
        r1.font.name = "Verdana"
        r1.font.color.rgb = NAVY_BANNER
        r2 = p.add_run()
        r2.text = body
        r2.font.size = Pt(11)
        r2.font.name = "Verdana"
        r2.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 4: Motivation
    # =========================================================================
    s4 = setup_slide("Motivation")
    mot_cards = [
        ("Urbanization & Spatial Constraints", "Modern urban apartments and student dorms face severe square-footage limits. Maximizing functional living area without creating visual clutter is a daily necessity."),
        ("Physical & Financial Costs", "Repeatedly shifting bulky beds, wardrobes, and desks causes physical strain, damaged flooring, and scuffed walls—often only to discover the layout doesn't work."),
        ("Inaccessibility of Professional CAD", "Software like Autodesk Revit or SketchUp requires expensive enterprise licenses and steep learning curves that are impractical for ordinary consumers."),
        ("Circulation & Ergonomic Neglect", "Manual arrangers frequently create severe architectural blindspots: blocking natural daylight from windows, obstructing door swings, or constricting walkways below the 0.70m standard.")
    ]
    for idx, (title, desc) in enumerate(mot_cards):
        x = Inches(0.95 + (idx % 2) * 4.35)
        y = Inches(1.35 + (idx // 2) * 2.75)
        card = s4.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, Inches(4.15), Inches(2.5))
        card.fill.solid()
        card.fill.fore_color.rgb = CARD_BG
        card.line.color.rgb = BORDER_COL
        card.line.width = Pt(1.5)
        ctf = card.text_frame
        ctf.word_wrap = True
        ctf.margin_left = ctf.margin_top = Inches(0.2)

        p = ctf.paragraphs[0]
        p.text = title
        p.font.name = "Verdana"
        p.font.size = Pt(12)
        p.font.bold = True
        p.font.color.rgb = HEADER_BLUE

        p2 = ctf.add_paragraph()
        p2.text = desc
        p2.font.name = "Verdana"
        p2.font.size = Pt(10)
        p2.font.color.rgb = TEXT_DARK
        p2.space_before = Pt(6)

    # =========================================================================
    # SLIDES 5, 6, 7: Literature Review (16 Papers in Tabular Format)
    # =========================================================================
    col_widths = [Inches(1.6), Inches(1.8), Inches(1.9), Inches(1.8), Inches(1.4)]
    headers_lit = ["Author & Year", "Paper Title", "Methodology / Technique", "Key Advantages", "Identified Limitations"]

    def create_table_slide(slide_title, data_rows):
        sl = setup_slide(slide_title)
        rows_count = len(data_rows) + 1
        tbl_shape = sl.shapes.add_table(rows_count, 5, Inches(0.95), Inches(1.2), Inches(8.5), Inches(5.6))
        tbl = tbl_shape.table
        for idx, w in enumerate(col_widths):
            tbl.columns[idx].width = w

        for j, h in enumerate(headers_lit):
            c = tbl.cell(0, j)
            c.text = h
            c.fill.solid()
            c.fill.fore_color.rgb = HEADER_BLUE
            cp = c.text_frame.paragraphs[0]
            cp.font.name = "Verdana"
            cp.font.size = Pt(9)
            cp.font.bold = True
            cp.font.color.rgb = TEXT_WHITE

        for i, row in enumerate(data_rows):
            for j, val in enumerate(row):
                c = tbl.cell(i + 1, j)
                c.text = val
                c.fill.solid()
                c.fill.fore_color.rgb = CARD_BG if i % 2 == 0 else ALT_ROW_BG
                cp = c.text_frame.paragraphs[0]
                cp.font.name = "Verdana"
                cp.font.size = Pt(8)
                cp.font.color.rgb = TEXT_DARK

    lit_part1 = [
        ("Schönberger & Frahm (2016)", "Structure-from-Motion Revisited (CVPR)", "Incremental SfM with geometric verification & bundle adjustment", "Highly robust multi-view 3D camera pose and point cloud estimation", "High compute runtime; scale-ambiguous output without ground truth"),
        ("Schönberger et al. (2016)", "Pixelwise View Selection for MVS (ECCV)", "Multi-View Stereo (MVS) with pixelwise view selection", "Generates dense 3D surface depth maps across complex scenes", "Requires dedicated NVIDIA CUDA hardware for PatchMatch execution"),
        ("Merrell et al. (2011)", "Interactive Furniture Layout (SIGGRAPH)", "Markov Chain Monte Carlo (MCMC) with design cost functions", "Encodes professional human ergonomic guidelines and zoning rules", "Assumes idealized synthetic 2D CAD rooms; no real-world video pipeline"),
        ("Yu et al. (2011)", "Make It Home: Automatic Furniture Arrangement (SIGGRAPH)", "Stochastic optimization with relational spatial graphs", "Synthesizes aesthetic, functional, and well-grouped room layouts", "Lacks physical metric scale grounding; cannot ingest raw sensor data"),
        ("Rusu et al. (2008)", "Towards 3D Point Cloud Semantic Mapping (IROS)", "RANSAC planar segmentation on 3D point cloud data", "Fast, reliable separation of floors and wall boundaries", "Prone to estimation noise from pre-existing clutter on floor surfaces")
    ]
    create_table_slide("Literature Review (Part 1: SfM & Meshing)", lit_part1)

    lit_part2 = [
        ("Kazhdan & Hoppe (2013)", "Screened Poisson Surface Reconstruction (ACM TOG)", "Screened Poisson PDE solving for watertight 3D meshes", "Reconstructs continuous, watertight polygon surfaces from noisy points", "Prone to over-smoothing sharp architectural wall-to-floor junctions"),
        ("Zhou et al. (2018)", "Open3D: Library for 3D Data Processing (arXiv)", "C++ spatial backend with Python bindings for 3D geometry", "High-performance RANSAC plane fitting, voxel filtering, and I/O", "General geometry library lacking automated interior design logic"),
        ("Izadi et al. (2011)", "KinectFusion: Real-Time 3D Interaction (ACM UIST)", "Volumetric depth fusion using TSDF on moving depth cameras", "Real-time interactive dense 3D reconstruction of rooms", "Requires dedicated active infrared depth sensors; incompatible with phone video"),
        ("Zou et al. (2018)", "LayoutNet: 3D Layout from Single RGB (CVPR)", "Deep CNN predicting 3D room corner coordinates from panorama", "Instant layout generation from a single panoramic image", "Fails in non-Manhattan layouts; lacks absolute metric scale precision"),
        ("Song et al. (2015)", "SUN RGB-D Scene Understanding Suite (CVPR)", "RGB-D benchmark for indoor 3D bounding box estimation", "Established rigorous ground truth for 3D indoor object orientation", "Focuses on passive object detection rather than arrangement synthesis")
    ]
    create_table_slide("Literature Review (Part 2: 3D Geometry & AI)", lit_part2)

    lit_part3 = [
        ("Billinghurst et al. (2015)", "Survey of Augmented Reality (Found. CG)", "Real-time visual tracking, SLAM, and mobile projection", "Immediate visual immersion in real space", "Localized peephole view (~50°); lacks whole-room global optimization"),
        ("Mur-Artal & Tardós (2017)", "ORB-SLAM2: Open-Source SLAM (IEEE T-RO)", "Feature-based monocular/stereo SLAM with loop closing", "Real-time camera trajectory tracking on standard mobile CPUs", "Builds sparse point clouds; lacks direct surface meshes for layout analysis"),
        ("Fischler & Bolles (1981)", "Random Sample Consensus (RANSAC) (CACM)", "Iterative random sampling for mathematical model estimation", "Exceptional mathematical robustness against extreme noise outliers", "Runtime scales with outlier ratio and convergence tolerance"),
        ("Hart et al. (1968)", "A Formal Basis for Minimum Cost Paths (IEEE SSC)", "Heuristic best-first search algorithm (A* / Dijkstra)", "Mathematically guaranteed shortest-path identification in graphs", "Requires discrete spatial representation of continuous floor clearance"),
        ("Pan et al. (2012)", "FCL: Collision & Proximity Queries (IEEE ICRA)", "Bounding volume hierarchies (OBB/AABB) for spatial collision", "Microsecond collision queries for complex 3D geometric entities", "Focuses solely on collision queries, ignoring human ergonomic preferences"),
        ("Cabral & Furukawa (2014)", "Piecewise Planar Stereo Reconstruction (IEEE TPAMI)", "Structural planar priors for indoor architectural recovery", "Enforces structural orthogonality of walls for clean models", "Assumes ideal planar geometry; struggles with curved or irregular alcoves")
    ]
    create_table_slide("Literature Review (Part 3: SLAM, AR & Search)", lit_part3)

    # =========================================================================
    # SLIDE 8: Research Gaps Identified
    # =========================================================================
    s8 = setup_slide("Research Gaps Identified")
    box8 = s8.shapes.add_textbox(Inches(0.95), Inches(1.18), Inches(8.6), Inches(5.6))
    tf8 = box8.text_frame
    tf8.word_wrap = True

    gaps = [
        ("Disconnection Between 3D Capture and Layout Optimization: ", "Existing tools specialize either strictly in Computer Vision (generating 3D meshes with zero furniture intelligence) or strictly in CAD layout synthesis (placing boxes in clean, manual abstract polygons with no physical capture pipeline)."),
        ("Absence of Metric Scale in Commodity Video Photogrammetry: ", "Standard monocular smartphone cameras lack depth sensors (LiDAR). Existing SfM implementations produce scale-ambiguous coordinate systems (1 unit != 1 meter), causing catastrophic furniture sizing errors unless scaled by ground truth."),
        ("Neglect of Ergonomic Circulation & Walkway Guarantees: ", "Most heuristic furniture placement tools optimize solely for boundary collisions and wall contact, frequently blocking human transit corridors or doorway openings below standard accessibility thresholds (< 0.70 m)."),
        ("Heavy Hardware and Native OS Dependency: ", "State-of-the-art layout and 3D modeling tools require dedicated high-end GPUs or native proprietary desktop setups, limiting usability for regular renters and mobile users.")
    ]
    for i, (head, body) in enumerate(gaps):
        p = tf8.paragraphs[0] if i == 0 else tf8.add_paragraph()
        p.space_before = Pt(13)
        r1 = p.add_run()
        r1.text = f"Gap {i+1} — " + head
        r1.font.bold = True
        r1.font.size = Pt(11.5)
        r1.font.name = "Verdana"
        r1.font.color.rgb = NAVY_BANNER
        r2 = p.add_run()
        r2.text = body
        r2.font.size = Pt(10.5)
        r2.font.name = "Verdana"
        r2.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 9: Objectives
    # =========================================================================
    s9 = setup_slide("Objectives")
    box9 = s9.shapes.add_textbox(Inches(0.95), Inches(1.18), Inches(8.6), Inches(5.6))
    tf9 = box9.text_frame
    tf9.word_wrap = True

    objs = [
        ("Commodity Mobile Video Ingestion: ", "Enable users to capture walkthrough video clips directly via web browsers on standard smartphones with guidance checklists and metadata recording."),
        ("Accurate Metric 3D Room Reconstruction: ", "Construct a photogrammetric pipeline (FFmpeg + COLMAP) producing oriented, scale-corrected 3D point clouds using a single ground-truth physical measurement."),
        ("Automated 2D Floor Plan Boundary Derivation: ", "Perform horizontal planar slicing and boundary extraction using Open3D to generate polygon floor definitions with door and window annotations."),
        ("Constrained Heuristic Spatial Optimization: ", "Formulate a multi-criteria grid search optimizer enforcing strict hard constraints (zero overlap, door clearance, boundary confinement) and maximizing soft aesthetic scores."),
        ("Continuous Circulation & Walkway Verification: ", "Implement Breadth-First Search (BFS) pathfinding to mathematically verify continuous navigable corridors (>= 0.70 m) from entrances."),
        ("Dual Interactive Visualization: ", "Deliver an editable 2D floor canvas and an interactive Three.js WebGL 3D digital twin placing furniture models inside the reconstructed room mesh.")
    ]
    for i, (head, body) in enumerate(objs):
        p = tf9.paragraphs[0] if i == 0 else tf9.add_paragraph()
        p.space_before = Pt(11)
        r1 = p.add_run()
        r1.text = f"{i+1}. " + head
        r1.font.bold = True
        r1.font.size = Pt(11.5)
        r1.font.name = "Verdana"
        r1.font.color.rgb = NAVY_BANNER
        r2 = p.add_run()
        r2.text = body
        r2.font.size = Pt(10.5)
        r2.font.name = "Verdana"
        r2.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 10: Problem Statement
    # =========================================================================
    s10 = setup_slide("Problem Statement")
    card10 = s10.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.95), Inches(1.25), Inches(8.5), Inches(5.5))
    card10.fill.solid()
    card10.fill.fore_color.rgb = CARD_BG
    card10.line.color.rgb = HEADER_BLUE
    card10.line.width = Pt(2)
    tf10 = card10.text_frame
    tf10.word_wrap = True
    tf10.margin_left = tf10.margin_top = Inches(0.3)

    p0 = tf10.paragraphs[0]
    p0.text = "Mathematical Formulation of the Spatial Optimization Problem"
    p0.font.name = "Verdana"
    p0.font.size = Pt(13)
    p0.font.bold = True
    p0.font.color.rgb = HEADER_BLUE

    p1 = tf10.add_paragraph()
    p1.text = (
        "Given:\n"
        "• A monocular video walkthrough V = {f_1, f_2, ..., f_T} of an enclosed room captured by a smartphone,\n"
        "• A ground-truth reference dimension L_ref in meters corresponding to a known physical landmark,\n"
        "• A collection of n furniture entities F = {f_1, f_2, ..., f_n}, where each item f_i has dimensions (w_i, d_i, h_i),\n"
        "• An architectural constraint set C = {DoorSwingClearance, NonOverlap, WallBoundary, MinWalkwayClearance}.\n\n"
        "The Objective is to:\n"
        "1. Reconstruct a metric-aligned 3D bounding geometry M and 2D floor polygon P,\n"
        "2. Compute spatial placements (x_i, y_i, θ_i) for each furniture item f_i such that all hard constraints in C are strictly satisfied without collision,\n"
        "3. Maximize a global multi-objective objective score S(F, P) reflecting ergonomic guidelines (daylight proximity, wall alignment, open center area, and clear path connectivity)."
    )
    p1.font.name = "Verdana"
    p1.font.size = Pt(11)
    p1.font.color.rgb = TEXT_DARK
    p1.space_before = Pt(8)

    # =========================================================================
    # SLIDE 11: Proposed Methodology or System Design
    # =========================================================================
    s11 = setup_slide("Proposed Methodology or System Design")
    tiers = [
        ("Layer 1: Video Ingestion & Sampling", "Client browser captures video via MediaRecorder API. FFmpeg extracts keyframes uniformly at 2 FPS to eliminate redundant frames and motion blur."),
        ("Layer 2: Photogrammetry & Alignment", "COLMAP executes SIFT feature extraction, spatial matching, and bundle adjustment. RANSAC fits the floor plane to Z=0; scale factor α = L_ref / L_model is applied."),
        ("Layer 3: Boundary Derivation", "Points between Z=0.05m and 0.20m are projected to 2D. Orthogonal wall planes are detected and snapped to extract the room polygon and doorway coordinates."),
        ("Layer 4: Constrained Grid Optimizer", "Floor polygon is mapped to a 0.10m discrete occupancy grid. Hard collision and door swing zones are masked. BFS verifies 0.70m corridor connectivity."),
        ("Layer 5: Dual Visual Interface", "React Konva provides immediate 2D manual plan drag-and-drop overrides; Three.js renders the full 3D room mesh with 3D furniture models.")
    ]
    for i, (head, desc) in enumerate(tiers):
        y = Inches(1.25 + i * 1.05)
        c = s11.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.95), y, Inches(8.5), Inches(0.95))
        c.fill.solid()
        c.fill.fore_color.rgb = CARD_BG
        c.line.color.rgb = BORDER_COL
        ctf = c.text_frame
        ctf.word_wrap = True
        ctf.margin_left = Inches(0.2)
        ctf.margin_top = Inches(0.1)

        p = ctf.paragraphs[0]
        r1 = p.add_run()
        r1.text = head + "  —  "
        r1.font.name = "Verdana"
        r1.font.bold = True
        r1.font.size = Pt(10.5)
        r1.font.color.rgb = HEADER_BLUE
        r2 = p.add_run()
        r2.text = desc
        r2.font.name = "Verdana"
        r2.font.size = Pt(9.5)
        r2.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 12: Tools/Technologies Used
    # =========================================================================
    s12 = setup_slide("Tools/Technologies Used")
    tbl_tech = s12.shapes.add_table(6, 3, Inches(0.95), Inches(1.2), Inches(8.5), Inches(5.6)).table
    tbl_tech.columns[0].width = Inches(2.2)
    tbl_tech.columns[1].width = Inches(2.4)
    tbl_tech.columns[2].width = Inches(3.9)

    headers_tech = ["Subsystem Domain", "Tools & Frameworks", "Role & Engineering Responsibility"]
    for j, h in enumerate(headers_tech):
        cell = tbl_tech.cell(0, j)
        cell.text = h
        cell.fill.solid()
        cell.fill.fore_color.rgb = HEADER_BLUE
        p = cell.text_frame.paragraphs[0]
        p.font.name = "Verdana"
        p.font.bold = True
        p.font.size = Pt(9.5)
        p.font.color.rgb = TEXT_WHITE

    tech_data = [
        ("Frontend Application", "React 18, TypeScript, Vite", "Interactive user interface, MediaRecorder camera capture, and responsive client state"),
        ("2D & 3D Visualization", "HTML5 Canvas, Konva, Three.js", "2D layout manipulation, wall collision highlighting, WebGL 3D orbital mesh rendering"),
        ("Backend Services & API", "FastAPI (Python 3.11), Uvicorn", "High-performance async REST API, multipart video ingestion, job queue coordination"),
        ("Computer Vision & SfM", "FFmpeg, COLMAP, Open3D", "Frame extraction at 2 FPS, SIFT feature matching, point cloud generation, RANSAC leveling"),
        ("Data Persistence & Testing", "SQLite (aiosqlite), Python unittest", "Asynchronous relational metadata storage, unit testing of spatial placement rules")
    ]
    for i, row in enumerate(tech_data):
        for j, val in enumerate(row):
            cell = tbl_tech.cell(i + 1, j)
            cell.text = val
            cell.fill.solid()
            cell.fill.fore_color.rgb = CARD_BG if i % 2 == 0 else ALT_ROW_BG
            p = cell.text_frame.paragraphs[0]
            p.font.name = "Verdana"
            p.font.size = Pt(8.5)
            p.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 13: Project Flow Diagram
    # =========================================================================
    s13 = setup_slide("Project Flow Diagram")
    flow_steps = [
        ("Step 1: Capture", "User records room video (45-90s) & inputs known wall length L_ref"),
        ("Step 2: Video Ingestion", "Upload to FastAPI; saved to data/jobs/{id}/input.webm; logged in SQLite"),
        ("Step 3: Frame Slicing", "FFmpeg extracts frames at 2 FPS (80-150 clean images)"),
        ("Step 4: 3D SfM Reconstruct", "COLMAP extracts features & matches pairs -> Sparse/Dense point cloud"),
        ("Step 5: Metric Scale & Align", "Open3D RANSAC fits floor to Z=0; applies scale factor α = L_ref / L_model"),
        ("Step 6: Plan Derivation", "2D horizontal slice extracts room polygon, doors, and window segments"),
        ("Step 7: Heuristic Optimizer", "0.10m Grid solver tries candidate poses; BFS verifies walking corridor"),
        ("Step 8: Dual Visualization", "User inspects 2D Konva plan and orbits 3D Three.js digital twin")
    ]
    for i, (title, desc) in enumerate(flow_steps):
        col = i // 4
        row = i % 4
        x = Inches(0.95 + col * 4.35)
        y = Inches(1.35 + row * 1.35)
        card = s13.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, Inches(4.15), Inches(1.2))
        card.fill.solid()
        card.fill.fore_color.rgb = CARD_BG
        card.line.color.rgb = HEADER_BLUE
        ctf = card.text_frame
        ctf.word_wrap = True
        ctf.margin_left = Inches(0.15)
        ctf.margin_top = Inches(0.1)
        
        p = ctf.paragraphs[0]
        p.text = title
        p.font.name = "Verdana"
        p.font.size = Pt(10.5)
        p.font.bold = True
        p.font.color.rgb = HEADER_BLUE
        
        p2 = ctf.add_paragraph()
        p2.text = desc
        p2.font.name = "Verdana"
        p2.font.size = Pt(9)
        p2.font.color.rgb = TEXT_DARK
        p2.space_before = Pt(2)

    # =========================================================================
    # SLIDE 14: Algorithms
    # =========================================================================
    s14 = setup_slide("Algorithms")
    c_algo1 = s14.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.95), Inches(1.25), Inches(4.15), Inches(5.5))
    c_algo1.fill.solid()
    c_algo1.fill.fore_color.rgb = CARD_BG
    c_algo1.line.color.rgb = BORDER_COL
    tf_a1 = c_algo1.text_frame
    tf_a1.word_wrap = True
    tf_a1.margin_left = tf_a1.margin_top = Inches(0.2)

    p = tf_a1.paragraphs[0]
    p.text = "ALGORITHM: GRID-BASED HEURISTIC SOLVER"
    p.font.name = "Verdana"
    p.font.size = Pt(10)
    p.font.bold = True
    p.font.color.rgb = HEADER_BLUE

    p_body = tf_a1.add_paragraph()
    p_body.text = (
        "1. Discretization:\n"
        "   Discretize floor polygon into grid G with cell size Δ = 0.10 m.\n"
        "   Mark out-of-boundary and 5cm wall margins as BLOCKED.\n\n"
        "2. Architectural Clearance Masking:\n"
        "   Project 0.8m door swing zone as BLOCKED.\n\n"
        "3. Prioritized Candidate Search:\n"
        "   Sort furniture F by footprint area descending.\n"
        "   Generate candidate poses (x, y, θ ∈ {0°, 90°}) along wall perimeters.\n\n"
        "4. Walkway Verification (BFS):\n"
        "   Execute BFS from doorway to room centroid.\n"
        "   Reject layout if corridor width < 0.70 m (Hard Rule)."
    )
    p_body.font.name = "Verdana"
    p_body.font.size = Pt(9)
    p_body.font.color.rgb = TEXT_DARK
    p_body.space_before = Pt(5)

    c_algo2 = s14.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(5.3), Inches(1.25), Inches(4.15), Inches(5.5))
    c_algo2.fill.solid()
    c_algo2.fill.fore_color.rgb = CARD_BG
    c_algo2.line.color.rgb = BORDER_COL
    tf_a2 = c_algo2.text_frame
    tf_a2.word_wrap = True
    tf_a2.margin_left = tf_a2.margin_top = Inches(0.2)

    p = tf_a2.paragraphs[0]
    p.text = "MULTI-OBJECTIVE SCORING FORMULATION"
    p.font.name = "Verdana"
    p.font.size = Pt(10)
    p.font.bold = True
    p.font.color.rgb = HEADER_BLUE

    p_body2 = tf_a2.add_paragraph()
    p_body2.text = (
        "The objective score S for each legal layout is computed as:\n\n"
        "  S = w_1 • S_walkway + w_2 • S_wall + w_3 • S_window + w_4 • S_center\n\n"
        "Where:\n"
        "• S_walkway (+30 pts): Continuous unobstructed path from door to room center (BFS verification).\n"
        "• S_wall (+10 pts): Flush contact with perimeter walls for heavy items (wardrobes, beds).\n"
        "• S_window (+15 pts): Proximity of study desks to natural light sources.\n"
        "• S_center (+0 to 20 pts): Ratio of unblocked area in central 40% of room footprint.\n"
        "• Hard Filters (Score = 0 / Discard): Bounding overlaps, wall penetrations, obstructed door arcs."
    )
    p_body2.font.name = "Verdana"
    p_body2.font.size = Pt(9)
    p_body2.font.color.rgb = TEXT_DARK
    p_body2.space_before = Pt(5)

    # =========================================================================
    # SLIDE 15: Results and Discussion
    # =========================================================================
    s15 = setup_slide("Results and Discussion (if any)")
    box15 = s15.shapes.add_textbox(Inches(0.95), Inches(1.18), Inches(8.6), Inches(5.6))
    tf15 = box15.text_frame
    tf15.word_wrap = True

    results = [
        ("Zero-Collision Spatial Optimization Verified: ", "Grid optimizer tested across multiple room geometries (e.g. 4.2m x 3.5m demo bedroom). Generates valid non-overlapping arrangements adhering to corner wardrobe constraints and window proximity within 180 ms execution time."),
        ("Walkway Clearance Enforcement: ", "BFS corridor pathfinding reliably discards illegal arrangements that choke movement channels below 0.70m, ensuring habitable and practical living space."),
        ("Camera Ingestion & Mobile Video Streaming: ", "Successfully integrated HTML5 MediaRecorder on both desktop and mobile browsers over Wi-Fi. Supports WebM and MP4 codecs with automatic bitrate and 90-second safety cutoff."),
        ("Robust Backend Job Pipeline: ", "FastAPI asynchronous endpoints receive multipart video payloads (tested up to 150 MB), track jobs with SQLite persistence, and return live status to the frontend client."),
        ("Unit Test Suite & Code Quality: ", "Automated unit test suite (`tests/test_optimizer.py`) passed 100% of spatial test cases without regression.")
    ]
    for i, (head, body) in enumerate(results):
        p = tf15.paragraphs[0] if i == 0 else tf15.add_paragraph()
        p.space_before = Pt(13)
        r1 = p.add_run()
        r1.text = "• " + head
        r1.font.name = "Verdana"
        r1.font.bold = True
        r1.font.size = Pt(11.5)
        r1.font.color.rgb = NAVY_BANNER
        r2 = p.add_run()
        r2.text = body
        r2.font.name = "Verdana"
        r2.font.size = Pt(10.5)
        r2.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 16: Conclusion
    # =========================================================================
    s16 = setup_slide("Conclusion")
    c_concl1 = s16.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.95), Inches(1.25), Inches(4.15), Inches(5.5))
    c_concl1.fill.solid()
    c_concl1.fill.fore_color.rgb = CARD_BG
    c_concl1.line.color.rgb = BORDER_COL
    tf_c1 = c_concl1.text_frame
    tf_c1.word_wrap = True
    tf_c1.margin_left = tf_c1.margin_top = Inches(0.2)

    p = tf_c1.paragraphs[0]
    p.text = "PROJECT SUMMARY & ACHIEVEMENTS"
    p.font.name = "Verdana"
    p.font.size = Pt(11)
    p.font.bold = True
    p.font.color.rgb = HEADER_BLUE

    p_body = tf_c1.add_paragraph()
    p_body.text = (
        "• SpaceCraft demonstrates an end-to-end prototype uniting mobile video capture, automated spatial constraint solving, and interactive visualization.\n\n"
        "• Successfully decoupled spatial optimization from proprietary desktop CAD, allowing users to rapidly evaluate room configurations.\n\n"
        "• Proved that multi-objective heuristic grid search with BFS walkway verification provides mathematically sound, ergonomically validated room layouts in under a second."
    )
    p_body.font.name = "Verdana"
    p_body.font.size = Pt(10)
    p_body.font.color.rgb = TEXT_DARK
    p_body.space_before = Pt(8)

    c_concl2 = s16.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(5.3), Inches(1.25), Inches(4.15), Inches(5.5))
    c_concl2.fill.solid()
    c_concl2.fill.fore_color.rgb = CARD_BG
    c_concl2.line.color.rgb = BORDER_COL
    tf_c2 = c_concl2.text_frame
    tf_c2.word_wrap = True
    tf_c2.margin_left = tf_c2.margin_top = Inches(0.2)

    p = tf_c2.paragraphs[0]
    p.text = "NEXT CONSTRUCTION PHASES (FUTURE WORK)"
    p.font.name = "Verdana"
    p.font.size = Pt(11)
    p.font.bold = True
    p.font.color.rgb = HEADER_BLUE

    p_body2 = tf_c2.add_paragraph()
    p_body2.text = (
        "• Background Reconstruction Worker: Automate COLMAP Structure-from-Motion execution via asynchronous background task worker.\n\n"
        "• 3D WebGL Mesh Viewer: Implement Three.js viewport rendering textured .glb room meshes with 3D furniture models positioned at optimized coordinates.\n\n"
        "• Natural Language Intent: Integrate LLM-assisted preference parsing to convert sentences (e.g., 'keep space for morning yoga') into optimization weights.\n\n"
        "• Automated Opening Detection: Detect door and window voids automatically from point cloud density gaps."
    )
    p_body2.font.name = "Verdana"
    p_body2.font.size = Pt(10)
    p_body2.font.color.rgb = TEXT_DARK
    p_body2.space_before = Pt(8)

    # =========================================================================
    # SLIDE 17: References — Part 1 (Papers 1 to 8)
    # =========================================================================
    s17 = setup_slide("References (IEEE Format — Part 1)")
    box17 = s17.shapes.add_textbox(Inches(0.95), Inches(1.18), Inches(8.6), Inches(5.6))
    tf17 = box17.text_frame
    tf17.word_wrap = True

    refs1 = [
        "[1] J. L. Schönberger and J. M. Frahm, \"Structure-from-Motion Revisited,\" in Proc. IEEE Conf. Comput. Vis. Pattern Recognit. (CVPR), Las Vegas, NV, USA, 2016, pp. 4104–4113.",
        "[2] J. L. Schönberger, E. Zheng, M. Pollefeys, and J. M. Frahm, \"Pixelwise View Selection for Unstructured Multi-View Stereo,\" in Proc. Eur. Conf. Comput. Vis. (ECCV), Amsterdam, Netherlands, 2016, pp. 501–518.",
        "[3] P. Merrell, E. Schkufza, Z. Li, M. Agrawala, and V. Koltun, \"Interactive Furniture Layout Using Interior Design Guidelines,\" ACM Trans. Graph. (SIGGRAPH), vol. 30, no. 4, pp. 87:1–87:10, July 2011.",
        "[4] L. F. Yu, S. K. Yeung, C. K. Tang, D. Terzopoulos, T. F. Chan, and S. Osher, \"Make It Home: Automatic Optimization of Furniture Arrangement,\" ACM Trans. Graph. (SIGGRAPH), vol. 30, no. 4, pp. 86:1–86:12, July 2011.",
        "[5] R. B. Rusu, Z. C. Marton, N. Blodow, M. Dolha, and M. Beetz, \"Towards 3D Point Cloud Based Object Maps for Household Environments,\" Robot. Auton. Syst., vol. 56, no. 11, pp. 927–941, Nov. 2008.",
        "[6] M. Kazhdan and H. Hoppe, \"Screened Poisson Surface Reconstruction,\" ACM Trans. Graph. (TOG), vol. 32, no. 3, pp. 29:1–29:13, June 2013.",
        "[7] Q.-Y. Zhou, J. Park, and V. Koltun, \"Open3D: A Modern Library for 3D Data Processing,\" arXiv preprint arXiv:1801.09847, 2018.",
        "[8] S. Izadi et al., \"KinectFusion: Real-time 3D Reconstruction and Interaction Using a Moving Depth Camera,\" in Proc. 24th Annu. ACM Symp. User Interface Softw. Technol. (UIST), Santa Barbara, CA, USA, 2011, pp. 559–568."
    ]
    for i, ref in enumerate(refs1):
        p = tf17.paragraphs[0] if i == 0 else tf17.add_paragraph()
        p.space_before = Pt(4)
        p.text = ref
        p.font.name = "Verdana"
        p.font.size = Pt(8.5)
        p.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 18: References — Part 2 (Papers 9 to 16)
    # =========================================================================
    s18 = setup_slide("References (IEEE Format — Part 2)")
    box18 = s18.shapes.add_textbox(Inches(0.95), Inches(1.18), Inches(8.6), Inches(5.6))
    tf18 = box18.text_frame
    tf18.word_wrap = True

    refs2 = [
        "[9] C. Zou, A. Colburn, Q. Shan, and D. Hoiem, \"LayoutNet: Reconstructing the 3D Room Layout from a Single RGB Image,\" in Proc. IEEE Conf. Comput. Vis. Pattern Recognit. (CVPR), Salt Lake City, UT, USA, 2018, pp. 2051–2059.",
        "[10] S. Song, S. P. Lichtenberg, and J. Xiao, \"SUN RGB-D: A RGB-D Scene Understanding Benchmark Suite,\" in Proc. IEEE Conf. Comput. Vis. Pattern Recognit. (CVPR), Boston, MA, USA, 2015, pp. 567–576.",
        "[11] M. Billinghurst, A. Clark, and S. Lee, \"A Survey of Augmented Reality,\" Found. Trends Hum.-Comput. Interact., vol. 8, no. 2–3, pp. 73–272, Mar. 2015.",
        "[12] R. Mur-Artal and J. D. Tardós, \"ORB-SLAM2: An Open-Source SLAM System for Monocular, Stereo, and RGB-D Cameras,\" IEEE Trans. Robot., vol. 33, no. 5, pp. 1255–1262, Oct. 2017.",
        "[13] M. A. Fischler and R. C. Bolles, \"Random Sample Consensus: A Paradigm for Model Fitting with Applications to Image Analysis and Automated Cartography,\" Commun. ACM, vol. 24, no. 6, pp. 381–395, June 1981.",
        "[14] P. E. Hart, N. J. Nilsson, and B. Raphael, \"A Formal Basis for the Heuristic Determination of Minimum Cost Paths,\" IEEE Trans. Syst. Sci. Cybern., vol. 4, no. 2, pp. 100–107, July 1968.",
        "[15] J. Pan, S. Chitta, and D. Manocha, \"FCL: A General Purpose Library for Collision and Proximity Queries,\" in Proc. IEEE Int. Conf. Robot. Autom. (ICRA), Saint Paul, MN, USA, 2012, pp. 3859–3866.",
        "[16] R. Cabral and Y. Furukawa, \"Piecewise Planar and Non-Planar Stereo for 3D Reconstruction,\" IEEE Trans. Pattern Anal. Mach. Intell., vol. 36, no. 3, pp. 543–557, Mar. 2014."
    ]
    for i, ref in enumerate(refs2):
        p = tf18.paragraphs[0] if i == 0 else tf18.add_paragraph()
        p.space_before = Pt(4)
        p.text = ref
        p.font.name = "Verdana"
        p.font.size = Pt(8.5)
        p.font.color.rgb = TEXT_DARK

    # =========================================================================
    # SLIDE 19: Thank You Slide (Recreated from template Slide 4)
    # =========================================================================
    s19 = prs.slides.add_slide(layout_blank)
    ty_box = s19.shapes.add_textbox(Inches(0.83), Inches(2.83), Inches(8.33), Inches(1.83))
    ty_tf = ty_box.text_frame
    ty_p = ty_tf.paragraphs[0]
    ty_p.text = "Thank You"
    ty_p.font.name = "Verdana"
    ty_p.font.size = Pt(44)
    ty_p.font.bold = True
    ty_p.font.color.rgb = RGBColor(51, 153, 204) # Exact cyan/blue from template
    ty_p.alignment = PP_ALIGN.CENTER

    prs.save(output_path)
    print(f"Official template presentation saved successfully to {output_path} with {len(prs.slides)} slides.")

if __name__ == "__main__":
    build_presentation()
