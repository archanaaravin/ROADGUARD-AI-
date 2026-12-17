"""Unit tests for the analysis engine (no web server, no database).

Run from the backend folder:  python -m pytest -q
"""
import math

import pytest

from app.core.conflict import analyse_pair, order_pair
from app.core.explain import explain_event
from app.core.geometry import closest_point_of_approach, point_in_polygon, polyline_crossings, segment_intersection
from app.core.motion import Observation, TrackHistory, TrackManager
from app.core.nearmiss import EventManager
from app.core.pedestrian import estimate_state
from app.core.risk import RiskInput, assess
from app.core.settings import AnalysisConfig

CFG = AnalysisConfig()


# ----------------------------------------------------------------------------------- helpers
def make_track(tid, label, positions, fps=15.0, h=100.0, w=40.0, drop=()):
    """positions: list of foot points (x, y) per frame. Frames listed in `drop` are missed detections."""
    tr = TrackHistory(track_id=tid, first_frame=0, first_t=0.0)
    for i, (x, y) in enumerate(positions):
        t = i / fps
        box = (x - w / 2, y - h, x + w / 2, y)
        tr.add(Observation(i, t, box, 0.0 if i in drop else 0.85, i not in drop), label)
    return tr


def linear(p0, v, n, fps=15.0):
    return [(p0[0] + v[0] * i / fps, p0[1] + v[1] * i / fps) for i in range(n)]


# ----------------------------------------------------------------------------------- geometry
def test_segment_intersection_and_parallel():
    hit = segment_intersection((0, 0), (10, 0), (5, -5), (5, 5))
    assert hit is not None and hit[2] == pytest.approx((5, 0))
    assert segment_intersection((0, 0), (10, 0), (0, 1), (10, 1)) is None


def test_cpa():
    t, d = closest_point_of_approach((0, 0), (1, 0), (10, 1), (-1, 0), horizon=10)
    assert t == pytest.approx(5.0) and d == pytest.approx(1.0)


def test_polyline_crossings_gives_times():
    a = [(0.0, (0, 0)), (1.0, (10, 0))]
    b = [(2.0, (5, -5)), (3.0, (5, 5))]
    c = polyline_crossings(a, b)
    assert len(c) == 1 and c[0]["time_a"] == pytest.approx(0.5) and c[0]["time_b"] == pytest.approx(2.5)


def test_point_in_polygon():
    sq = [(0, 0), (10, 0), (10, 10), (0, 10)]
    assert point_in_polygon((5, 5), sq) and not point_in_polygon((15, 5), sq)


# ----------------------------------------------------------------------------------- risk engine
def test_risk_high_for_small_pet():
    r = assess(RiskInput(time_gap_s=0.4, time_gap_kind="observed_pet", t_conflict_s=1.0, min_sep=0.3,
                         ped_state="approaching_crossing", persistence_s=1.0, det_conf=0.85, track_rel=0.95), CFG)
    assert r["level"] == "high" and r["severity"] >= CFG.high_threshold


def test_risk_low_for_large_gap():
    r = assess(RiskInput(time_gap_s=4.0, t_conflict_s=5.0, min_sep=4.0, ped_state="moving_away",
                         persistence_s=1.0, det_conf=0.85, track_rel=0.95), CFG)
    assert r["level"] == "low"


def test_low_confidence_becomes_uncertain_but_keeps_indicative_level():
    r = assess(RiskInput(time_gap_s=0.4, t_conflict_s=1.0, min_sep=0.3, persistence_s=0.1, det_conf=0.3, track_rel=0.2), CFG)
    assert r["level"] == "uncertain" and r["indicative_level"] == "high"
    assert r["confidence"] < CFG.uncertain_confidence


def test_severity_confidence_reliability_are_separate():
    a = assess(RiskInput(time_gap_s=0.5, t_conflict_s=1.0, min_sep=0.5, det_conf=0.9, track_rel=0.9, persistence_s=1), CFG)
    b = assess(RiskInput(time_gap_s=0.5, t_conflict_s=1.0, min_sep=0.5, det_conf=0.4, track_rel=0.5, persistence_s=1), CFG)
    assert a["severity"] == b["severity"]          # evidence quality does not change severity
    assert a["confidence"] > b["confidence"]       # ...it changes confidence
    assert b["tracking_reliability"] == 0.5


def test_missing_factors_are_not_counted_as_safe():
    r = assess(RiskInput(time_gap_s=0.5, t_conflict_s=None, min_sep=None, det_conf=0.9, track_rel=0.9, persistence_s=1), CFG)
    assert "few_measurements" in r["limitations"] and r["level"] == "uncertain"
    assert r["severity"] == pytest.approx(1.0)     # weights re-normalised over the measured factor


def test_factor_contributions_sum_to_severity():
    r = assess(RiskInput(time_gap_s=1.2, t_conflict_s=2.0, min_sep=1.0, ped_state="walking_straight",
                         det_conf=0.8, track_rel=0.9, persistence_s=1), CFG)
    assert sum(f["contribution"] or 0 for f in r["factors"]) == pytest.approx(r["severity"], abs=1e-3)


# ----------------------------------------------------------------------------------- conflicts
def test_crossing_paths_with_small_gap_is_candidate():
    ped = make_track(1, "pedestrian", linear((500, 400), (0, -60), 15))        # walks up the image
    veh = make_track(2, "car", linear((200, 340), (250, 0), 15), h=80, w=120)  # drives right
    a, b, inter = order_pair(ped, veh)
    snap = analyse_pair(a, b, inter, CFG, {})
    assert snap["candidate"] and snap["mechanism"] == "path_crossing" and snap["gap_s"] < CFG.gap_threshold_s


