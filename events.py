"""Near-miss / conflict events, explanations, evidence snapshots and human review."""
from __future__ import annotations

from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..core.explain import explain_event
from ..database import get_db
from ..models import Event, Explanation, now
from ..serializers import event_as_engine_dict, event_out

router = APIRouter(prefix="/api/events", tags=["events"])


class ReviewRequest(BaseModel):
    status: Literal["unreviewed", "confirmed", "dismissed"]
    note: str | None = Field(None, max_length=1000)


@router.get("")
def list_events(session_id: str | None = None, kind: str | None = None, level: str | None = None,
                review: str | None = None, limit: int = Query(200, ge=1, le=2000), db: Session = Depends(get_db)):
    q = select(Event)
    if session_id:
        q = q.where(Event.session_id == session_id)
    if kind:
        q = q.where(Event.kind == kind)
    if level:
        q = q.where(Event.risk_level == level)
    if review:
        q = q.where(Event.review_status == review)
    q = q.order_by(Event.created_at.desc(), Event.t_start).limit(limit)
    return [event_out(e) for e in db.scalars(q)]


@router.get("/{event_id}")
def get_event(event_id: int, db: Session = Depends(get_db)):
    e = db.get(Event, event_id)
    if e is None:
        raise HTTPException(404, "Event not found")
    out = event_out(e, full=True)
    s = e.session
    out["session"] = {"fps": s.fps, "width": s.width, "height": s.height, "zones": s.zones, "preview_url": f"/api/sessions/{s.id}/preview",
                      "mode": s.mode, "detector": s.detector}
    return out


@router.get("/{event_id}/explanation")
def explanation(event_id: int, lang: str = Query("en", pattern="^(en|ta|hi)$"), db: Session = Depends(get_db)):
    e = db.get(Event, event_id)
    if e is None:
        raise HTTPException(404, "Event not found")
    cached = db.scalars(select(Explanation).where(Explanation.event_id == event_id, Explanation.lang == lang)).first()
    payload = explain_event(event_as_engine_dict(e), lang)
    if cached is None:
        db.add(Explanation(event_id=event_id, lang=lang, payload=payload))
    else:
        cached.payload = payload  # review status may have changed
    db.commit()
    return payload


@router.get("/{event_id}/snapshot")
def snapshot(event_id: int, db: Session = Depends(get_db)):
    e = db.get(Event, event_id)
    if e is None or not e.snapshot:
        raise HTTPException(404, "Snapshot not available")
    p = settings.data_dir / "sessions" / e.session_id / "events" / Path(e.snapshot).name
    if not p.exists():
        raise HTTPException(404, "Snapshot file missing")
    return FileResponse(p, media_type="image/jpeg")


@router.patch("/{event_id}/review")
def review(event_id: int, req: ReviewRequest, db: Session = Depends(get_db)):
    e = db.get(Event, event_id)
    if e is None:
        raise HTTPException(404, "Event not found")
    e.review_status = req.status
    e.review_note = req.note
    e.reviewed_at = now() if req.status != "unreviewed" else None
    db.commit()
    return event_out(e)
