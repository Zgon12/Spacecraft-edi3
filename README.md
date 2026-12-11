# SpaceCraft 2.0

**Personalized Multi-Objective Spatial Optimization with Accessibility and Ergonomic Intelligence**

An Engineering Design and Innovation research prototype from VIT Pune. Enter room dimensions, add furniture, and compare layouts with different movement clearances and profile weights. The optimizer returns up to three distinct feasible layouts per search. Inspect computed access routes, clearance, and functional zones before applying a layout to the 2D editor or 3D viewer.

The app supports standalone rooms and 1, 2, or 3 BHK home projects. Each preset starts with the selected number of bedrooms, a living room, and a kitchen. Add other rooms as needed. Each room has its own floor plan, furniture inventory, optimizer, and 3D view. The project's room list does not infer the apartment's room-to-room arrangement.

### Model your room from a video

1. Choose **Capture a room**, or open a room slot in a home project. Use your phone camera on HTTPS or upload a compatible MP4 or WebM.
2. Start in the middle of a rectangular room, facing the center of a wall. Hold the camera at roughly 1.4 m and turn slowly all the way around with the floor in view. Choose the lens used to record the clip.
3. Select **Detect walls and furniture**. SpaceCraft calls the first wall North and uses the camera's turn to assign the other walls. Review the detected surfaces, furniture, and estimated dimensions. Select **Use measured dimensions** when you have measurements or the scan cannot estimate the scale.
4. Build the 3D room. Detected furniture is added to the inventory and placed on the floor plan using the estimated pose or a nearby feasible pose. Pieces that cannot fit remain in the inventory as unplaced. Review estimated positions and sizes in the editor. For individual surfaces, **Use current frame** still lets you mark four corners manually.

In the 2D plan and 3D viewer, **Opening clearance** shows the edges and movement of room doors, wardrobe doors, and drawers. Red indicates an obstruction. Add any room doors when reviewing the scan. Layout suggestions reserve an inward room door swing and 45 cm of standing space beyond the wardrobe swing or drawer extension. New scans favor beds with the headboard at a wall and space along one side. Use **Arrange furniture** in the 3D view to rearrange a saved room.

Use **Try sample video** to open the slower 360-degree bedroom clip with preset estimated dimensions and lens. The video was rendered from Greg Zaal’s CC0 [Hotel Room panorama](https://polyhaven.com/a/hotel_room). The earlier clip is from the [Cayley Interior panorama](https://polyhaven.com/a/cayley_interior).

The first automatic scan downloads the SegFormer ADE20K model for on-device inference. SpaceCraft saves the resulting JPEG textures and furniture data. The raw video stays on the device. Unseen areas may lack textures, and dimensions inferred with an assumed camera height are approximate. See [RESEARCH.md](RESEARCH.md) for the capture method and limitations.

## Install and run on Windows

Run these commands in PowerShell from the folder containing this README. Use Python 3.10 or later and Node.js 24. To confirm the active Python, run `python --version`.

**Terminal 1 — API**

~~~powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r services/api/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --app-dir services/api --host 127.0.0.1 --port 8000
~~~

**Terminal 2 — React**

~~~powershell
Set-Location apps/web
npm.cmd ci
npm.cmd run dev
~~~

Open [SpaceCraft](http://localhost:5173) and select **Load demo bedroom** or **Enter room by hand**. API documentation is available at [FastAPI Swagger UI](http://127.0.0.1:8000/docs). Room data and applied layouts use the local SQLite database under `data`.

The **Optimization settings** panel supports fixed furniture that already has a position in the plan. Rectangular fixed obstacles can be supplied in `POST /rooms` as an `obstacles` array, with `x_m`, `y_m`, `width_m`, and `depth_m` in metres. Select **Compare all searches** for a common-score comparison. A single run uses a default seed of 42 and a cap of 150 complete evaluations per algorithm. Both values are editable in the advanced settings and available through the API.

## Tests and production build

Run from the repository root:

~~~powershell
.\.venv\Scripts\python.exe -m pip install httpx
.\.venv\Scripts\python.exe -m unittest discover -v
Set-Location apps/web
npm.cmd exec -- tsc --noEmit
npm.cmd run build
~~~

## Reproduce the benchmark

Return to the repository root. Matplotlib is used only for the figure.

~~~powershell
.\.venv\Scripts\python.exe -m pip install matplotlib
.\.venv\Scripts\python.exe benchmark.py --budget 150 --seeds 7 19 42 71 103 --output benchmarks
~~~

Use `--no-plot` to export the CSV and JSON without Matplotlib. The repository includes [per-run CSV](benchmarks/runs.csv), [aggregate and per-room CSV](benchmarks/summary.csv), [full JSON with poses and convergence](benchmarks/results.json), and the [benchmark figure](benchmarks/summary.png).

## Project layout

| Path | Purpose |
| --- | --- |
| `apps/web` | React, TypeScript, Konva 2D editor and research overlays, Three.js viewer |
| `services/api` | FastAPI, SQLite persistence, baseline and proposed solvers |
| `services/reconstruct` | Offline illustrative room asset generator |
| `packages/shared` | Example room and furniture data |
| `tests` | Geometry, optimizer, benchmark and API regressions |
| `data` | Local database, scan jobs and bundled demo assets |

For video capture, see the [capture guide](docs/CAPTURE-GUIDE.md) and [camera upload checks](docs/STEP-1-CAMERA-TEST.md).
