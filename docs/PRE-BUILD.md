# SpaceCraft — Beginner Build Plan (Approach 3: Video to 3D Mesh)

**Decision locked:** the semester product is the full video-to-3D-mesh path. This document is the order of work and the explanation of every process. A beginner follows the phases in order. Do not start with COLMAP.

**Official brief (still the product):** users supply a room (here: a walkthrough video), furniture pictures or dimensions, and preferences (corner, walkways). The system proposes arrangements that use space well and stay usable.

**One sentence a beginner can repeat:** Video becomes frames, frames become a 3D point cloud and mesh, the mesh becomes a flat floor plan in meters, furniture boxes are placed on that plan by rules, then the same boxes are drawn back on the 3D model.

---

## 0. How to use this plan

Work in this order only:

1. Make a room by typing length and width (manual). Place furniture by hand on a 2D drawing.
2. Make the computer place the furniture using rules (optimizer).
3. Add preference buttons ("wardrobe in a corner", "keep a walking path").
4. Add video upload and 3D reconstruction.
5. Turn the 3D result into the same floor plan the optimizer already understands.
6. Show furniture on the 3D mesh. Keep one finished example saved so demo day cannot fail.

If step 4 breaks, steps 1–3 still demo the official SpaceCraft idea.

**Machine this plan assumes (your PC is Windows):**

- Windows 10/11
- Python 3.11
- Node.js 20 (for the web page)
- FFmpeg (cuts video into pictures)
- COLMAP (builds the 3D model)
- A saved "golden room" (one video you already turned into a mesh before the exam)

**GPU rule (read this once):**

- NVIDIA graphics card: you can build a dense, pretty mesh (the impressive one).
- No NVIDIA card: COLMAP can still build a sparse 3D cloud on CPU. The mesh will look thinner. You still complete scale + floor plan + furniture. For the pretty mesh, borrow a lab PC with NVIDIA once, or run the dense step there and copy the files back. Do not block the rest of the project on the dense mesh.

---

## 1. What the finished app does (user story)

1. User records a slow video of one room (about 45–90 seconds).
2. User uploads the video and types one real measurement (example: "this wall is 4.2 m" or "door height is 2.1 m").
3. The server works in the background and shows progress: frames, 3D points, mesh.
4. User sees a 3D model they can rotate.
5. User sees a 2D floor plan. They fix walls or the door if the computer guessed wrong.
6. User adds furniture: name, width, depth, height in centimeters. A photo is optional and is only a picture in the list.
7. User sets preferences with buttons, and optionally a sentence ("keep the middle open").
8. User clicks Optimize. The app shows up to 3 layouts with scores.
9. User picks one, drags a piece if they want, and exports a picture for the report.

---

## 2. The whole pipeline (what happens to the data)

```mermaid
flowchart TD
  video[Phone video file]
  frames[Picture frames]
  sparse[Sparse 3D points and camera poses]
  dense[Dense point cloud]
  mesh[Triangle mesh]
  clean[Aligned and scaled room]
  plan[Floor polygon plus door and windows]
  rules[Furniture list plus preferences]
  layouts[Top layouts]
  view[2D plan and 3D viewer]
  video --> frames --> sparse --> dense --> mesh --> clean --> plan
  plan --> rules --> layouts --> view
  mesh --> view
```

Each box is one process. Later sections say what the box means, which program does it, what files come out, and how a beginner checks that it worked.

---

## 3. Words a beginner needs

- **Frame:** one picture taken from the video.
- **Feature:** a small visual corner the computer can recognize again in the next picture (a door edge, a poster corner). Blank white walls have few features. That is why reconstruction fails in empty white rooms.
- **Match:** the same feature seen in two frames.
- **Camera pose:** where the phone was and which way it pointed for that frame.
- **Sparse cloud:** a few thousand 3D dots. Enough to see the room shape. Fast, works on CPU.
- **Dense cloud:** millions of dots. Looks like a solid scan. Needs NVIDIA CUDA in COLMAP's patch-match step.
- **Mesh:** dots connected into triangles so the room has a surface you can light and spin.
- **Scale:** the computer's first 3D model has no meters. A doorway might be "1.0 unit". You tell it one real length so units become meters.
- **Floor plan:** the room seen from above: a polygon, plus door and windows. The furniture optimizer uses this, not the raw mesh.
- **Pose of a furniture piece:** position (x, y) of its center on the floor, plus rotation 0° or 90°.
- **Hard rule:** if broken, the layout is illegal (overlap, outside the room, wardrobe not in the corner you demanded).
- **Soft score:** higher is better (more organized, walking path, desk nearer the window). Illegal layouts are thrown away before scoring.
- **Golden demo:** a reconstruction you finished earlier and saved. On exam day you load it. You do not reconstruct a new video live.

