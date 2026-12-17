"""Convert ORM rows into API dictionaries (one place, so every endpoint returns the same shapes)."""
from __future__ import annotations

from .models import AnalysisSession, Event, HazardReport, Track, Video


def iso(dt):
    return dt.isoformat() if dt else None


def video_out(v: Video) -> dict:
    return {
        "id": v.id, "filename": v.filename, "source": v.source, "scenario": v.scenario, "size_bytes": v.size_bytes,
        "width": v.width, "height": v.height, "fps": v.fps, "frame_count": v.frame_count, "duration_s": v.duration_s,
        "zones": v.zones or {}, "created_at": iso(v.created_at), "thumbnail_url": f"/api/videos/{v.id}/thumbnail",
        "episodes": (v.meta or {}).get("episodes"), "has_original": bool(v.path),
        "sessions": len(v.sessions) if v.sessions is not None else 0,
    }


def session_out(s: AnalysisSession, live: dict | None = None) -> dict:
    d = {
        "id": s.id, "video_id": s.video_id, "video_name": s.video.filename if s.video else None,
        "video_source": s.video.source if s.video else None, "status": s.status, "progress": s.progress,
        "message": s.message, "mode": s.mode, "detector": s.detector, "config": s.config, "zones": s.zones,
        "fps": s.fps, "width": s.width, "height": s.height, "preview_width": s.preview_width,
        "preview_height": s.preview_height, "frames": s.frames, "duration_s": s.duration_s, "stats": s.stats or {},
        "evaluation": s.evaluation, "created_at": iso(s.created_at), "started_at": iso(s.started_at),
        "finished_at": iso(s.finished_at),
        "preview_url": f"/api/sessions/{s.id}/preview" if s.status == "completed" else None,
    }
    if live and s.status in ("queued", "running"):
        d.update({"progress": live.get("progress", d["progress"]), "live": live})
    return d


def track_out(t: Track, full: bool = False) -> dict:
    d = {
        "track_id": t.track_id, "category": t.category, "first_frame": t.first_frame, "last_frame": t.last_frame,
        "mean_conf": t.mean_conf, "reliability": t.reliability, "hits": t.hits, "misses": t.misses,
        "dominant_state": t.dominant_state, "gt_id": t.gt_id,
    }
    if full:
        d["points"] = t.points
        d["states"] = t.states
    return d


def event_out(e: Event, full: bool = False) -> dict:
    d = {
        "id": e.id, "code": e.code, "session_id": e.session_id, "kind": e.kind, "risk_level": e.risk_level,
        "indicative_level": (e.risk or {}).get("indicative_level"),
        "severity": e.severity, "confidence": e.confidence, "detection_confidence": e.detection_confidence,
        "tracking_reliability": e.tracking_reliability, "interaction": e.interaction, "mechanism": e.mechanism,
        "track_a": e.track_a, "track_b": e.track_b, "cat_a": e.cat_a, "cat_b": e.cat_b, "t_start": e.t_start,
        "t_end": e.t_end, "t_peak": e.t_peak, "frame_start": e.frame_start, "frame_end": e.frame_end,
        "frame_peak": e.frame_peak, "observed_pet_s": (e.metrics or {}).get("observed_pet_s"),
        "predicted_gap_s": (e.metrics or {}).get("predicted_gap_s"),
        "heading_a": (e.metrics or {}).get("heading_a"), "heading_b": (e.metrics or {}).get("heading_b"),
        "snapshot_url": f"/api/events/{e.id}/snapshot" if e.snapshot else None,
        "review_status": e.review_status, "review_note": e.review_note, "reviewed_at": iso(e.reviewed_at),
        "created_at": iso(e.created_at),
        "video_name": e.session.video.filename if e.session and e.session.video else None,
    }
    if full:
        d.update({"metrics": e.metrics, "risk": e.risk, "ped_state": e.ped_state, "boxes": e.boxes})
    return d


def event_as_engine_dict(e: Event) -> dict:
    """The structure the explainability engine expects."""
    return {"id": e.id, "code": e.code, "kind": e.kind, "risk": e.risk, "metrics": e.metrics, "cat_a": e.cat_a,
            "cat_b": e.cat_b, "track_a": e.track_a, "track_b": e.track_b, "interaction": e.interaction,
            "mechanism": e.mechanism, "t_start": e.t_start, "t_end": e.t_end, "review_status": e.review_status}


def hazard_out(h: HazardReport) -> dict:
    return {"id": h.id, "lat": h.lat, "lng": h.lng, "category": h.category, "description": h.description,
            "location_source": h.location_source, "verification": h.verification, "source": "user_report",
            "created_at": iso(h.created_at), "updated_at": iso(h.updated_at)}
