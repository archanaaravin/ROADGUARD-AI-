"""Health, system info, what-if simulation, assistant, analytics, hazards and report export."""
from __future__ import annotations

import csv
import importlib.util
import io
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from ..config import settings
from ..core import whatif
from ..core.detectors import yolo_available
from ..core.settings import AnalysisConfig
from ..database import get_db
from ..models import AnalysisSession, AssistantMessage, Event, HazardReport, SimulationRun
from ..serializers import event_as_engine_dict, event_out, hazard_out, session_out
from ..services import analytics, assistant

router = APIRouter(prefix="/api", tags=["platform"])


# ------------------------------------------------------------------------------- health / system
@router.get("/health")
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "app": settings.app_name, "version": settings.version}


@router.get("/system")
def system():
    try:
        import imageio_ffmpeg
        ffmpeg = bool(imageio_ffmpeg.get_ffmpeg_exe())
    except Exception:  # noqa: BLE001
        ffmpeg = False
    from pathlib import Path
    return {
        "app": settings.app_name, "version": settings.version,
        "yolo_installed": yolo_available(), "yolo_model": Path(settings.model_path).name,
        "yolo_weights_present": Path(settings.model_path).exists(),
        "ffmpeg": ffmpeg, "opencv": importlib.util.find_spec("cv2") is not None,
        "llm_rephrasing": settings.llm_enabled, "llm_provider": settings.llm_provider or None,
        "max_upload_mb": settings.max_upload_mb, "allowed_extensions": list(settings.allowed_extensions),
        "analysis_defaults": AnalysisConfig().to_dict(),
        "privacy": {"processing": "local", "blur_heads_default": settings.blur_heads_default,
                    "retention_days": settings.retention_days or None},
    }


# ------------------------------------------------------------------------------- what-if
class SimRequest(BaseModel):
    scenario_key: str | None = None
    event_id: int | None = None
    params: dict = Field(default_factory=dict)
    lang: Literal["en", "ta", "hi"] = "en"


def _scenario(db: Session, key: str | None, event_id: int | None) -> tuple[str, dict]:
    if event_id is not None:
        e = db.get(Event, event_id)
        if e is None:
            raise HTTPException(404, "Event not found")
        s = e.session
        zones_px = {k: [[[x * s.width, y * s.height] for x, y in poly] for poly in (s.zones or {}).get(k, [])]
                    for k in ("road", "crossing")}
        return f"event:{e.code}", whatif.scenario_from_event(event_as_engine_dict(e), zones_px)
    presets = whatif.preset_scenarios()
    if key not in presets:
        raise HTTPException(404, f"Unknown scenario '{key}'")
    return key, presets[key]


@router.get("/simulate/scenarios")
def sim_scenarios():
    return [{"key": k, "title": v["title"], "description": v["description"], "units": v["units"], "params": v["params"]}
            for k, v in whatif.preset_scenarios().items()]


@router.get("/simulate/scenario")
def sim_scenario(scenario_key: str | None = None, event_id: int | None = None, db: Session = Depends(get_db)):
    key, scn = _scenario(db, scenario_key, event_id)
    base = whatif.simulate(scn)
    return {"key": key, "scenario": scn, "baseline": base}


@router.post("/simulate")
def run_simulation(req: SimRequest, db: Session = Depends(get_db)):
    key, scn = _scenario(db, req.scenario_key, req.event_id)
    allowed = set(scn["params"].keys())
    bad = set(req.params) - allowed
    if bad:
        raise HTTPException(422, f"Unsupported parameters for this scenario: {', '.join(sorted(bad))}")
    for k, v in req.params.items():
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            if k == "vehicle_speed_kmh" and not 0 <= v <= 120:
                raise HTTPException(422, "vehicle_speed_kmh must be between 0 and 120")
            if k in ("visibility", "tracking_confidence", "detection_confidence") and not 0 <= v <= 1:
                raise HTTPException(422, f"{k} must be between 0 and 1")
    original = whatif.simulate(scn)
    modified = whatif.simulate(scn, req.params)
    comparison = {lang: whatif.compare(original, modified, lang)["lines"] for lang in ("en", "ta", "hi")}
    cmp = whatif.compare(original, modified, req.lang)
    db.add(SimulationRun(scenario_key=key, source_event_id=req.event_id, params=req.params,
                         original_risk=original["risk"], modified_risk=modified["risk"], comparison=comparison))
    db.commit()
    return {"key": key, "original": original, "modified": modified, "comparison": cmp,
            "assumptions": whatif.__doc__, "simulated": True}


# ------------------------------------------------------------------------------- assistant
class AssistantRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    lang: Literal["en", "ta", "hi"] = "en"
    event_id: int | None = None
    session_id: str | None = None
    conversation_id: str | None = None


@router.post("/assistant")
def ask(req: AssistantRequest, db: Session = Depends(get_db)):
    conv = req.conversation_id or uuid.uuid4().hex[:16]
    res = assistant.answer(db, req.message.strip(), req.lang, req.event_id, req.session_id)
    db.add(AssistantMessage(conversation_id=conv, role="user", language=assistant.detect_language(req.message, req.lang),
                            text=req.message.strip()))
    db.add(AssistantMessage(conversation_id=conv, role="assistant", language=res["language"], text=res["reply"],
                            intent=res["intent"], grounding=res["grounding"], used_llm=res["used_llm"]))
    db.commit()
    return {**res, "conversation_id": conv}