---

## 4. Repository a beginner will create

```
spacecraft-edi3/
  README.md
  docs/
    PRE-BUILD.md
    CAPTURE-GUIDE.md
    VIVA-SCRIPT.md
  apps/web/                      # pages the user clicks
  services/api/                  # FastAPI: rooms, furniture, jobs, optimize
  services/reconstruct/          # scripts that call ffmpeg, COLMAP, Open3D
  packages/shared/               # JSON shapes both sides agree on
  data/
    uploads/                     # videos (gitignored)
    jobs/                        # one folder per reconstruction
    golden-room/                 # committed small demo: floorplan.json + a downsized mesh
  tests/
```

Do not commit large videos or full dense clouds to Git. Commit the golden floor plan JSON and a small preview mesh only if the file is under about 20 MB. Otherwise keep the golden mesh on a USB / Drive and document the path.

---

## 5. Tech stack (and why a beginner uses it)

- **Web UI:** React + Vite + TypeScript. Pages are separate from the math.
- **2D plan:** React Konva. Draw walls and rectangles. Drag and rotate furniture.
- **3D view:** Three.js. Load a `.glb` or `.ply` and orbit it.
- **API:** Python FastAPI. One language for reconstruction, cleanup, and placement.
- **Database:** SQLite file `data/spacecraft.db`. No server install.
- **Jobs:** a simple folder queue is enough. One reconstruction at a time. Status written to `job.json` (`queued`, `frames`, `sparse`, `dense`, `mesh`, `floorplan`, `done`, `failed` + error text). A beginner can open the folder and see progress. Add Celery only if the simple queue is finished and you still have time.
- **Video frames:** FFmpeg.
- **3D rebuild:** COLMAP command line (not the GUI only). The GUI is for learning; the app must call the same commands.
- **Cleanup and floor:** Open3D in Python.
- **Preferences:** buttons first. Optional Gemini or OpenAI call second, and only if it returns JSON you validate. If the key is missing, buttons still work.
- **Optimizer:** your own grid search in Python (explained below). Do not start with a research solver.

---

## 6. Phase 0 — Install and prove each tool (about 3 days)

A beginner does not install everything and hope. Each tool must print a success line.

1. Install Python 3.11 from python.org. Check `python --version`.
2. Install Node 20. Check `node --version`.
3. Install FFmpeg. Check `ffmpeg -version`.
4. Install COLMAP Windows binary from the official COLMAP site. Check `colmap -h` in a terminal. Add its folder to PATH.
5. Create a virtualenv in `services/api` and install: `fastapi`, `uvicorn`, `open3d`, `numpy`, `pydantic`, `python-multipart`.
6. Create `apps/web` with Vite React TypeScript. Install `konva`, `react-konva`, `three`.
7. Put a 10-second test video in `data/uploads/test.mp4`.
8. Run the frame command in section 9.2. You must see image files in a folder.
9. Run COLMAP on that tiny video only after the manual room app exists (Phase 3). Installation check in Phase 0 is only `colmap -h`.

**Team split if you are 4 people:**

- Person A: web pages (upload, forms, 2D canvas).
- Person B: FastAPI and SQLite.
- Person C: optimizer and scores (pure Python, no 3D yet).
- Person D: FFmpeg + COLMAP + Open3D, after Phase 2 is demoable.

Person D must not be the only one who understands the floor-plan JSON. Everyone uses the same example file in `packages/shared`.

---

## 7. Phase 1 — Manual room and furniture (week 1–2)

Build this before any 3D. It is the fallback and the contract for later phases.

### 7.1 Room JSON (the only shape the optimizer accepts)

```json
{
  "id": "room-1",
  "unit": "m",
  "floor": [[0, 0], [4.2, 0], [4.2, 3.5], [0, 3.5]],
  "doors": [{ "id": "d1", "wall": "south", "center": [1.0, 0], "width": 0.9 }],
  "windows": [{ "id": "w1", "wall": "north", "center": [2.1, 3.5], "width": 1.2 }],
  "obstacles": []
}
```

`floor` is a list of corners in meters, clockwise, seen from above. For the first version the room is a rectangle only: four corners.

### 7.2 Furniture JSON

