"""Analytics computed from stored rows only (no sample or invented numbers)."""
from __future__ import annotations

from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AnalysisSession, Event, HazardReport, Track, Video


def _hist(values: list[float], bins: int = 10) -> list[int]:
    out = [0] * bins
    for v in values:
        out[min(bins - 1, max(0, int(v * bins)))] += 1
    return out


def compute(db: Session, session_id: str | None = None) -> dict:
    sq = select(AnalysisSession)
    eq = select(Event)
    tq = select(Track)
    if session_id:
        sq = sq.where(AnalysisSession.id == session_id)
        eq = eq.where(Event.session_id == session_id)
        tq = tq.where(Track.session_id == session_id)
    sessions = list(db.scalars(sq))
    events = list(db.scalars(eq))
    tracks = list(db.scalars(tq))
    completed = [s for s in sessions if s.status == "completed"]

    state_time = Counter()
    for tr in tracks:
        if tr.category != "pedestrian" or not tr.states:
            continue
        for cur, nxt in zip(tr.states, tr.states[1:] + [None]):
            span = (nxt[0] - cur[0]) if nxt else 1
            state_time[cur[1]] += max(1, span)

    per_session = []
    for s in sorted(completed, key=lambda s: s.created_at):
        se = [e for e in events if e.session_id == s.id]
        per_session.append({
            "session_id": s.id, "video": s.video.filename if s.video else None, "detector": s.detector, "mode": s.mode,
            "frames": s.frames, "duration_s": s.duration_s, "fps": s.fps,
            "processing_fps": (s.stats or {}).get("processing_fps"), "ms_per_frame": (s.stats or {}).get("detector_ms_per_frame"),
            "elapsed_s": (s.stats or {}).get("elapsed_s"), "tracks": (s.stats or {}).get("tracks"),
            "near_misses": sum(1 for e in se if e.kind == "potential_near_miss"),
            "conflicts": sum(1 for e in se if e.kind == "potential_conflict"),
            "created_at": s.created_at.isoformat() if s.created_at else None, "evaluation": s.evaluation,
        })

    timeline = [{"id": e.id, "code": e.code, "session_id": e.session_id, "t_start": e.t_start, "kind": e.kind,
                 "risk_level": e.risk_level, "severity": e.severity} for e in sorted(events, key=lambda e: (e.session_id, e.t_start))]
    proc = [p["processing_fps"] for p in per_session if p["processing_fps"]]
    return {
        "scope": session_id or "all",
        "totals": {
            "videos": db.query(Video).count() if not session_id else None,
            "sessions": len(sessions), "completed_sessions": len(completed),
            "running_sessions": sum(1 for s in sessions if s.status in ("queued", "running")),
            "events": len(events), "near_misses": sum(1 for e in events if e.kind == "potential_near_miss"),
            "conflicts": sum(1 for e in events if e.kind == "potential_conflict"),
            "high_risk": sum(1 for e in events if e.risk_level == "high"),
            "reviewed": sum(1 for e in events if e.review_status != "unreviewed"),
            "confirmed": sum(1 for e in events if e.review_status == "confirmed"),
            "tracks": len(tracks), "pedestrian_tracks": sum(1 for t in tracks if t.category == "pedestrian"),
            "analysed_seconds": round(sum(s.duration_s or 0 for s in completed), 1),
            "mean_processing_fps": round(sum(proc) / len(proc), 1) if proc else None,
            "hazard_reports": db.query(HazardReport).count() if not session_id else None,
        },
        "by_level": dict(Counter(e.risk_level for e in events)),
        "by_kind": dict(Counter(e.kind for e in events)),
        "by_interaction": dict(Counter(e.interaction for e in events)),
        "by_review": dict(Counter(e.review_status for e in events)),
        "by_category": dict(Counter(t.category for t in tracks)),
        "pedestrian_state_time": dict(state_time),
        "detection_conf_hist": _hist([t.mean_conf for t in tracks]),
        "tracking_reliability_hist": _hist([t.reliability for t in tracks]),
        "event_confidence_hist": _hist([e.confidence for e in events]),
        "timeline": timeline,
        "per_session": per_session,
    }
