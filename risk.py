"""Transparent, configurable risk-assessment engine.

The engine deliberately keeps THREE things separate:

  1. Severity  - how dangerous the interaction looks *if the measurements are right*.
  2. Confidence - how much we trust the measurements (detector confidence, tracking
                  reliability, how long the situation persisted, visibility).
  3. Tracking reliability - reported on its own as well, because it is the most common
                  reason a vision system is wrong.

Severity is a weighted sum of four normalised factor scores (each 0..1):

  time_gap   (weight 0.50)  Time between the two users passing the same point. Uses the
                            observed post-encroachment time (PET) when both users actually
                            passed the point, otherwise the predicted arrival gap.
                            Surrogate-safety research commonly treats PET below ~1-1.5 s as a
                            serious conflict; we ramp from 0 at 3.0 s to 1 at 0.5 s.
  urgency    (weight 0.20)  How soon the first user reaches the conflict point (1 s..4 s ramp).
  proximity  (weight 0.20)  Closest separation, in body-heights (image) or metres (simulator).
                            Lower weight on purpose: without calibration, perspective compresses
                            distances along the camera's depth axis.
  context    (weight 0.10)  Pedestrian movement state / crossing-zone context.

Missing factors are dropped and the remaining weights re-normalised, so an absent measurement
never silently counts as "safe". The weights and ramps are engineering defaults, NOT values
fitted to accident or near-miss data; change them in core/settings.py.

If evidence confidence is below `uncertain_confidence`, the level becomes "uncertain" and the
severity-based level is only reported as `indicative_level`.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from .geometry import ramp
from .settings import AnalysisConfig

CONTEXT_SCORES = {
    "approaching_crossing": 1.0,
    "moving_towards_road": 1.0,
    "in_crossing": 1.0,
    "changing_direction": 0.7,
    "uncertain": 0.5,
    "walking_straight": 0.4,
    "stationary": 0.1,
    "moving_away": 0.0,
}

LEVEL_ORDER = {"low": 0, "uncertain": 1, "medium": 2, "high": 3}


@dataclass
class RiskInput:
    time_gap_s: Optional[float] = None
    time_gap_kind: str = "predicted_gap"   # observed_pet | predicted_gap | simulated_pet
    t_conflict_s: Optional[float] = None
    min_sep: Optional[float] = None
    sep_unit: str = "bh"                   # bh (body-heights, image approximation) | m (simulator) | px
    ped_state: Optional[str] = None
    in_crossing: bool = False
    persistence_s: float = 0.0
    det_conf: Optional[float] = None       # raw detector confidence 0..1 (not a calibrated probability)
    track_rel: Optional[float] = None      # 0..1
    visibility: float = 1.0                # 0..1 (simulator / manual)
    zones_defined: bool = True
    paths_cross: Optional[bool] = None     # simulator: False = full trajectories known and they never cross


def _det_norm(conf: Optional[float]) -> float:
    """Map raw detector confidence to 0..1 trust (0.25 -> 0, 0.75+ -> 1)."""
    if conf is None:
        return 0.5
    return max(0.0, min(1.0, (conf - 0.25) / 0.5))


def assess(inp: RiskInput, cfg: AnalysisConfig | None = None) -> dict:
    cfg = cfg or AnalysisConfig()
    factors = []

    gap_score = ramp(inp.time_gap_s, cfg.gap_good_s, cfg.gap_bad_s)
    gap_kind = inp.time_gap_kind
    if inp.time_gap_s is None and inp.paths_cross is False:
        gap_score, gap_kind = 0.0, "no_crossing"
    factors.append({
        "key": "time_gap", "kind": gap_kind, "value": inp.time_gap_s, "unit": "s",
        "score": gap_score, "weight": cfg.w_time_gap,
        "threshold": {"good": cfg.gap_good_s, "bad": cfg.gap_bad_s},
    })
    urg_score = ramp(inp.t_conflict_s, cfg.urgency_good_s, cfg.urgency_bad_s)
    factors.append({
        "key": "urgency", "value": inp.t_conflict_s, "unit": "s", "score": urg_score,
        "weight": cfg.w_urgency, "threshold": {"good": cfg.urgency_good_s, "bad": cfg.urgency_bad_s},
    })
    if inp.sep_unit == "m":
        sg, sb = cfg.sep_good_m, cfg.sep_bad_m
    else:
        sg, sb = cfg.sep_good_bh, cfg.sep_bad_bh
    prox_score = ramp(inp.min_sep, sg, sb) if inp.sep_unit in ("m", "bh") else None
    factors.append({
        "key": "proximity", "value": inp.min_sep, "unit": inp.sep_unit, "score": prox_score,
        "weight": cfg.w_proximity, "threshold": {"good": sg, "bad": sb},
    })
    ctx_state = "in_crossing" if inp.in_crossing else inp.ped_state
    ctx_score = CONTEXT_SCORES.get(ctx_state) if ctx_state else None
    factors.append({
        "key": "context", "value": ctx_state, "unit": None, "score": ctx_score,
        "weight": cfg.w_context, "threshold": None,
    })

    used = [f for f in factors if f["score"] is not None]
    wsum = sum(f["weight"] for f in used)
    severity = 0.0
    for f in factors:
        if f["score"] is None or wsum <= 0:
            f["contribution"] = None
            continue
        f["contribution"] = f["score"] * f["weight"] / wsum
        severity += f["contribution"]
    severity = round(severity, 4)
    # A level computed from fewer than two measured factors is not trustworthy.
    measured = [f for f in used if f["key"] != "context"]

    if severity >= cfg.high_threshold:
        indicative = "high"
    elif severity >= cfg.medium_threshold:
        indicative = "medium"
    else:
        indicative = "low"

    det_trust = _det_norm(inp.det_conf) * max(0.0, min(1.0, inp.visibility))
    rel = 0.5 if inp.track_rel is None else max(0.0, min(1.0, inp.track_rel))
    pers = max(0.0, min(1.0, inp.persistence_s / 0.6))
    confidence = round(0.4 * det_trust + 0.4 * rel + 0.2 * pers, 4)

    limitations = []
    if inp.sep_unit == "bh":
        limitations.append("image_plane_distance")
    if inp.time_gap_kind == "predicted_gap":
        limitations.append("constant_velocity_projection")
    if not inp.zones_defined:
        limitations.append("no_scene_zones")
    if inp.visibility < 0.7:
        limitations.append("reduced_visibility")
    if rel < 0.6:
        limitations.append("unstable_tracking")
    if len(measured) < 2:
        limitations.append("few_measurements")

    level = indicative
    if confidence < cfg.uncertain_confidence or len(measured) < 2:
        level = "uncertain"

    contributing = sorted([f for f in factors if f["contribution"]], key=lambda f: -f["contribution"])
    return {
        "level": level,
        "indicative_level": indicative,
        "severity": severity,
        "confidence": confidence,
        "detection_confidence": None if inp.det_conf is None else round(inp.det_conf, 3),
        "tracking_reliability": None if inp.track_rel is None else round(inp.track_rel, 3),
        "persistence_s": round(inp.persistence_s, 2),
        "visibility": inp.visibility,
        "factors": factors,
        "main_factors": [f["key"] for f in contributing[:2]],
        "limitations": limitations,
        "warning": f"warning_{level}",
    }


def worse(a: str, b: str) -> bool:
    return LEVEL_ORDER.get(a, 0) > LEVEL_ORDER.get(b, 0)
