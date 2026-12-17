"""Pairwise potential-conflict analysis in the image plane.

For each eligible pair (a vulnerable road user + another moving road user) we compute:

  * Projected path crossing: both foot points are extrapolated with their smoothed velocities
    for `horizon_s`. If the two projected segments cross, we compute when each user would
    reach that point (ta, tb). The arrival gap |ta - tb| is a *predicted* post-encroachment
    time and is valid without calibration because it is a time, not a distance.
  * Closest point of approach (CPA) under constant velocity, with the distance expressed in
    "body-heights" of the vulnerable road user (an image-plane approximation, not metres).

A pair becomes a *candidate* only if a crossing is predicted with a small arrival gap, or the
users are closing in and will pass within `cpa_threshold_bh`. Being near each other is not
enough. Scene zones (if drawn) remove pedestrians that stay on the footpath.
"""
from __future__ import annotations

from typing import Optional

from .geometry import add, closest_point_of_approach, dist, dot, heading_deg, norm, point_in_polygon, scale, \
    segment_enters_polygon, segment_intersection, sub
from .motion import TrackHistory
from .settings import AnalysisConfig, MOTOR_VEHICLES

PAIR_RULES = {
    ("pedestrian", "two_wheeler"): "pedestrian_two_wheeler",
    ("pedestrian", "bicycle"): "pedestrian_two_wheeler",
    ("pedestrian", "car"): "pedestrian_vehicle",
    ("pedestrian", "bus"): "pedestrian_vehicle",
    ("pedestrian", "truck"): "pedestrian_vehicle",
    ("two_wheeler", "car"): "two_wheeler_vehicle",
    ("two_wheeler", "bus"): "two_wheeler_vehicle",
    ("two_wheeler", "truck"): "two_wheeler_vehicle",
    ("bicycle", "car"): "two_wheeler_vehicle",
    ("bicycle", "bus"): "two_wheeler_vehicle",
    ("bicycle", "truck"): "two_wheeler_vehicle",
}


def order_pair(a: TrackHistory, b: TrackHistory) -> Optional[tuple[TrackHistory, TrackHistory, str]]:
    """Return (vulnerable_user, other_user, interaction) or None if the pair is not analysed."""
    ca, cb = a.category, b.category
    if (ca, cb) in PAIR_RULES:
        return a, b, PAIR_RULES[(ca, cb)]
    if (cb, ca) in PAIR_RULES:
        return b, a, PAIR_RULES[(cb, ca)]
    return None


def analyse_pair(a: TrackHistory, b: TrackHistory, interaction: str, cfg: AnalysisConfig, zones: dict) -> Optional[dict]:
    vw = cfg.velocity_window_s
    va = a.velocity(vw)
    vb = b.velocity(vw)
    if va is None or vb is None:
        return None
    pa = a.smoothed_position(vw)
    pb = b.smoothed_position(vw)
    scale_px = a.scale_px()
    sa = norm(va) / scale_px
    sb = norm(vb) / scale_px
    H = cfg.horizon_s
    moving_a = sa >= cfg.stationary_speed_bh
    moving_b = sb >= (cfg.min_vehicle_speed_bh if b.category in MOTOR_VEHICLES else cfg.stationary_speed_bh)
    if not moving_b and not moving_a:
        return None

    # Scene context: a pedestrian who stays off the road is not in a conflict with traffic.
    road = zones.get("road") or []
    crossing = zones.get("crossing") or []
    zones_defined = bool(road or crossing)
    if a.category == "pedestrian" and zones_defined:
        on_road = any(point_in_polygon(pa, p) for p in road + crossing)
        heading_in = moving_a and any(
            segment_enters_polygon(pa, add(pa, scale(va, H)), p) is not None for p in road + crossing)
        if not on_road and not heading_in:
            return None
    in_crossing = any(point_in_polygon(pa, p) for p in crossing)

    gap = t_conflict = ta = tb = None
    point = None
    if moving_a and moving_b:
        hit = segment_intersection(pa, add(pa, scale(va, H)), pb, add(pb, scale(vb, H)))
        if hit is not None:
            point = hit[2]
            ta = dist(pa, point) / norm(va)
            tb = dist(pb, point) / norm(vb)
            gap = abs(ta - tb)
            t_conflict = min(ta, tb)

    t_cpa, d_cpa_px = closest_point_of_approach(pa, va, pb, vb, H)
    d_cpa = d_cpa_px / scale_px
    d_now = dist(pa, pb) / scale_px
    closing = dot(sub(pb, pa), sub(vb, va)) < 0

    crossing_candidate = gap is not None and gap <= cfg.gap_threshold_s and t_conflict <= H
    close_pass_candidate = closing and moving_b and d_cpa <= cfg.cpa_threshold_bh and t_cpa <= H
    candidate = crossing_candidate or close_pass_candidate
    mechanism = "path_crossing" if crossing_candidate else ("close_pass" if close_pass_candidate else None)

    return {
        "a_id": a.track_id, "b_id": b.track_id, "cat_a": a.category, "cat_b": b.category,
        "interaction": interaction, "mechanism": mechanism, "candidate": candidate,
        "gap_s": None if gap is None else round(gap, 3),
        "t_conflict_s": None if t_conflict is None else round(t_conflict, 3),
        "ta_s": None if ta is None else round(ta, 3), "tb_s": None if tb is None else round(tb, 3),
        "conflict_point": None if point is None else [round(point[0], 1), round(point[1], 1)],
        "t_cpa_s": round(t_cpa, 3), "d_cpa_bh": round(d_cpa, 3), "d_now_bh": round(d_now, 3),
        "speed_a_bh": round(sa, 3), "speed_b_bh": round(sb, 3),
        "heading_a": round(heading_deg(va), 1), "heading_b": round(heading_deg(vb), 1),
        "pa": [round(pa[0], 1), round(pa[1], 1)], "pb": [round(pb[0], 1), round(pb[1], 1)],
        "va": [round(va[0], 1), round(va[1], 1)], "vb": [round(vb[0], 1), round(vb[1], 1)],
        "scale_px": round(scale_px, 1), "in_crossing": in_crossing, "zones_defined": zones_defined,
    }