```json
{
  "id": "wardrobe-1",
  "name": "Wardrobe",
  "type": "wardrobe",
  "width_m": 1.2,
  "depth_m": 0.6,
  "height_m": 2.1,
  "rotations": [0, 90]
}
```

Width is along X when rotation is 0. Depth is along Y. Height is stored for the 3D view only. The 2D optimizer uses width and depth.

### 7.3 Screens

- Home: "New room".
- Room setup: two number boxes, length and width. Button "Create rectangle".
- Furniture: form with name, type dropdown, three sizes. List of items.
- Plan page: draw the rectangle. Draw each item as a labeled box. User can drag. If a box crosses a wall, color it red. Saving writes `x_m`, `y_m`, `rotation_deg`.

### 7.4 Beginner check

Create a 4 m by 3.5 m room, add a 2 m by 1.6 m bed, drag it inside. Refresh the page. The bed is still there. That means SQLite works.

---

## 8. Phase 2 — Optimizer a beginner can explain in the viva (week 2–5)

### 8.1 Idea without math jargon

The floor is graph paper. Each square is 10 cm. A wardrobe occupies a set of squares. You try legal positions. You keep the arrangements with the best score.

### 8.2 Steps the code must follow

1. Read room polygon, doors, windows, furniture, preferences.
2. Build a grid. Cell size `0.1` m. Mark cells outside the polygon as blocked. Mark a margin of 5 cm inside walls as blocked so furniture does not touch plaster.
3. Mark door swing: a quarter-circle or a simple rectangle in front of the door, 0.8 m deep, as blocked. People must open the door.
4. Sort furniture: largest area first. A constrained item (must be in a corner) is sorted even earlier.
5. For each item, list candidate poses:
   - Rotation 0 and 90 only.
   - Slide the item along walls in steps of 10 cm, and also a few spots in the middle of the room for tables.
   - Throw away any pose whose cells are blocked or already used by a previous item.
   - If the preference says "north-east corner", keep only poses whose corner cell is within 30 cm of that room corner.
6. Search: take the first item, try its best candidates (up to 30). For each, try the next item. This is nested loops with a limit so it finishes in a few seconds. Stop after you have 3 complete layouts, but keep searching a capped budget (example: 2000 complete attempts) so you can pick the best 3 by score.
7. If an item has zero legal poses, return a failure report: which item, which rule blocked it. Do not crash.
8. Score each complete layout (section 8.3). Return the top 3.

### 8.3 Score (explain this on a slide)

All weights are numbers you can change in one file `scoring.py`.

- **Walkway:** from door cell to the center of the room, a path of free cells at least 0.7 m wide. If the path exists, add 30 points. If not, the layout is illegal (hard rule), not merely low score.
- **Wall alignment:** if a wardrobe or bed touches a wall, add 10 points. Floating wardrobes look wrong.
- **Window:** if type is `desk` and it sits on the window wall, add 15 points.
- **Corner obeyed:** already a hard filter when the user asked for it.
- **Open middle:** count free cells in the central 40% of the room. More free cells, more points (up to 20).
- **No overlap and inside room:** hard rules, already enforced.

Show the user: total score, and a checklist (path ok, corner ok, desk by window).

### 8.4 Preference buttons (do these before any AI language model)

- Wardrobe: northeast corner / northwest / southeast / southwest / any wall.
- Bed: not in front of the door.
- Desk: near window.
- Global: keep walking path from door.

Each button writes a small JSON rule. The optimizer reads rules. It does not read English yet.

### 8.5 Optional language model (only after buttons work)

Send the room summary and the user's sentence to the model. Demand JSON only. Validate with Pydantic. If a field is wrong, ignore the sentence and show "using your selected buttons". Never let the model invent a furniture size.

### 8.6 Beginner check

Room 4.2 by 3.5. Door on the south wall. Window on the north wall. Items: wardrobe 1.2 by 0.6, bed 2.0 by 1.6, desk 1.2 by 0.6. Preference: wardrobe in a corner, desk near window, keep path. You get at least 2 layouts. None overlap. The path from the door is clear. You can explain the score with the checklist.

---

## 9. Phase 3 — Video to 3D mesh (week 4–10, in parallel after Phase 2 has one good layout)

See also [CAPTURE-GUIDE.md](./CAPTURE-GUIDE.md) for the filming checklist only.

### 9.1 How the user must film (put this in the app as a checklist)

