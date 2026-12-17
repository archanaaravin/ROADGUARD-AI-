"""Event manager: turns per-frame conflict candidates into stored events.

Life-cycle of one pair of road users:

  candidate seen ──(persists >= persistence_s)──► event OPEN ──(absent > release_s)──► CLOSED
       ▲                                                                                   │
       └─────────────── cooldown_s (no duplicate events for the same pair) ◄── FINALISED ◄─┘
                                                                     (after finalize_delay_s)

At finalisation we look back at what actually happened:
  * observed PET: where the two observed foot-point paths cross, the time between the first
    user leaving that point and the second user arriving;
  * observed minimum separation (body-heights, image-plane approximation).

An event is labelled
  "potential_near_miss" - observed PET <= pet_near_miss_s or separation <= min_sep_near_miss_bh,
                          AND evidence confidence is sufficient;
  "potential_conflict"  - otherwise.
Neither label claims a real-world near miss happened; a human reviewer can mark an event as
"confirmed" or "dismissed" in the UI. That review is stored separately.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Optional

from .conflict import analyse_pair, order_pair
from .geometry import dist, polyline_crossings
from .motion import TrackHistory
from .risk import RiskInput, assess
from .settings import AnalysisConfig


@dataclass
class _Pair:
    first_t: Optional[float] = None
    last_t: Optional[float] = None
    active: Optional[dict] = None
    cooldown_until: float = -1e9


@dataclass
class EventManager:
    cfg: AnalysisConfig
    zones: dict
    on_peak: Optional[Callable[[dict], None]] = None   # called when an open event reaches a new peak
    pairs: dict = field(default_factory=dict)
    pending: list = field(default_factory=list)        # closed events waiting for finalisation
    events: list = field(default_factory=list)         # finalised events
    candidates_seen: int = 0
    _counter: int = 0

    # ------------------------------------------------------------------ per frame
    def update(self, t: float, frame: int, tracks: list[TrackHistory], states: dict[int, dict],
               lookup: Callable[[int], Optional[TrackHistory]]) -> list[dict]:
        cfg = self.cfg
        seen_pairs = set()
        for i in range(len(tracks)):
            for j in range(i + 1, len(tracks)):
                ordered = order_pair(tracks[i], tracks[j])
                if ordered is None:
                    continue
                a, b, interaction = ordered
                key = (a.track_id, b.track_id)
                seen_pairs.add(key)
                snap = analyse_pair(a, b, interaction, cfg, self.zones)
                ps = self.pairs.setdefault(key, _Pair())
                if snap and snap["candidate"]:
                    self.candidates_seen += 1
                    if ps.first_t is None or (ps.last_t is not None and t - ps.last_t > 0.25 and not ps.active):
                        ps.first_t = t
                    ps.last_t = t
                    if ps.active is None and t >= ps.cooldown_until and t - ps.first_t >= cfg.persistence_s - 1e-9:
                        ps.active = self._open(snap, t, frame, ps.first_t)
                    if ps.active is not None:
                        self._update_active(ps.active, snap, t, frame, a, b, states)
                else:
                    if ps.active is None and ps.last_t is not None and t - ps.last_t > 0.25:
                        ps.first_t = None
                    if ps.active is not None and t - ps.last_t > cfg.release_s:
                        self._close(ps, t)
        # Pairs whose tracks disappeared while active.
        for key, ps in self.pairs.items():
            if ps.active is not None and key not in seen_pairs and (lookup(key[0]) is None or lookup(key[1]) is None
                                                                     or t - (ps.last_t or t) > cfg.release_s):
                self._close(ps, t)

        done = []
        for ev in list(self.pending):
            if t < ev["_finalize_at"]:
                continue
            a, b = lookup(ev["track_a"]), lookup(ev["track_b"])
            both_live = a is not None and b is not None and a.last.t >= t - 1e-6 and b.last.t >= t - 1e-6
            if both_live and t < ev["_closed_t"] + cfg.finalize_max_wait_s and self._observed(ev, a, b, t)["pet_s"] is None:
                continue  # one of them has not reached the crossing point yet: keep watching
            self.pending.remove(ev)
            fin = self._finalize(ev, lookup, t)
            if fin:
                done.append(fin)
        return done

    def flush(self, t: float, lookup: Callable[[int], Optional[TrackHistory]]) -> list[dict]:
        for ps in self.pairs.values():
            if ps.active is not None:
                self._close(ps, t)
        done = []
        for ev in self.pending:
            fin = self._finalize(ev, lookup, t)
            if fin:
                done.append(fin)
        self.pending.clear()
        return done

    # ------------------------------------------------------------------ internals
    def _open(self, snap: dict, t: float, frame: int, first_t: float) -> dict:
        self._counter += 1
        return {"_key": self._counter,
            "track_a": snap["a_id"], "track_b": snap["b_id"], "cat_a": snap["cat_a"], "cat_b": snap["cat_b"],
            "interaction": snap["interaction"], "t_start": round(first_t, 3), "frame_start": frame,
            "t_open": t, "samples": 0, "peak": None, "mechanisms": set(), "_last_t": t, "_last_frame": frame,
        }

    def _risk_from_snapshot(self, snap: dict, a: TrackHistory, b: TrackHistory, state: Optional[dict],
                            persistence: float) -> dict:
        det = min(a.mean_conf or 0.0, b.mean_conf or 0.0) if a.hits and b.hits else None
        return assess(RiskInput(
            time_gap_s=snap["gap_s"], time_gap_kind="predicted_gap", t_conflict_s=snap["t_conflict_s"] if snap["t_conflict_s"] is not None else snap["t_cpa_s"],
            min_sep=snap["d_cpa_bh"], sep_unit="bh", ped_state=(state or {}).get("state"),
            in_crossing=snap["in_crossing"], persistence_s=persistence, det_conf=det,
            track_rel=min(a.reliability, b.reliability), zones_defined=snap["zones_defined"],
        ), self.cfg)

    def _update_active(self, ev: dict, snap: dict, t: float, frame: int, a: TrackHistory, b: TrackHistory,
                       states: dict) -> None:
        ev["samples"] += 1
        ev["_last_t"] = t
        ev["_last_frame"] = frame
        if snap["mechanism"]:
            ev["mechanisms"].add(snap["mechanism"])
        state = states.get(a.track_id) if a.category == "pedestrian" else None
        risk = self._risk_from_snapshot(snap, a, b, state, t - ev["t_start"])
        if ev["peak"] is None or risk["severity"] > ev["peak"]["risk"]["severity"]:
            ev["peak"] = {"t": round(t, 3), "frame": frame, "snap": snap, "risk": risk,
                          "ped_state": state, "box_a": list(a.last.box), "box_b": list(b.last.box)}
            if self.on_peak:
                self.on_peak(ev)

    def _close(self, ps: _Pair, t: float) -> None:
        ev = ps.active
        ps.active = None
        ps.first_t = None
        ps.cooldown_until = t + self.cfg.cooldown_s
        ev["t_end"] = round(ev["_last_t"], 3)
        ev["frame_end"] = ev["_last_frame"]
        ev["_finalize_at"] = t + self.cfg.finalize_delay_s
        ev["_closed_t"] = t
        self.pending.append(ev)

    def _observed(self, ev: dict, a: TrackHistory, b: TrackHistory, t_now: float) -> dict:
        t0 = ev["t_start"] - 2.0
        t1 = t_now
        path_a = a.timed_path(t0, t1)
        path_b = b.timed_path(t0, t1)
        crossings = polyline_crossings(path_a, path_b)
        pet = first = None
        cross_pt = None
        if crossings:
            ref = (ev["peak"] or {}).get("snap", {}).get("conflict_point")
            if ref:
                crossings.sort(key=lambda c: dist(c["point"], tuple(ref)))
            else:
                crossings.sort(key=lambda c: abs(c["time_a"] - c["time_b"]))
            c = crossings[0]
            pet = abs(c["time_a"] - c["time_b"])
            first = "a" if c["time_a"] < c["time_b"] else "b"
            cross_pt = [round(c["point"][0], 1), round(c["point"][1], 1)]

        # Observed minimum separation on frames where both were present.
        pa = {p[0]: p for p in a.all_points if t0 <= p[1] <= t1}
        scale_px = a.scale_px()
        min_sep = None
        min_frame = None
        det_a, det_b, n_a, n_b, hit_a, hit_b = [], [], 0, 0, 0, 0
        for p in b.all_points:
            if not (t0 <= p[1] <= t1):
                continue
            n_b += 1
            hit_b += p[7]
            if p[7]:
                det_b.append(p[6])
            q = pa.get(p[0])
            if q is None:
                continue
            d = dist(((q[2] + q[4]) / 2, q[5]), ((p[2] + p[4]) / 2, p[5])) / scale_px
            if min_sep is None or d < min_sep:
                min_sep, min_frame = d, p[0]
        for q in pa.values():
            n_a += 1
            hit_a += q[7]
            if q[7]:
                det_a.append(q[6])
        rel_a = hit_a / n_a if n_a else 0.0
        rel_b = hit_b / n_b if n_b else 0.0
        conf_a = sum(det_a) / len(det_a) if det_a else None
        conf_b = sum(det_b) / len(det_b) if det_b else None
        return {
            "pet_s": None if pet is None else round(pet, 3), "first": first, "crossing_point": cross_pt,
            "min_sep_bh": None if min_sep is None else round(min_sep, 3), "min_sep_frame": min_frame,
            "reliability": round(min(rel_a, rel_b), 3),
            "det_conf": None if conf_a is None or conf_b is None else round(min(conf_a, conf_b), 3),
            "scale_px": round(scale_px, 1),
        }

    def _finalize(self, ev: dict, lookup: Callable[[int], Optional[TrackHistory]], t_now: float) -> Optional[dict]:
        a, b = lookup(ev["track_a"]), lookup(ev["track_b"])
        if a is None or b is None or ev["peak"] is None:
            return None
        obs = self._observed(ev, a, b, t_now)
        peak = ev["peak"]
        snap = peak["snap"]
        state = (peak.get("ped_state") or {})
        persistence = max(0.0, ev["t_end"] - ev["t_start"])
        time_gap = obs["pet_s"] if obs["pet_s"] is not None else snap["gap_s"]
        gap_kind = "observed_pet" if obs["pet_s"] is not None else "predicted_gap"
        min_sep = obs["min_sep_bh"] if obs["min_sep_bh"] is not None else snap["d_cpa_bh"]
        risk = assess(RiskInput(
            time_gap_s=time_gap, time_gap_kind=gap_kind,
            t_conflict_s=snap["t_conflict_s"] if snap["t_conflict_s"] is not None else snap["t_cpa_s"],
            min_sep=min_sep, sep_unit="bh", ped_state=state.get("state"), in_crossing=snap["in_crossing"],
            persistence_s=persistence, det_conf=obs["det_conf"], track_rel=obs["reliability"],
            zones_defined=snap["zones_defined"],
        ), self.cfg)

        near_miss_evidence = ((obs["pet_s"] is not None and obs["pet_s"] <= self.cfg.pet_near_miss_s) or
                              (obs["min_sep_bh"] is not None and obs["min_sep_bh"] <= self.cfg.min_sep_near_miss_bh))
        kind = "potential_near_miss" if near_miss_evidence and risk["level"] != "uncertain" else "potential_conflict"
        if kind == "potential_conflict" and risk["level"] == "low" and not self.cfg.store_low_risk:
            return None

        mechanism = "path_crossing" if "path_crossing" in ev["mechanisms"] else "close_pass"
        if obs["pet_s"] is not None:
            mechanism = "path_crossing"
        out = {
            "track_a": ev["track_a"], "track_b": ev["track_b"], "cat_a": ev["cat_a"], "cat_b": ev["cat_b"],
            "interaction": ev["interaction"], "mechanism": mechanism, "kind": kind,
            "t_start": ev["t_start"], "t_end": ev["t_end"], "t_peak": peak["t"],
            "frame_start": ev["frame_start"], "frame_end": ev["frame_end"], "frame_peak": peak["frame"],
            "risk": risk,
            "near_miss_evidence": near_miss_evidence,
            "metrics": {
                "observed_pet_s": obs["pet_s"], "first_through": obs["first"], "observed_crossing_point": obs["crossing_point"],
                "observed_min_sep_bh": obs["min_sep_bh"], "predicted_gap_s": snap["gap_s"],
                "t_conflict_s": snap["t_conflict_s"], "t_cpa_s": snap["t_cpa_s"], "d_cpa_bh": snap["d_cpa_bh"],
                "predicted_conflict_point": snap["conflict_point"], "speed_a_bh": snap["speed_a_bh"],
                "speed_b_bh": snap["speed_b_bh"], "heading_a": snap["heading_a"], "heading_b": snap["heading_b"],
                "pa": snap["pa"], "pb": snap["pb"], "va": snap["va"], "vb": snap["vb"],
                "scale_px": obs["scale_px"], "persistence_s": round(persistence, 2), "samples": ev["samples"],
                "in_crossing": snap["in_crossing"], "zones_defined": snap["zones_defined"],
            },
            "ped_state": state or None,
            "box_a": peak["box_a"], "box_b": peak["box_b"], "_peak_key": ev["_key"],
        }
        self.events.append(out)
        return out
