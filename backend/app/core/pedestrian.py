"""Pedestrian movement-state estimation.

This module does NOT read minds. It labels the *observable movement pattern* of a tracked
pedestrian over the last ~1.2 s, and reports "uncertain" whenever the evidence is thin.

States
  stationary            speed below 0.12 body-heights/s
  changing_direction    heading of the first and second half of the window differ by > 40 deg
  approaching_crossing  outside the crossing zone, getting closer, projected to reach it within 3 s
  moving_towards_road   outside the road zone, projected to enter it within 3 s
  moving_away           distance to road/crossing growing
  walking_straight      moving with a consistent heading
  uncertain             too little history, unstable tracking, noisy or irregular movement

What makes this more than tracking: the state combines the track's velocity with *scene
context* (user-drawn road and crossing zones) and a calibrated "I don't know" output.
Without zones only stationary / walking_straight / changing_direction / uncertain are possible.
"""
from __future__ import annotations

import math
from typing import Optional

from .geometry import (add, angle_between_deg, distance_point_polygon, heading_deg, norm, point_in_polygon,
                       scale, segment_enters_polygon)
from .motion import TrackHistory
from .settings import AnalysisConfig

STATES = ["walking_straight", "approaching_crossing", "moving_towards_road", "stationary",
          "changing_direction", "moving_away", "uncertain"]


def _fit_velocity(points: list[tuple[float, tuple[float, float]]]) -> Optional[tuple[float, float]]:
    if len(points) < 3:
        return None
    ts = [p[0] for p in points]
    t0 = sum(ts) / len(ts)
    den = sum((t - t0) ** 2 for t in ts)
    if den < 1e-9:
        return None
    x0 = sum(p[1][0] for p in points) / len(points)
    y0 = sum(p[1][1] for p in points) / len(points)
    vx = sum((p[0] - t0) * (p[1][0] - x0) for p in points) / den
    vy = sum((p[0] - t0) * (p[1][1] - y0) for p in points) / den
    return (vx, vy)


def estimate_state(hist: TrackHistory, cfg: AnalysisConfig, zones: dict) -> dict:
    window = hist.window(cfg.state_window_s)
    pts = [(o.t, o.foot) for o in window]
    expected = max(3, int(cfg.state_window_s * cfg.analysis_fps * 0.6))
    scale_px = hist.scale_px()
    foot = hist.last.foot
    crossing = zones.get("crossing") or []
    road = zones.get("road") or []
    in_crossing = any(point_in_polygon(foot, poly) for poly in crossing)
    in_road = any(point_in_polygon(foot, poly) for poly in road)

    base = {"in_crossing": in_crossing, "in_road": in_road, "heading_deg": None, "speed_bh": None,
            "next_dir": None, "candidate": None}

    rel = hist.reliability
    if not hist.last.detected:
        return {**base, "state": "uncertain", "confidence": 0.0, "reason": "tracking_lost"}
    if len(pts) < expected or hist.age_s < cfg.state_window_s * 0.8:
        return {**base, "state": "uncertain", "confidence": 0.0, "reason": "insufficient_history"}
    if rel < 0.5:
        return {**base, "state": "uncertain", "confidence": round(rel, 2), "reason": "unstable_tracking"}

    v = _fit_velocity(pts)
    if v is None:
        return {**base, "state": "uncertain", "confidence": 0.0, "reason": "insufficient_history"}
    speed = norm(v) / scale_px
    jitter = hist.jitter_bh(cfg.state_window_s)
    base.update({"heading_deg": round(heading_deg(v), 1), "speed_bh": round(speed, 3)})

    sample_factor = min(1.0, len(pts) / (cfg.state_window_s * cfg.analysis_fps))
    noise_factor = max(0.0, 1.0 - jitter / 0.25)  # 0.25 bh RMS residual = untrustworthy

    def finish(state: str, margin: float, reason: str) -> dict:
        conf = (0.35 + 0.65 * max(0.0, min(1.0, margin))) * sample_factor * rel * (0.5 + 0.5 * noise_factor)
        conf = round(conf, 3)
        out = {**base, "state": state, "confidence": conf, "reason": reason}
        if state not in ("stationary", "uncertain") and conf >= cfg.state_min_confidence:
            n = norm(v)
            out["next_dir"] = [round(v[0] / n, 3), round(v[1] / n, 3)]
        if conf < cfg.state_min_confidence:
            out["candidate"] = state
            out["state"] = "uncertain"
            out["reason"] = "low_confidence"
            out["next_dir"] = None
        return out

    thr = cfg.stationary_speed_bh
    if speed < thr:
        return finish("stationary", (thr - speed) / thr, "low_speed")

    # Direction change: compare the two halves of the window.
    half = len(pts) // 2
    v1, v2 = _fit_velocity(pts[:half]), _fit_velocity(pts[half:])
    if v1 and v2 and norm(v1) / scale_px > thr and norm(v2) / scale_px > thr:
        turn = angle_between_deg(v1, v2)
        if turn > cfg.direction_change_deg:
            return finish("changing_direction", (turn - cfg.direction_change_deg) / 45.0, "heading_change")

    look = add(foot, scale(v, cfg.zone_lookahead_s))
    start_foot = pts[0][1]
    if crossing and not in_crossing:
        enters = any(segment_enters_polygon(foot, look, poly) is not None for poly in crossing)
        d_now = min(distance_point_polygon(foot, poly) for poly in crossing)
        d_then = min(distance_point_polygon(start_foot, poly) for poly in crossing)
        if enters and d_then - d_now > 0.1 * scale_px:
            return finish("approaching_crossing", min(1.0, (d_then - d_now) / scale_px), "towards_crossing_zone")
    if road and not in_road and not in_crossing:
        enters = any(segment_enters_polygon(foot, look, poly) is not None for poly in road)
        if enters:
            return finish("moving_towards_road", min(1.0, speed / (3 * thr)), "towards_road_zone")
    zones_all = crossing + road
    if zones_all and not in_road and not in_crossing:
        d_now = min(distance_point_polygon(foot, poly) for poly in zones_all)
        d_then = min(distance_point_polygon(start_foot, poly) for poly in zones_all)
        if d_now - d_then > 0.3 * scale_px:
            return finish("moving_away", min(1.0, (d_now - d_then) / scale_px), "away_from_zones")

    # Heading consistency: mean resultant length of per-step headings.
    cs = sn = 0.0
    n = 0
    for (t0, p0), (t1, p1) in zip(pts, pts[1:]):
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        if math.hypot(dx, dy) < 1e-6:
            continue
        a = math.atan2(dy, dx)
        cs += math.cos(a)
        sn += math.sin(a)
        n += 1
    consistency = math.hypot(cs, sn) / n if n else 0.0
    if consistency >= 0.75:
        return finish("walking_straight", (consistency - 0.75) / 0.25 * 0.5 + 0.5, "consistent_heading")
    return {**base, "state": "uncertain", "confidence": round(consistency * 0.5, 3), "reason": "irregular_movement"}