- Lights on. Open curtains. Avoid sunset glare.
- Move slowly. About one step per second.
- Point at walls and corners, not only the floor.
- Overlap: each moment of video should still see something from the previous moment.
- Include the floor and the tops of walls if you can, without jumping the camera.
- One room only. Close the door so the hallway is not in the model.
- Put a tape measure or a known object in frame if you will click two points later. Also type the number (example 4.20 m).
- 45–90 seconds is enough. A 10-minute video will be slow and will not be better.
- Failure looks like: spinning too fast, dark video, a room with only plain white walls and no furniture edges.

### 9.2 Process A — frames

**What:** video file to JPG images.

**Why:** COLMAP reads images, not the video container.

**Command shape a beginner runs first by hand:**

```text
ffmpeg -i room.mp4 -vf fps=2 -q:v 2 frames/frame_%04d.jpg
```

`fps=2` means 2 pictures per second. A 60-second video becomes about 120 images. More images are slower. Fewer than about 40 images often fail.

**Done when:** the folder has many JPGs and you can flip through them and see the room move slightly each time.

### 9.3 Process B — sparse reconstruction

**What:** find features, match them across neighboring frames, estimate camera motion, produce a sparse point cloud.

**Why:** this is the skeleton. If this fails, dense mesh will fail. Fix filming or frame rate here.

**COLMAP commands in order (database is a file COLMAP creates):**

```text
colmap feature_extractor --database_path db.db --image_path frames --ImageReader.single_camera 1
colmap sequential_matcher --database_path db.db
colmap mapper --database_path db.db --image_path frames --output_path sparse
```

Use `sequential_matcher` because the pictures come from a video in order. `exhaustive_matcher` compares every image to every image and is much slower.

`single_camera 1` means "this is one phone", which is true.

**Done when:** `sparse/0/` exists and contains `cameras.bin`, `images.bin`, `points3D.bin`. Open the COLMAP GUI once, load the model, and see a rough room. If `sparse/0` is missing, the video did not have enough overlap. Refilm. Do not continue.

**Beginner debug:**

- "No camera registered": too few matches. Use `fps=3`, move slower, add posters or furniture edges in the room.
- Two disconnected chunks: you turned a corner too fast. Refilm that corner slowly.

### 9.4 Process C — dense cloud (impressive mesh; NVIDIA)

**What:** for every pixel that can be matched, estimate depth, then fuse depths into one dense cloud.

**Why:** the sparse cloud looks like confetti. The dense cloud looks like a scan.

**Needs:** COLMAP built with CUDA and an NVIDIA driver. If `colmap patch_match_stereo -h` fails or says no CUDA, skip to process C-cpu.

```text
colmap image_undistorter --image_path frames --input_path sparse/0 --output_path dense
colmap patch_match_stereo --workspace_path dense
colmap stereo_fusion --workspace_path dense --output_path dense/fused.ply
```

**Done when:** `dense/fused.ply` exists and is large (often hundreds of MB). Open it in MeshLab or the Three.js viewer. You should recognize the room.

**Time expectation to tell the examiner:** sparse may take 5–20 minutes; dense may take 20–90 minutes on a laptop GPU. That is why demo day loads a finished job.

### 9.5 Process C-cpu — no NVIDIA

Skip patch match. Use the sparse cloud as the "model" the user can orbit (it looks sparse, so say so in the UI: "Sparse model — dense mesh needs an NVIDIA PC"). Continue to scale and floor plan using the sparse points. Still build one dense golden mesh on a lab GPU for the impressive screenshot.

### 9.6 Process D — mesh surface

**What:** turn the fused point cloud into triangles.

**Why:** a viewer and screenshots look solid. The optimizer still does not use the triangles directly.

**How:** Python Open3D:

- Read `fused.ply`.
- Remove statistical outliers (points that float in the air).
- Estimate normals.
- Poisson surface reconstruction or ball pivoting.
- Save `mesh.ply` and also `mesh.glb` for Three.js.

**Done when:** the file opens and the floor is a surface, not a fog of points. Holes in the ceiling are acceptable.

### 9.7 What the web app does around these commands

- `POST /jobs` with the video file and the known length in meters. Returns `job_id`.
- Server saves `data/jobs/{id}/input.mp4` and writes `status: queued`.
- A worker loop (a Python process you start with the API) picks the queued job and runs A → B → C → D. After each step it updates `status`.
- `GET /jobs/{id}` returns status and, when ready, URLs for `mesh.glb` and later `floorplan.json`.
- The page polls every 3 seconds and shows the status word in plain language ("Finding cameras…", "Building dense scan…").
- On failure, show the last 30 lines of `log.txt`. Do not show a blank spinner.

