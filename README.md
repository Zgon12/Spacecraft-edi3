# SpaceCraft — Smart Room Space Optimizer

Semester project: upload a room walkthrough video, build a 3D mesh, derive a floor plan, and optimize furniture layout from dimensions and user preferences.

## Documentation

| File | Purpose |
|------|---------|
| [docs/PRE-BUILD.md](docs/PRE-BUILD.md) | Full beginner build plan (video → mesh → floor plan → optimizer) |
| [docs/CAPTURE-GUIDE.md](docs/CAPTURE-GUIDE.md) | How to film the room video |
| [docs/STEP-1-CAMERA-TEST.md](docs/STEP-1-CAMERA-TEST.md) | Test camera upload (desktop + phone) |

## Build order (important)

1. Manual room + 2D furniture editor + optimizer (**weeks 1–5**)
2. Video upload + COLMAP reconstruction (**weeks 6–10**)
3. Mesh → floor plan + 3D viewer + demo golden room (**weeks 10–14**)

Do **not** start with COLMAP until the manual optimizer works.

## Project layout (planned)

```
apps/web/              # React + Vite UI
services/api/          # FastAPI
services/reconstruct/  # FFmpeg, COLMAP, Open3D scripts
packages/shared/       # Shared JSON types
data/                  # uploads, jobs, golden-room (gitignore large files)
```

Implementation follows [docs/PRE-BUILD.md](docs/PRE-BUILD.md).

## Run the app

Two terminals.

**API** (http://localhost:8000):

```text
cd services\api
.venv\Scripts\activate
uvicorn main:app --reload --port 8000
```

**Web** (http://localhost:5173):

```text
cd apps\web
npm run dev
```

**Step 1 (camera):** Home → **Scan your room** → record → upload → job status page. See [docs/STEP-1-CAMERA-TEST.md](docs/STEP-1-CAMERA-TEST.md) for phone/LAN testing (`VITE_API_URL` in `apps/web/.env.local`).

**Optimizer (manual room):** **Enter room by hand** or **Load demo bedroom** → **Optimize Layout** → **Use this layout** on the 2D plan.

**Tests:**

```text
cd c:\spacecraft-edi3
services\api\.venv\Scripts\python.exe -m unittest tests.test_optimizer
```