@router.get("/assistant/suggestions")
def suggestions(lang: Literal["en", "ta", "hi"] = "en"):
    return assistant.SUGGESTIONS[lang]


@router.get("/assistant/history")
def history(conversation_id: str, db: Session = Depends(get_db)):
    rows = db.scalars(select(AssistantMessage).where(AssistantMessage.conversation_id == conversation_id)
                      .order_by(AssistantMessage.id))
    return [{"role": m.role, "language": m.language, "text": m.text, "intent": m.intent, "grounding": m.grounding,
             "used_llm": m.used_llm, "created_at": m.created_at.isoformat()} for m in rows]


# ------------------------------------------------------------------------------- analytics / reports
@router.get("/analytics")
def get_analytics(session_id: str | None = None, db: Session = Depends(get_db)):
    return analytics.compute(db, session_id)


@router.get("/reports/events.csv")
def export_csv(session_id: str | None = None, db: Session = Depends(get_db)):
    q = select(Event).order_by(Event.session_id, Event.t_start)
    if session_id:
        q = q.where(Event.session_id == session_id)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["code", "session_id", "video", "kind", "risk_level", "severity", "confidence", "detection_confidence",
                "tracking_reliability", "interaction", "mechanism", "track_a", "cat_a", "track_b", "cat_b", "t_start_s",
                "t_end_s", "observed_pet_s", "predicted_gap_s", "observed_min_sep_bodyheights", "review_status", "note"])
    for e in db.scalars(q):
        m = e.metrics or {}
        w.writerow([e.code, e.session_id, e.session.video.filename if e.session and e.session.video else "", e.kind,
                    e.risk_level, e.severity, e.confidence, e.detection_confidence, e.tracking_reliability, e.interaction,
                    e.mechanism, e.track_a, e.cat_a, e.track_b, e.cat_b, e.t_start, e.t_end, m.get("observed_pet_s"),
                    m.get("predicted_gap_s"), m.get("observed_min_sep_bh"), e.review_status,
                    "algorithmic estimate; not a confirmed incident"])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=roadguard_events.csv"})


@router.get("/reports/session/{session_id}.json")
def export_session(session_id: str, db: Session = Depends(get_db)):
    s = db.get(AnalysisSession, session_id)
    if s is None:
        raise HTTPException(404, "Session not found")
    events = db.scalars(select(Event).where(Event.session_id == session_id).order_by(Event.t_start))
    body = {"session": session_out(s), "events": [event_out(e, full=True) for e in events],
            "disclaimer": "Algorithmic estimates from video. Not confirmed real-world incidents."}
    return JSONResponse(body, headers={"Content-Disposition": f"attachment; filename=roadguard_session_{session_id}.json"})


# ------------------------------------------------------------------------------- hazards
HAZARD_CATEGORIES = ("pothole", "missing_crossing", "faded_markings", "blind_corner", "parked_vehicles", "poor_lighting",
                     "speeding", "broken_footpath", "waterlogging", "other")


class HazardCreate(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    category: str
    description: str = Field("", max_length=1000)
    location_source: Literal["gps", "simulated", "manual"] = "manual"


class HazardUpdate(BaseModel):
    verification: Literal["unverified", "verified", "rejected"] | None = None
    description: str | None = Field(None, max_length=1000)


@router.get("/hazards/categories")
def hazard_categories():
    return list(HAZARD_CATEGORIES)


@router.get("/hazards")
def list_hazards(category: str | None = None, verification: str | None = None, db: Session = Depends(get_db)):
    q = select(HazardReport).order_by(HazardReport.created_at.desc())
    if category:
        q = q.where(HazardReport.category == category)
    if verification:
        q = q.where(HazardReport.verification == verification)
    return [hazard_out(h) for h in db.scalars(q)]


@router.post("/hazards", status_code=201)
def create_hazard(req: HazardCreate, db: Session = Depends(get_db)):
    if req.category not in HAZARD_CATEGORIES:
        raise HTTPException(422, f"category must be one of: {', '.join(HAZARD_CATEGORIES)}")
    h = HazardReport(**req.model_dump())
    db.add(h)
    db.commit()
    return hazard_out(h)


@router.patch("/hazards/{hazard_id}")
def update_hazard(hazard_id: int, req: HazardUpdate, db: Session = Depends(get_db)):
    h = db.get(HazardReport, hazard_id)
    if h is None:
        raise HTTPException(404, "Hazard report not found")
    if req.verification:
        h.verification = req.verification
    if req.description is not None:
        h.description = req.description
    db.commit()
    return hazard_out(h)


@router.delete("/hazards/{hazard_id}", status_code=204)
def delete_hazard(hazard_id: int, db: Session = Depends(get_db)):
    h = db.get(HazardReport, hazard_id)
    if h is None:
        raise HTTPException(404, "Hazard report not found")
    db.delete(h)
    db.commit()