**Beginner rule:** run the commands by hand on one video until `mesh.glb` looks right. Only then wrap those same commands in Python `subprocess`. If you automate first, you will not know which step failed.

---

## 10. Phase 4 — Mesh to floor plan (week 8–12)

This is the step most teams underestimate. A pretty mesh cannot place a wardrobe until it becomes the Room JSON from section 7.1.

### 10.1 Clean and upright

**What:** rotate the model so the floor is horizontal and Z is up (or Y is up — pick one and never mix; this plan uses **Z up**, floor on Z = 0).

**How a beginner does it in Open3D:**

- The floor is the biggest near-horizontal plane (many points with similar "up" direction).
- Use plane segmentation (RANSAC) to find that plane.
- Rotate the cloud so the plane normal points to +Z.
- Move the cloud so the floor sits at Z = 0.
- Cut away points more than about 0.15 m below the floor (noise) and optionally cut the ceiling above 2.6 m if it confuses the walls.

**Done when:** looking from the side, the floor is a flat line, not a slope.

### 10.2 Scale to meters

**What:** multiply every coordinate by one number `scale`.

**How:** the user already typed a real distance. Simplest reliable method for beginners:

- On the 2D top view, user clicks two points that match the measurement they typed (two ends of a wall, or floor and top of the door if you use height).
- `scale = real_meters / distance_between_clicks_in_model_units`
- Multiply all x, y, z by `scale`.
- Save `scale` inside the job so you can audit it.

Automatic scale from a door assumed to be 0.9 m is a later improvement. Do not depend on it for the first demo. A wrong scale makes every furniture piece absurd.

**Done when:** the long wall you measured reads within about 10 cm of the tape in the app.

### 10.3 Floor polygon

**What:** from above, find the room outline.

**Beginner algorithm (rectangle rooms first):**

- Keep points with Z between 0.05 m and 0.20 m (a slice just above the floor) or project all wall points to 2D.
- Better wall method: find vertical planes (normals horizontal). Each plane is a wall line in 2D.
- For a rectangular room, expect 4 strong lines. Intersect neighboring lines to get 4 corners.
- If the angles are not close to 90 degrees, snap them to 90 degrees and show the user "we straightened the walls".
- Write the four corners into `floor` in the Room JSON.

**If the automatic rectangle is wrong:** the confirm screen lets the user drag corners. The optimizer uses the edited polygon. The mesh stays as a visual. This edit screen is mandatory.

### 10.4 Doors and windows

Full automatic opening detection is unreliable for a first version.

**Beginner method:** on the 2D plan, user clicks "Add door" and drags a segment on a wall, and the same for a window. Store center and width. Prefill nothing rather than a wrong door.

**Stretch if time:** gaps in a wall plane (missing points along a vertical plane) suggest an opening. Offer them as suggestions the user confirms.

### 10.5 Beginner check

Load the golden mesh. After upright + scale + rectangle, the plan's area is roughly length times width from your tape (within 15%). Drag the door to the real door. Run the Phase 2 optimizer on this plan. Furniture sits inside the scanned room's outline. Then draw those same rectangles in Three.js on the floor of the mesh (x, y from the plan, z = 0, box height = furniture height).

---

## 11. Phase 5 — Preferences, explanations, export, viva (week 10–14)

- Preference buttons from section 8.4 on the scanned plan.
- Optional sentence box.
- Result page: 2D plan, score checklist, short reason per item. Reasons can be templates, not a language model: "Wardrobe is in the northeast corner because you asked for that corner." "Desk is on the window wall."
- Button "Show in 3D" places the same boxes in the mesh viewer.
- Export PNG of the 2D plan for the report.
- Write `docs/VIVA-SCRIPT.md`: a 4-minute click path using the golden job only, plus a 20-second sentence on what live reconstruction would do and how long it takes.

---

## 12. Screens (what to build, in order)

1. **Room size form** — manual fallback.
2. **Furniture form and list.**
3. **2D editor** — drag, red when illegal, save.
4. **Optimize** — button, 3 results, checklist.
5. **Upload video** — file picker, measurement number, checklist from section 9.1, job status.
6. **3D viewer** — orbit mesh, status text.
7. **Confirm plan** — overlay rectangle on top-down snapshot, drag corners, place door and window, type/confirm scale.
8. **Result in 3D** — furniture boxes.

