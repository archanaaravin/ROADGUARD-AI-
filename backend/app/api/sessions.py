"""Analysis sessions: start, status, live progress (SSE), tracks, preview video, pedestrians, evaluation."""
from __future__ import annotations

import asyncio
import json
import shutil
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..core.detectors import yolo_available
from ..core.explain import explain_state
from ..core.settings import AnalysisConfig
from ..database import SessionLocal, get_db
from ..jobs import runner
from ..models import AnalysisSession, Track, Video
from ..serializers import session_out, track_out

router = APIRouter(prefix="/api/sessions", tags=["analysis"])


class SessionRequest(BaseModel):
    video_id: str
    config: dict = Field(default_factory=dict, description="Optional overrides of core/settings.py AnalysisConfig")
    zones: dict | None = Field(None, description="Override the video's zones for this run")
    mode: str | None = Field(None, description="'yolo' or 'simulated'; default depends on the video source")


@router.get("")
def list_sessions(db: Session = Depends(get_db), limit: int = Query(50, ge=1, le=500)):
    rows = db.scalars(select(AnalysisSession).order_by(AnalysisSession.created_at.desc()).limit(limit))
    return [session_out(s, runner.snapshot(s.id)) for s in rows]


@router.post("", status_code=202)
def start_session(req: SessionRequest, db: Session = Depends(get_db)):
    v = db.get(Video, req.video_id)
    if v is None:
        raise HTTPException(404, "Video not found")
    if not v.path or not Path(v.path).exists():
        raise HTTPException(409, "The original video file is no longer stored.")
    mode = req.mode or ("simulated" if v.source == "synthetic" else "yolo")
    if mode not in ("yolo", "simulated"):
        raise HTTPException(422, "mode must be 'yolo' or 'simulated'")
    if mode == "simulated" and v.source != "synthetic":
        raise HTTPException(422, "Simulated detections exist only for synthetic scenarios.")
    if mode == "yolo" and not yolo_available():
        raise HTTPException(503, "YOLO is not installed on this computer. Run run.bat again with internet access, or: "
                                 "pip install -r requirements-ai.txt (or analyse a synthetic demo scenario).")
    overrides = dict(req.config or {})
    overrides.setdefault("blur_heads", settings.blur_heads_default)
    try:
        cfg = AnalysisConfig.from_overrides(overrides)
    except (ValueError, TypeError) as exc:
        raise HTTPException(422, str(exc)) from exc
    s = AnalysisSession(video_id=v.id, mode=mode, config=cfg.to_dict(), zones=req.zones if req.zones is not None else (v.zones or {}))
    db.add(s)
    db.commit()
    runner.submit(s.id)
    return session_out(s, runner.snapshot(s.id))


@router.get("/{session_id}")
def get_session(session_id: str, db: Session = Depends(get_db)):
    s = db.get(AnalysisSession, session_id)
    if s is None:
        raise HTTPException(404, "Session not found")
    return session_out(s, runner.snapshot(s.id))


@router.get("/{session_id}/stream")
async def stream(session_id: str):
    """Server-Sent Events: progress updates until the session finishes."""
    async def gen():
        last = None
        for _ in range(60 * 60 * 2):  # at most ~1 hour at 2 Hz
            snap = runner.snapshot(session_id)
            if snap is None:
                with SessionLocal() as db:
                    s = db.get(AnalysisSession, session_id)
                    if s is None:
                        yield f"event: error\ndata: {json.dumps({'message': 'Session not found'})}\n\n"
                        return
                    snap = {"status": s.status, "progress": s.progress, "message": s.message}
            payload = json.dumps(snap, default=str)
            if payload != last:
                yield f"data: {payload}\n\n"
                last = payload
            if snap.get("status") in ("completed", "failed", "cancelled"):
                return
            await asyncio.sleep(0.5)
    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/{session_id}/cancel")
def cancel(session_id: str, db: Session = Depends(get_db)):
    s = db.get(AnalysisSession, session_id)
    if s is None:
        raise HTTPException(404, "Session not found")
    if s.status not in ("queued", "running"):
        raise HTTPException(409, f"Session is already {s.status}")
    runner.cancel(session_id)
    return {"ok": True}


@router.delete("/{session_id}", status_code=204)
def delete_session(session_id: str, db: Session = Depends(get_db)):
    s = db.get(AnalysisSession, session_id)
    if s is None:
        raise HTTPException(404, "Session not found")
    if s.status in ("queued", "running"):
        raise HTTPException(409, "Cancel the analysis before deleting it.")
    shutil.rmtree(settings.data_dir / "sessions" / s.id, ignore_errors=True)
    db.delete(s)
    db.commit()


@router.get("/{session_id}/tracks")
def tracks(session_id: str, full: bool = True, db: Session = Depends(get_db)):
    if db.get(AnalysisSession, session_id) is None:
        raise HTTPException(404, "Session not found")
    rows = db.scalars(select(Track).where(Track.session_id == session_id).order_by(Track.track_id))
    return [track_out(t, full=full) for t in rows]


@router.get("/{session_id}/pedestrians")
def pedestrians(session_id: str, lang: str = Query("en", pattern="^(en|ta|hi)$"), db: Session = Depends(get_db)):
    s = db.get(AnalysisSession, session_id)
    if s is None:
        raise HTTPException(404, "Session not found")
    out = []
    for tr in db.scalars(select(Track).where(Track.session_id == session_id, Track.category == "pedestrian").order_by(Track.track_id)):
        timeline = []
        crossings = []
        prev_in = False
        for st in tr.states:
            d = {"frame": st[0], "t": round(st[0] / (s.fps or 1), 2), "state": st[1], "confidence": st[2], "heading_deg": st[3],
                 "speed_bh": st[4], "next_dir": st[5], "reason": st[6], "in_crossing": bool(st[7]), "in_road": bool(st[8])}
            timeline.append(d)
            if d["in_crossing"] and not prev_in:
                crossings.append({"t": d["t"], "type": "entered_crossing"})
            if prev_in and not d["in_crossing"]:
                crossings.append({"t": d["t"], "type": "left_crossing"})
            prev_in = d["in_crossing"]
        confident = [d for d in timeline if d["state"] != "uncertain"]
        latest = (confident or timeline)[-1] if timeline else None
        out.append({**track_out(tr, full=False), "points": tr.points, "timeline": timeline, "crossing_events": crossings,
                    "latest": latest, "latest_text": explain_state(latest, lang) if latest else None})
    return out


@router.get("/{session_id}/preview")
def preview(session_id: str):
    p = settings.data_dir / "sessions" / Path(session_id).name / "preview.mp4"
    if not p.exists():
        raise HTTPException(404, "Preview not available")
    return FileResponse(p, media_type="video/mp4")


@router.get("/{session_id}/evaluation")
def evaluation(session_id: str, db: Session = Depends(get_db)):
    s = db.get(AnalysisSession, session_id)
    if s is None:
        raise HTTPException(404, "Session not found")
    if not s.evaluation:
        raise HTTPException(404, "Evaluation exists only for synthetic scenarios with ground truth.")
    return s.evaluation
