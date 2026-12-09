"""SpaceCraft API — FastAPI entry point."""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from database import init_db
from routers import rooms, furniture, optimize, jobs, demo_3d, homes


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(
    title="SpaceCraft API",
    description="Personalized multi-objective spatial optimization research prototype",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(rooms.router)
app.include_router(homes.router)
app.include_router(furniture.router)
app.include_router(optimize.router)
app.include_router(jobs.router)
app.include_router(demo_3d.router)


@app.get("/health")
async def health():
    return {"status": "ok"}
