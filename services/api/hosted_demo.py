"""Serve a public, temporary SpaceCraft demo with isolated browser workspaces."""

import asyncio
import os
from contextlib import asynccontextmanager
from pathlib import Path
from secrets import token_urlsafe
from tempfile import TemporaryDirectory

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from database import init_db, request_db_path
from routers import demo_3d, furniture, homes, optimize, rooms

ROOT = Path(__file__).resolve().parents[2]
DIST = Path(os.environ.get("SPACECRAFT_WEB_DIST", ROOT / "apps" / "web" / "dist"))
COOKIE = "spacecraft_demo"
MAX_SESSIONS = 128


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not (DIST / "index.html").is_file():
        raise RuntimeError("Build the hosted frontend before starting the demo")
    with TemporaryDirectory(prefix="spacecraft-demo-") as session_directory:
        app.state.workspace = Path(session_directory)
        app.state.databases = {}
        app.state.session_lock = asyncio.Lock()
        yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
for router in (rooms.router, homes.router, furniture.router, optimize.router, demo_3d.router):
    app.include_router(router, prefix="/api")

app.mount("/assets", StaticFiles(directory=DIST / "assets", check_dir=False), name="assets")


@app.middleware("http")
async def select_workspace(request: Request, call_next):
    url = request.url.path
    if not (url.startswith(("/api/rooms", "/api/homes", "/api/demo-3d/rooms/"))):
        return await call_next(request)
    db_path = app.state.databases.get(request.cookies.get(COOKIE))
    if not db_path:
        return JSONResponse({"detail": "Open the demo home page to start a browser session."}, 401)
    db_context = request_db_path.set(db_path)
    try:
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response
    finally:
        request_db_path.reset(db_context)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/{page:path}")
async def serve_site(page: str, request: Request):
    if page == "api" or page.startswith("api/"):
        return JSONResponse({"detail": "Not found"}, 404)
    if page in {"favicon.svg", "icons.svg"}:
        return FileResponse(DIST / page)
    index = FileResponse(DIST / "index.html", headers={"Cache-Control": "no-store"})
    if request.cookies.get(COOKIE) in app.state.databases:
        return index
    async with app.state.session_lock:
        if len(app.state.databases) >= MAX_SESSIONS:
            return JSONResponse({"detail": "The demo has reached its browser session limit."}, 503)
        session = token_urlsafe(24)
        path = str(app.state.workspace / f"{session}.db")
        db_context = request_db_path.set(path)
        try:
            await init_db()
        finally:
            request_db_path.reset(db_context)
        app.state.databases[session] = path
    index.set_cookie(COOKIE, session, httponly=True, samesite="lax",
                     secure=request.url.scheme == "https")
    return index
