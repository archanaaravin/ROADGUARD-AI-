"""Video ingestion: upload (validated, streamed to disk), synthetic scenarios, zones, thumbnails."""
from __future__ import annotations

import json
import logging
import shutil
from pathlib import Path

import cv2
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..core import synthetic
from ..database import get_db
from ..models import Video
from ..serializers import video_out

router = APIRouter(prefix="/api/videos", tags=["videos"])
log = logging.getLogger("roadguard.videos")


class SyntheticRequest(BaseModel):
    scenario: str = "demo_mix"
    seed: int = Field(7, ge=0, le=10_000)


class ZonesRequest(BaseModel):
    road: list[list[list[float]]] = Field(default_factory=list, description="Polygons in normalised 0..1 image coordinates")
    crossing: list[list[list[float]]] = Field(default_factory=list)


def _thumbnail(src: str, dst: Path) -> tuple[int, int, float, int]:
    cap = cv2.VideoCapture(src)
    if not cap.isOpened():
        raise HTTPException(422, "The file is not a readable video. Use MP4 (H.264), MOV, AVI, MKV or WebM.")
    fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        raise HTTPException(422, "No frames could be decoded from this video.")
    h, w = frame.shape[:2]
    k = min(1.0, 960 / w)
    cv2.imwrite(str(dst), cv2.resize(frame, (int(w * k), int(h * k))), [cv2.IMWRITE_JPEG_QUALITY, 85])
    return w, h, fps, n


@router.get("")
def list_videos(db: Session = Depends(get_db)):
    return [video_out(v) for v in db.scalars(select(Video).order_by(Video.created_at.desc()))]


@router.get("/scenarios")
def list_scenarios():
    return [{"key": k, "title": v["title"]} for k, v in synthetic.SCENARIOS.items()]


@router.post("", status_code=201)
async def upload_video(file: UploadFile = File(...), db: Session = Depends(get_db)):
    name = Path(file.filename or "video").name
    ext = Path(name).suffix.lower()
    if ext not in settings.allowed_extensions:
        raise HTTPException(415, f"Unsupported file type '{ext}'. Allowed: {', '.join(settings.allowed_extensions)}")
    video = Video(filename=name[:200], source="upload")
    db.add(video)
    db.flush()
    folder = settings.data_dir / "videos" / video.id
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / f"original{ext}"
    part = dest.with_suffix(dest.suffix + ".part")
    limit = settings.max_upload_mb * 1024 * 1024
    size = 0
    try:
        with open(part, "wb") as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"File is larger than the {settings.max_upload_mb} MB limit.")
                out.write(chunk)
        part.replace(dest)
        w, h, fps, n = _thumbnail(str(dest), folder / "thumb.jpg")
    except HTTPException:
        db.rollback()
        shutil.rmtree(folder, ignore_errors=True)
        raise
    video.path = str(dest)
    video.size_bytes = size
    video.width, video.height, video.fps, video.frame_count = w, h, round(fps, 3), n
    video.duration_s = round(n / fps, 2) if fps else 0.0
    video.zones = {}
    db.commit()
    log.info("uploaded %s (%s bytes)", name, size)
    return video_out(video)


@router.post("/synthetic", status_code=201)
def create_synthetic(req: SyntheticRequest, db: Session = Depends(get_db)):
    if req.scenario not in synthetic.SCENARIOS:
        raise HTTPException(404, f"Unknown scenario '{req.scenario}'")
    video = Video(filename=f"synthetic_{req.scenario}.mp4", source="synthetic", scenario=req.scenario)
    db.add(video)
    db.flush()
    folder = settings.data_dir / "videos" / video.id
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "synthetic.mp4"
    try:
        data = synthetic.generate(req.scenario, str(path), seed=req.seed)
        _thumbnail(str(path), folder / "thumb.jpg")
    except Exception as exc:
        db.rollback()
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(500, f"Could not generate the scenario: {exc}") from exc
    with open(folder / "synthetic.json", "w", encoding="utf-8") as f:
        json.dump({"detections": data["detections"], "ground_truth": data["ground_truth"],
                   "noise_model": data["noise_model"]}, f)
    video.path = str(path)
    video.size_bytes = path.stat().st_size
    video.width, video.height, video.fps = data["width"], data["height"], data["fps"]
    video.frame_count, video.duration_s = data["frames"], data["duration"]
    video.zones = data["zones"]
    video.meta = {"episodes": data["episodes"], "ground_truth": data["ground_truth"], "noise_model": data["noise_model"],
                  "actors": data["actors"]}
    db.commit()
    return video_out(video)


@router.get("/{video_id}")
def get_video(video_id: str, db: Session = Depends(get_db)):
    v = db.get(Video, video_id)
    if v is None:
        raise HTTPException(404, "Video not found")
    out = video_out(v)
    out["meta"] = v.meta
    return out


@router.put("/{video_id}/zones")
def set_zones(video_id: str, zones: ZonesRequest, db: Session = Depends(get_db)):
    v = db.get(Video, video_id)
    if v is None:
        raise HTTPException(404, "Video not found")
    for key in ("road", "crossing"):
        for poly in getattr(zones, key):
            if len(poly) < 3 or any(len(p) != 2 or not (-0.5 <= p[0] <= 1.5 and -0.5 <= p[1] <= 1.5) for p in poly):
                raise HTTPException(422, f"Each {key} polygon needs at least 3 points in normalised coordinates.")
    v.zones = zones.model_dump()
    db.commit()
    return video_out(v)


@router.get("/{video_id}/thumbnail")
def thumbnail(video_id: str):
    p = settings.data_dir / "videos" / Path(video_id).name / "thumb.jpg"
    if not p.exists():
        raise HTTPException(404, "Thumbnail not found")
    return FileResponse(p, media_type="image/jpeg")


@router.delete("/{video_id}", status_code=204)
def delete_video(video_id: str, db: Session = Depends(get_db)):
    v = db.get(Video, video_id)
    if v is None:
        raise HTTPException(404, "Video not found")
    if any(s.status in ("queued", "running") for s in v.sessions):
        raise HTTPException(409, "An analysis of this video is still running.")
    for s in v.sessions:
        shutil.rmtree(settings.data_dir / "sessions" / s.id, ignore_errors=True)
    shutil.rmtree(settings.data_dir / "videos" / v.id, ignore_errors=True)
    db.delete(v)
    db.commit()
