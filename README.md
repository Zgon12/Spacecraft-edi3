# SpaceCraft 2.0

**Personalized Multi-Objective Spatial Optimization with Accessibility and Ergonomic Intelligence**

An Engineering Design and Innovation research prototype from VIT Pune. Enter room dimensions, add furniture, and compare layouts with different movement clearances and profile weights. The optimizer returns up to three distinct feasible layouts per search. Inspect computed access routes, clearance, and functional zones before applying a layout to the 2D editor or 3D viewer.

The app supports standalone rooms and 1, 2, or 3 BHK home projects. Each preset starts with the selected number of bedrooms, a living room, and a kitchen. Add other rooms as needed. Each room has its own floor plan, furniture inventory, optimizer, and 3D view. The project's room list does not infer the apartment's room-to-room arrangement.

### Model your room from a video

1. Choose **Capture a room**, or open a room slot from a home project. Select **Use phone camera** on an HTTPS page, or select **Upload video** to open a compatible MP4 or WebM file.
2. Pause the video on a frame showing a floor or wall. Select that surface and click **Use current frame**. Mark the four corners clockwise from top left, then save the surface. Repeat for other sides or use a different video.
3. Enter the measured length, width, ceiling height, and any door or window openings. Open the 3D model to inspect the reconstructed rectangular shell and its video textures. Add furniture to plan layouts.
4. On an existing room's 3D page, choose **Add room footage** to add or replace surfaces while keeping the room's floor plan and furniture.

The browser corrects perspective on each marked image and submits the resulting JPEG. The raw video stays on the device. The model uses supplied measurements, with approximate door and window heights, and does not infer geometry, existing furniture, or adjacency from video. Camera permissions and supported codecs depend on the device and browser. See [RESEARCH.md](RESEARCH.md) for methods and limitations.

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
