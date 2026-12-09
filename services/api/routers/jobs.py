"""Scan jobs — upload room walkthrough video (Step 1: store only, no COLMAP yet)."""

import json
import os
import uuid
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from database import get_db

router = APIRouter(prefix="/jobs", tags=["jobs"])

JOBS_ROOT = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "jobs")
)
MAX_UPLOAD_BYTES = 150 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {
    "video/webm",
    "video/mp4",
    "video/quicktime",
    "video/x-msvideo",
    "application/octet-stream",
}
EXT_BY_TYPE = {
    "video/webm": ".webm",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/x-msvideo": ".avi",
}


class JobOut(BaseModel):
    id: str
    status: str
    known_length_m: Optional[float] = None
    known_length_note: Optional[str] = None
    created_at: str
    video_filename: Optional[str] = None
    size_bytes: Optional[int] = None
    log_tail: str = ""


def _job_dir(job_id: str) -> str:
    return os.path.join(JOBS_ROOT, job_id)


def _read_job_meta(job_id: str) -> dict:
    path = os.path.join(_job_dir(job_id), "job.json")
    if not os.path.isfile(path):
        return {}
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _log_append(job_dir: str, line: str) -> str:
    log_path = os.path.join(job_dir, "log.txt")
    with open(log_path, "a", encoding="utf-8") as f:
        f.write(line + "\n")
    with open(log_path, encoding="utf-8") as f:
        lines = f.readlines()
    return "".join(lines[-30:])


@router.post("", response_model=JobOut, status_code=201)
async def create_job(
    file: UploadFile = File(...),
    known_length_m: float = Form(...),
    known_length_note: Optional[str] = Form(None),
):
    if known_length_m <= 0:
        raise HTTPException(400, "known_length_m must be positive")

    content_type = (file.content_type or "application/octet-stream").split(";")[0].strip()
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            415,
            f"Unsupported video type: {content_type}. Use webm, mp4, or mov.",
        )

    job_id = str(uuid.uuid4())[:8]
    job_dir = _job_dir(job_id)
    os.makedirs(job_dir, exist_ok=True)

    ext = EXT_BY_TYPE.get(content_type, ".webm")
    if file.filename and "." in file.filename:
        ext = os.path.splitext(file.filename)[1].lower() or ext
    video_filename = f"input{ext}"
    video_path = os.path.join(job_dir, video_filename)

    size = 0
    try:
        with open(video_path, "wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    out.close()
                    os.remove(video_path)
                    raise HTTPException(
                        413,
                        f"Video too large (max {MAX_UPLOAD_BYTES // (1024 * 1024)} MB).",
                    )
                out.write(chunk)
    except HTTPException:
        raise
    except OSError as e:
        raise HTTPException(500, f"Could not save video: {e}") from e

    meta = {
        "status": "uploaded",
        "video_filename": video_filename,
        "size_bytes": size,
        "known_length_m": known_length_m,
        "known_length_note": known_length_note or "",
        "content_type": content_type,
    }
    with open(os.path.join(job_dir, "job.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    log_tail = _log_append(job_dir, f"Video uploaded ({size} bytes) as {video_filename}")

    db = await get_db()
    try:
        await db.execute(
            """INSERT INTO jobs (id, status, known_length_m, known_length_note, log)
               VALUES (?, ?, ?, ?, ?)""",
            (job_id, "uploaded", known_length_m, known_length_note or "", log_tail),
        )
        await db.commit()
        cursor = await db.execute("SELECT created_at FROM jobs WHERE id = ?", (job_id,))
        row = await cursor.fetchone()
        created_at = row["created_at"] if row else ""
    finally:
        await db.close()

    return JobOut(
        id=job_id,
        status="uploaded",
        known_length_m=known_length_m,
        known_length_note=known_length_note,
        created_at=created_at,
        video_filename=video_filename,
        size_bytes=size,
        log_tail=log_tail,
    )


@router.get("/{job_id}", response_model=JobOut)
async def get_job(job_id: str):
    db = await get_db()
    try:
        cursor = await db.execute("SELECT * FROM jobs WHERE id = ?", (job_id,))
        row = await cursor.fetchone()
    finally:
        await db.close()

    if not row:
        raise HTTPException(404, "Job not found")

    meta = _read_job_meta(job_id)
    log_path = os.path.join(_job_dir(job_id), "log.txt")
    log_tail = ""
    if os.path.isfile(log_path):
        with open(log_path, encoding="utf-8") as f:
            log_tail = "".join(f.readlines()[-30:])

    return JobOut(
        id=row["id"],
        status=row["status"],
        known_length_m=row["known_length_m"],
        known_length_note=row["known_length_note"],
        created_at=row["created_at"],
        video_filename=meta.get("video_filename"),
        size_bytes=meta.get("size_bytes"),
        log_tail=log_tail or (row["log"] or ""),
    )


@router.get("/{job_id}/video")
async def get_job_video(job_id: str):
    meta = _read_job_meta(job_id)
    filename = meta.get("video_filename")
    if not filename:
        raise HTTPException(404, "No video for this job")
    path = os.path.join(_job_dir(job_id), filename)
    if not os.path.isfile(path):
        raise HTTPException(404, "Video file missing on disk")
    media = meta.get("content_type", "video/webm")
    return FileResponse(path, media_type=media, filename=filename)