Build 1–4 before 5–8.

---

## 13. API a beginner implements

- `POST /rooms` — manual rectangle.
- `GET /rooms/{id}`
- `POST /rooms/{id}/furniture`
- `POST /rooms/{id}/optimize` — body: furniture ids + preference JSON. Returns 3 layouts or a clear error.
- `POST /jobs` — multipart video + `known_length_m` + `known_length_note`.
- `GET /jobs/{id}` — status, logs tail, links.
- `POST /jobs/{id}/confirm-plan` — user-edited floor, door, window, scale. Creates or updates a Room from the job.
- `GET /jobs/{id}/mesh` — file download for the viewer.

SQLite tables: `rooms`, `furniture`, `layouts`, `jobs`. Store JSON columns for floor and preference documents so a beginner is not designing ten tables.

---

## 14. Week-by-week (14-week version)

If the semester is shorter, cut dense mesh polish and the language model first. Never cut the manual optimizer or the golden demo.

- **Week 1:** install checks, repo, manual room JSON, SQLite, rectangle form.
- **Week 2:** furniture CRUD, 2D draw, drag, wall collision colored red.
- **Week 3:** grid, blocked door cells, hand-test one wardrobe pose list on paper then in code.
- **Week 4:** full optimizer, top 3, score checklist. **Milestone: viva story already works without video.**
- **Week 5:** preference buttons wired to hard filters.
- **Week 6:** film 3 real rooms. One of them must reconstruct. Save it as golden. Practice FFmpeg + sparse COLMAP by hand.
- **Week 7:** wrap sparse pipeline in the job folder and status API.
- **Week 8:** dense + mesh on NVIDIA; Three.js viewer.
- **Week 9:** upright floor, click-to-scale.
- **Week 10:** rectangle extraction + corner edit + door/window click.
- **Week 11:** connect confirmed plan to the existing optimizer. Furniture boxes in 3D.
- **Week 12:** template explanations, PNG export, failure messages.
- **Week 13:** optional language-model JSON, capture guide page, second room test.
- **Week 14:** freeze features. Viva script. Rehearse golden path twice. One slide that admits limits (white walls, processing time, rectangle rooms).

---

## 15. Test plan a beginner can run

- **Unit:** a 1.0 by 1.0 m item in a 1.0 by 1.0 m room has a pose. A 1.2 m item in that room returns "does not fit", not an exception.
- **Unit:** two items cannot occupy the same cells.
- **Unit:** door block cells reject a bed placed on the door.
- **Unit:** scale math: model distance 2.0 and real 4.0 m gives scale 2.0.
- **Manual:** golden video sparse folder `sparse/0` exists.
- **Manual:** after confirm, optimizer on scanned plan matches the checklist from section 8.6.
- **Demo rehearsal:** airplane mode or API key removed — buttons and golden mesh still work.

---

## 16. What to say when something fails

- Sparse model empty: refilm slower, add visual texture, raise fps to 3, do not start dense.
- Dense step has no CUDA: ship sparse plus one lab-PC dense golden mesh.
- Walls wavy: snap to a rectangle and let the user edit. Say this is a deliberate semester limit.
- Optimizer returns nothing: remove one furniture item or one hard corner rule and show the report that names the blocker.
- Language model down: preference buttons are the product; the sentence box is extra.

---

## 17. Limits you should write in the report (honesty helps marks)

- One room, mostly rectangular.
- Furniture is boxes, rotations 0° and 90° only.
- Video reconstruction needs texture, light, and time. It is not instant.
- Dense mesh quality depends on an NVIDIA GPU.
- Doors and windows are confirmed by the user.
- Photos of furniture are not measured automatically. Dimensions are typed.
- The language model does not invent geometry. It only fills preference JSON when enabled.

---

## 18. Success criteria (exam demo)

- Open the golden job: 3D mesh rotates and is recognizably the room.
- Floor plan is in meters and matches a tape measurement within about 10 cm on the measured wall.
- At least 4 furniture pieces with real dimensions.
- At least 2 preferences produce at least 2 different legal layouts.
- Checklist shows path and corner rules.
- One PNG export.
- If you unplug the reconstruction worker, the manual room path still optimizes.

---

## 19. Next steps after reading this doc

1. Follow **Phase 0** installs, then **Phase 1** manual room (do not start COLMAP first).
2. Use `packages/shared/room.example.json` as the shared contract once you create it.
3. Add `docs/VIVA-SCRIPT.md` before the final demo week.