def test_parallel_movement_is_not_a_conflict():
    ped = make_track(1, "pedestrian", linear((100, 500), (60, 0), 15))
    veh = make_track(2, "car", linear((100, 300), (250, 0), 15), h=80, w=120)
    a, b, inter = order_pair(ped, veh)
    snap = analyse_pair(a, b, inter, CFG, {})
    assert snap is None or not snap["candidate"]


def test_pedestrian_staying_on_footpath_is_filtered_by_zones():
    zones = {"road": [[(0, 250), (2000, 250), (2000, 420), (0, 420)]], "crossing": []}
    ped = make_track(1, "pedestrian", [(500, 470)] * 15)                    # standing on the footpath
    veh = make_track(2, "car", linear((200, 400), (300, 0), 15), h=80, w=120)
    a, b, inter = order_pair(ped, veh)
    assert analyse_pair(a, b, inter, CFG, zones) is None


def test_vehicle_vehicle_pairs_are_ignored():
    assert order_pair(make_track(1, "car", [(0, 0)] * 5), make_track(2, "bus", [(0, 0)] * 5)) is None


# ----------------------------------------------------------------------------------- pedestrian states
def test_state_stationary():
    tr = make_track(1, "pedestrian", [(300, 400)] * 25)
    assert estimate_state(tr, CFG, {})["state"] == "stationary"


def test_state_walking_straight():
    tr = make_track(1, "pedestrian", linear((100, 400), (90, 0), 25))
    assert estimate_state(tr, CFG, {})["state"] == "walking_straight"


def test_state_direction_change():
    pts = linear((100, 400), (100, 0), 10) + linear((190, 400), (0, -100), 15)
    tr = make_track(1, "pedestrian", pts)
    assert estimate_state(tr, CFG, {})["state"] == "changing_direction"


def test_state_approaching_crossing():
    zones = {"crossing": [[(400, 300), (500, 300), (500, 380), (400, 380)]], "road": []}
    tr = make_track(1, "pedestrian", linear((450, 520), (0, -60), 25))
    assert estimate_state(tr, CFG, zones)["state"] == "approaching_crossing"


def test_state_uncertain_with_short_history():
    tr = make_track(1, "pedestrian", linear((100, 400), (90, 0), 5))
    out = estimate_state(tr, CFG, {})
    assert out["state"] == "uncertain" and out["reason"] == "insufficient_history"


def test_state_uncertain_when_tracking_lost():
    tr = make_track(1, "pedestrian", linear((100, 400), (90, 0), 25), drop={24})
    assert estimate_state(tr, CFG, {})["reason"] == "tracking_lost"


# ----------------------------------------------------------------------------------- event manager
def run_events(tracks, n, fps=15.0, zones=None):
    """Feed per-frame track snapshots through TrackManager + EventManager like the pipeline does."""
    mgr = TrackManager(CFG)
    ev = EventManager(CFG, zones or {})
    finished = {}
    lookup = lambda tid: mgr.live.get(tid) or finished.get(tid)  # noqa: E731
    out = []
    for i in range(n):
        t = i / fps
        obs = [{"id": tid, "box": box, "conf": 0.85, "label": lab} for tid, lab, fn in tracks if (box := fn(i)) is not None]
        for r in mgr.update(i, t, obs):
            finished[r.track_id] = r
        out += ev.update(t, i, mgr.eligible(), {}, lookup)
    for r in mgr.close_all():
        finished[r.track_id] = r
    out += ev.flush(n / fps + 2, lookup)
    return out


def box_at(p0, v, fps=15.0, h=100, w=40, until=None):
    def f(i):
        if until is not None and i > until:
            return None
        x, y = p0[0] + v[0] * i / fps, p0[1] + v[1] * i / fps
        return (x - w / 2, y - h, x + w / 2, y)
    return f


def test_near_miss_detected_with_observed_pet():
    # Pedestrian crosses x=600 line... vehicle passes point (600, 400) ~0.5 s after the pedestrian.
    ped = (1, "pedestrian", box_at((600, 520), (0, -80)))          # reaches y=400 at t=1.5 s
    veh = (2, "car", box_at((600 - 300 * 2.0, 400), (300, 0), h=80, w=120))  # reaches x=600 at t=2.0 s
    events = run_events([ped, veh], 60)
    assert len(events) == 1
    e = events[0]
    assert e["kind"] == "potential_near_miss"
    assert e["metrics"]["observed_pet_s"] == pytest.approx(0.5, abs=0.15)


def test_large_gap_is_not_a_near_miss():
    ped = (1, "pedestrian", box_at((600, 520), (0, -80)))          # at y=400 at t=1.5 s
    veh = (2, "car", box_at((600 - 300 * 4.5, 400), (300, 0), h=80, w=120))  # at x=600 at t=4.5 s
    events = run_events([ped, veh], 90)
    assert all(e["kind"] != "potential_near_miss" for e in events)


def test_no_duplicate_events_for_one_interaction():
    ped = (1, "pedestrian", box_at((600, 520), (0, -80)))
    veh = (2, "car", box_at((600 - 300 * 2.0, 400), (300, 0), h=80, w=120))
    assert len(run_events([ped, veh], 60)) == 1


def test_explanation_matches_engine_output():
    ped = (1, "pedestrian", box_at((600, 520), (0, -80)))
    veh = (2, "car", box_at((0, 400), (300, 0), h=80, w=120))
    e = run_events([ped, veh], 60)[0]
    for lang in ("en", "ta", "hi"):
        ex = explain_event(e, lang)
        assert ex["grounding"]["severity"] == e["risk"]["severity"]
        assert f"{e['metrics']['observed_pet_s']:.2f}" in " ".join(f["text"] for f in ex["factors"])
        assert ex["uncertainty"], "every explanation states its limitations"
