"""What-If Safety Simulator: a simplified, documented kinematic model.

This is NOT a physics-based traffic simulator. Every assumption is explicit:

  A1  Road users are points with a safety radius, moving at constant speed along a heading.
  A2  A pedestrian may make one instant heading change at `turn_at_s` (what-if: changes direction).
  A3  Metric scenarios only: a driver yields to a pedestrian who is inside, or within 1 m of and
      heading into, the marked crossing, *if the driver can see them*. Visible = within the sight
      distance (80 m x visibility) and the straight sight line does not pass through a parked
      vehicle's rectangle (edge contact counts as blocked).
  A4  After a perception-reaction time (default 1.5 s) the driver brakes at a constant
      deceleration (default 6 m/s^2) until stopped, waits until the pedestrian has left the
      vehicle's lane, then accelerates back at 2 m/s^2.
  A5  Scenarios loaded from an analysed video event are in image pixels: no yielding (no
      physical model), speeds are scaled with factors, distances reported in body-heights.

Outputs per vulnerable-road-user pair: simulated post-encroachment time (PET), closest
separation, time to the conflict point, whether the vehicle could stop before it, and a risk
assessment from the same engine used for video events. Results are hypothetical.
"""
from __future__ import annotations

import copy
import math
from typing import Optional

from .geometry import dist, point_in_polygon, polyline_crossings, segment_intersection
from .risk import LEVEL_ORDER, RiskInput, assess
from .settings import AnalysisConfig

KMH = 3.6
SIGHT_RANGE_M = 80.0

# ------------------------------------------------------------------------------------ presets
ROAD_Y = (0.0, 9.0)
NEAR_LANE_Y = 3.5
FAR_LANE_Y = 7.25
CROSSING = [[-2.0, 0.0], [2.0, 0.0], [2.0, 9.0], [-2.0, 9.0]]
ROAD_POLY = [[-60.0, 0.0], [60.0, 0.0], [60.0, 9.0], [-60.0, 9.0]]


def _base_metric(title: str, description: str, agents: list, parked: list, duration: float = 9.0) -> dict:
    return {
        "units": "m", "title": title, "description": description, "duration": duration,
        "bounds": [-38.0, -3.5, 16.0, 12.5], "zones": {"road": [ROAD_POLY], "crossing": [CROSSING]},
        "agents": agents, "parked": parked, "lanes": [NEAR_LANE_Y, FAR_LANE_Y],
        "params": {
            "vehicle_speed_kmh": round(agents[1]["speed"] * KMH, 1), "ped_speed_mps": agents[0]["speed"],
            "ped_heading_change_deg": 0.0, "ped_turn_at_s": 2.5, "ped_start_delay_s": agents[0]["start_delay_s"],
            "visibility": 1.0, "tracking_confidence": 0.9, "detection_confidence": 0.85,
            "use_crossing": agents[0]["x"] == 0.0, "parked_van": bool(parked), "extra_road_user": False,
            "driver_yields": True, "reaction_time_s": 1.5, "decel_mps2": 6.0,
        },
    }


def preset_scenarios() -> dict[str, dict]:
    child = {"id": "P", "category": "pedestrian", "label": "Child", "x": 0.0, "y": -1.0, "heading_deg": 90.0,
             "speed": 1.3, "start_delay_s": 1.0, "radius": 0.3, "role": "pedestrian"}
    scooter = {"id": "V", "category": "two_wheeler", "label": "Scooter", "x": -42.0, "y": NEAR_LANE_Y, "heading_deg": 0.0,
               "speed": 30 / KMH, "start_delay_s": 0.0, "radius": 0.6, "role": "vehicle"}
    van = {"id": "van", "x0": -9.0, "y0": 0.2, "x1": -3.0, "y1": 2.0, "label": "Parked van"}
    school = _base_metric("School crossing: child and scooter",
                          "A child crosses at the zebra outside a school gate; a scooter approaches in the near lane. "
                          "A parked van at the pickup point can hide the child from the rider.",
                          [child, scooter], [van])
    adult = {"id": "P", "category": "pedestrian", "label": "Pedestrian", "x": 12.0, "y": 10.0, "heading_deg": 270.0,
             "speed": 1.5, "start_delay_s": 0.5, "radius": 0.3, "role": "pedestrian"}
    car = {"id": "V", "category": "car", "label": "Car", "x": -40.0, "y": NEAR_LANE_Y, "heading_deg": 0.0,
           "speed": 40 / KMH, "start_delay_s": 0.0, "radius": 1.2, "role": "vehicle"}
    mid = _base_metric("Mid-block crossing: pedestrian and car",
                       "A pedestrian crosses 12 m away from the zebra while a car approaches. "
                       "Try 'pedestrian uses the crossing' to see the effect of the marked crossing.",
                       [adult, car], [], duration=9.0)
    mid["params"]["use_crossing"] = False
    for s in (school, mid):
        s["params_default"] = copy.deepcopy(s["params"])
    return {"school_crossing": school, "mid_block": mid}


def scenario_from_event(ev: dict, zones_px: dict, back_s: float = 2.5) -> dict:
    """Image-plane scenario rebuilt from an analysed event (positions/velocities at the event peak)."""
    m = ev["metrics"]
    scale_px = m.get("scale_px") or 100.0
    agents = []
    for key, role in (("a", "pedestrian"), ("b", "vehicle")):
        p, v = m["p" + key], m["v" + key]
        speed = math.hypot(v[0], v[1])
        agents.append({
            "id": "P" if role == "pedestrian" else "V", "category": ev["cat_" + key],
            "label": f"#{ev['track_' + key]} {ev['cat_' + key].replace('_', '-')}",
            "x": p[0] - v[0] * back_s, "y": p[1] - v[1] * back_s,
            "heading_deg": math.degrees(math.atan2(v[1], v[0])), "speed": speed, "start_delay_s": 0.0,
            "radius": (0.25 if ev["cat_" + key] == "pedestrian" else 0.5) * scale_px, "role": role,
        })
    xs = [a["x"] for a in agents] + [m["pa"][0], m["pb"][0]]
    ys = [a["y"] for a in agents] + [m["pa"][1], m["pb"][1]]
    pad = 2 * scale_px
    risk = ev["risk"]
    return {
        "units": "px", "title": f"From event #{ev.get('id', '?')}: {ev['interaction'].replace('_', ' ')}",
        "description": "Rebuilt from the analysed video event with constant-velocity motion in image pixels. "
                       "No driver behaviour model is applied in image space.",
        "duration": back_s * 2.2, "scale_px": scale_px,
        "bounds": [min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad], "zones": zones_px,
        "agents": agents, "parked": [], "lanes": [],
        "params": {
            "vehicle_speed_factor": 1.0, "ped_speed_factor": 1.0, "ped_heading_change_deg": 0.0,
            "ped_turn_at_s": back_s * 0.6, "ped_start_delay_s": 0.0,
            "visibility": 1.0, "tracking_confidence": round(risk.get("tracking_reliability") or 0.8, 2),
            "detection_confidence": round(risk.get("detection_confidence") or 0.7, 2), "extra_road_user": False,
        },
        "source_event_id": ev.get("id"),
    }


# ------------------------------------------------------------------------------------ helpers
def _sight_blocked(a: tuple, b: tuple, parked: list) -> bool:
    for r in parked:
        corners = [(r["x0"], r["y0"]), (r["x1"], r["y0"]), (r["x1"], r["y1"]), (r["x0"], r["y1"])]
        if any(r["x0"] <= p[0] <= r["x1"] and r["y0"] <= p[1] <= r["y1"] for p in (a, b)):
            return True
        for i in range(4):
            if segment_intersection(a, b, corners[i], corners[(i + 1) % 4]) is not None:
                return True
    return False


def apply_params(scn: dict, params: dict) -> dict:
    """Return a copy of the scenario with what-if parameters applied to its agents."""
    s = copy.deepcopy(scn)
    p = {**scn["params"], **(params or {})}
    s["params"] = p
    ped = next(a for a in s["agents"] if a["role"] == "pedestrian")
    veh = next(a for a in s["agents"] if a["role"] == "vehicle")
    if s["units"] == "m":
        veh["speed"] = max(0.0, float(p["vehicle_speed_kmh"])) / KMH
        ped["speed"] = max(0.0, float(p["ped_speed_mps"]))
        if p.get("use_crossing") and abs(ped["x"]) > 2.0:
            ped["x"] = 0.0          # same pedestrian, now crossing at the zebra
        elif not p.get("use_crossing") and abs(ped["x"]) <= 2.0:
            ped["x"] = 8.0          # crossing mid-block, 6 m past the zebra edge
        if not p.get("parked_van"):
            s["parked"] = []
        elif not s["parked"]:
            s["parked"] = [{"id": "van", "x0": -9.0, "y0": 0.2, "x1": -3.0, "y1": 2.0, "label": "Parked van"}]
    else:
        veh["speed"] *= max(0.0, float(p["vehicle_speed_factor"]))
        ped["speed"] *= max(0.0, float(p["ped_speed_factor"]))
    ped["start_delay_s"] = max(0.0, float(p["ped_start_delay_s"]))
    ped["turn_at_s"] = float(p["ped_turn_at_s"])
    ped["turn_deg"] = float(p["ped_heading_change_deg"])
    if p.get("extra_road_user"):
        extra = copy.deepcopy(veh)
        extra["id"] = "X"
        extra["role"] = "extra"
        if s["units"] == "m":
            extra.update({"category": "car", "label": "Extra car (far lane)", "y": FAR_LANE_Y, "heading_deg": 180.0,
                          "x": 40.0, "speed": 35 / KMH, "radius": 1.2})
        else:
            lag = 1.2 * veh["speed"]
            h = math.radians(veh["heading_deg"])
            extra.update({"label": "Extra vehicle (following)", "x": veh["x"] - lag * math.cos(h),
                          "y": veh["y"] - lag * math.sin(h)})
        s["agents"].append(extra)
    return s


# ------------------------------------------------------------------------------------ simulate
def simulate(scn: dict, params: Optional[dict] = None, cfg: Optional[AnalysisConfig] = None) -> dict:
    cfg = cfg or AnalysisConfig()
    s = apply_params(scn, params or {})
    p = s["params"]
    metric = s["units"] == "m"
    dt = 0.05
    steps = int(s["duration"] / dt) + 1
    crossing = (s["zones"].get("crossing") or [[]])[0] if s["zones"].get("crossing") else []

    state = {}
    for a in s["agents"]:
        state[a["id"]] = {"x": a["x"], "y": a["y"], "h": math.radians(a["heading_deg"]), "v": 0.0 if a["role"] == "pedestrian" else a["speed"],
                          "target": a["speed"], "turned": False, "phase": "cruise", "saw_at": None, "stop_x": None}
    traj = {a["id"]: [] for a in s["agents"]}
    ped = next(a for a in s["agents"] if a["role"] == "pedestrian")
    sight = SIGHT_RANGE_M * max(0.05, float(p.get("visibility", 1.0)))
    yield_log = {}

    for k in range(steps):
        t = k * dt
        ps = state[ped["id"]]
        ped_pos = (ps["x"], ps["y"])
        for a in s["agents"]:
            st = state[a["id"]]
            traj[a["id"]].append([round(t, 2), round(st["x"], 3), round(st["y"], 3), round(st["v"], 3)])
            if a["role"] == "pedestrian":
                if t >= a["start_delay_s"]:
                    st["v"] = a["speed"]
                if a.get("turn_deg") and not st["turned"] and t >= a.get("turn_at_s", 1e9):
                    st["h"] += math.radians(a["turn_deg"])
                    st["turned"] = True
            elif metric and p.get("driver_yields", True):
                lane_y = st["y"]
                in_or_near = bool(crossing) and (point_in_polygon(ped_pos, crossing) or (
                    ps["v"] > 0.1 and min(abs(ped_pos[1] - 0.0), abs(ped_pos[1] - 9.0)) <= 1.0 and -2.0 <= ped_pos[0] <= 2.0))
                ahead = (ped_pos[0] - st["x"]) * math.cos(st["h"]) > 0
                visible = dist((st["x"], st["y"]), ped_pos) <= sight and not _sight_blocked((st["x"], st["y"]), ped_pos, s["parked"])
                if st["phase"] == "cruise" and in_or_near and ahead and visible:
                    st["phase"] = "reacting"
                    st["saw_at"] = t
                    yield_log[a["id"]] = {"saw_at_s": round(t, 2), "distance_m": round(abs(ped_pos[0] - st["x"]), 2)}
                if st["phase"] == "reacting" and t - st["saw_at"] >= float(p.get("reaction_time_s", 1.5)):
                    st["phase"] = "braking"
                    yield_log[a["id"]]["brake_at_s"] = round(t, 2)
                if st["phase"] == "braking":
                    st["v"] = max(0.0, st["v"] - float(p.get("decel_mps2", 6.0)) * dt)
                    lane_clear = abs(ped_pos[1] - lane_y) > 2.0 and (ped_pos[1] - lane_y) * math.sin(ped["heading_deg"] * math.pi / 180) > 0
                    passed = (ped_pos[0] - st["x"]) * math.cos(st["h"]) < -3.0
                    if st["v"] == 0.0 and "stopped_at_s" not in yield_log[a["id"]]:
                        yield_log[a["id"]]["stopped_at_s"] = round(t, 2)
                    if lane_clear or passed:
                        st["phase"] = "resume"
                if st["phase"] == "resume":
                    st["v"] = min(st["target"], st["v"] + 2.0 * dt)
        for a in s["agents"]:
            st = state[a["id"]]
            st["x"] += st["v"] * math.cos(st["h"]) * dt
            st["y"] += st["v"] * math.sin(st["h"]) * dt

    # ---------------------------------------------------------------- pair metrics
    pairs = []
    vehicles = [a for a in s["agents"] if a["role"] in ("vehicle", "extra")]
    for veh in vehicles:
        pairs.append(_pair_metrics(s, ped, veh, traj, yield_log.get(veh["id"]), cfg))
    worst = max(pairs, key=lambda r: (LEVEL_ORDER.get(r["risk"]["indicative_level"], 0), r["risk"]["severity"]))
    return {"scenario": {k: v for k, v in s.items() if k != "params_default"}, "params": p, "trajectories": traj,
            "pairs": pairs, "worst": worst, "risk": worst["risk"], "simulated": True}


def _pair_metrics(s: dict, ped: dict, veh: dict, traj: dict, ylog: Optional[dict], cfg: AnalysisConfig) -> dict:
    p = s["params"]
    metric = s["units"] == "m"
    pa = [(r[0], (r[1], r[2])) for r in traj[ped["id"]]]
    pb = [(r[0], (r[1], r[2])) for r in traj[veh["id"]]]
    crossings = polyline_crossings(pa, pb)
    pet = t_conflict = None
    cpoint = None
    first = None
    if crossings:
        c = min(crossings, key=lambda c: abs(c["time_a"] - c["time_b"]))
        pet = abs(c["time_a"] - c["time_b"])
        t_conflict = min(c["time_a"], c["time_b"])
        cpoint = [round(c["point"][0], 2), round(c["point"][1], 2)]
        first = "pedestrian" if c["time_a"] < c["time_b"] else veh["category"]
    min_sep = None
    min_t = None
    for (ta, A), (tb, B) in zip(pa, pb):
        d = max(0.0, dist(A, B) - ped["radius"] - veh["radius"])
        if min_sep is None or d < min_sep:
            min_sep, min_t = d, ta
    contact = min_sep is not None and min_sep <= 1e-6
    if contact:
        pet = 0.0 if pet is None else pet

    stop_ok = None
    stop_dist = None
    dist_at_entry = None
    if metric:
        # Physical feasibility: could the vehicle stop before the pedestrian's path if the driver had
        # reacted at the moment the pedestrian stepped onto the road? (A4 reaction time + braking)
        v0 = veh["speed"]
        stop_dist = v0 * float(p["reaction_time_s"]) + v0 * v0 / (2 * float(p["decel_mps2"]))
        ped_x = None
        for (t_p, (x, y)), (t_v, (vx, vy)) in zip(pa, pb):
            if ROAD_Y[0] <= y <= ROAD_Y[1]:
                ped_x, dist_at_entry = x, (x - vx) * math.cos(math.radians(veh["heading_deg"]))
                break
        if dist_at_entry is not None:
            stop_ok = dist_at_entry >= stop_dist if dist_at_entry > 0 else None

    crossing = (s["zones"].get("crossing") or [[]])[0] if s["zones"].get("crossing") else []
    in_cross = bool(cpoint and crossing and point_in_polygon(tuple(cpoint), crossing))
    if metric:
        sep_val, unit = min_sep, "m"
    else:
        sep_val, unit = (None if min_sep is None else min_sep / s["scale_px"]), "bh"
    risk = assess(RiskInput(
        time_gap_s=pet, time_gap_kind="simulated_pet", t_conflict_s=t_conflict, min_sep=sep_val, sep_unit=unit,
        ped_state="moving_towards_road", in_crossing=in_cross, persistence_s=1.0, paths_cross=bool(crossings) or contact,
        det_conf=float(p.get("detection_confidence", 0.85)) * float(p.get("visibility", 1.0)),
        track_rel=float(p.get("tracking_confidence", 0.9)), visibility=float(p.get("visibility", 1.0)),
    ), cfg)
    if contact:
        risk["severity"] = 1.0
        risk["indicative_level"] = "high"
        if risk["level"] != "uncertain":
            risk["level"] = "high"
    return {
        "pedestrian": ped["id"], "vehicle": veh["id"], "vehicle_label": veh["label"], "vehicle_category": veh["category"],
        "pet_s": None if pet is None else round(pet, 2), "first_through": first, "t_conflict_s": None if t_conflict is None else round(t_conflict, 2),
        "conflict_point": cpoint, "min_separation": None if sep_val is None else round(sep_val, 2), "separation_unit": unit,
        "min_separation_t": min_t, "contact": contact, "in_crossing": in_cross,
        "stopping_distance_m": None if stop_dist is None else round(stop_dist, 1), "could_stop": stop_ok,
        "distance_when_ped_entered_road_m": None if dist_at_entry is None else round(dist_at_entry, 1),
        "yield": ylog, "risk": risk,
    }


# ------------------------------------------------------------------------------------ compare
CMP_T = {
    "risk": {"en": "Estimated risk: {a} → {b}.", "ta": "மதிப்பிடப்பட்ட அபாயம்: {a} → {b}.", "hi": "अनुमानित जोखिम: {a} → {b}।"},
    "pet": {"en": "Time gap at the shared point (simulated PET): {a} → {b}.",
            "ta": "பொதுப் புள்ளியில் நேர இடைவெளி (உருவக PET): {a} → {b}.", "hi": "साझा बिंदु पर समय अंतर (सिम्युलेटेड PET): {a} → {b}।"},
    "sep": {"en": "Closest separation: {a} → {b}.", "ta": "குறைந்தபட்ச இடைவெளி: {a} → {b}.", "hi": "न्यूनतम दूरी: {a} → {b}।"},
    "stop": {"en": "Vehicle could stop in time if the driver reacted when the pedestrian stepped onto the road: {a} → {b}.",
             "ta": "பாதசாரி சாலையில் இறங்கியதும் ஓட்டுநர் எதிர்வினையாற்றினால் வாகனம் நிறுத்த முடியுமா: {a} → {b}.",
             "hi": "पैदल यात्री के सड़क पर आते ही चालक प्रतिक्रिया करे तो क्या वाहन समय पर रुक सकता है: {a} → {b}।"},
    "yield": {"en": "Driver saw the pedestrian and yielded: {a} → {b}.",
              "ta": "ஓட்டுநர் பாதசாரியைக் கண்டு வழிவிட்டாரா: {a} → {b}.", "hi": "क्या चालक ने पैदल यात्री को देखकर रास्ता दिया: {a} → {b}।"},
    "sight": {"en": "Driver first saw the pedestrian at: {a} → {b}.",
              "ta": "ஓட்டுநர் பாதசாரியை முதலில் கண்ட தூரம்: {a} → {b}.", "hi": "चालक ने पैदल यात्री को पहली बार देखा: {a} → {b}।"},
    "notseen": {"en": "not seen in time", "ta": "சரியான நேரத்தில் காணவில்லை", "hi": "समय पर नहीं देखा"},
    "conf": {"en": "System confidence: {a} → {b} (driven by visibility and tracking confidence, not by danger).",
             "ta": "அமைப்பின் நம்பகத்தன்மை: {a} → {b} (காட்சித் தெளிவு, கண்காணிப்பு காரணமாக; அபாயம் காரணமல்ல).",
             "hi": "सिस्टम विश्वास: {a} → {b} (दृश्यता और ट्रैकिंग के कारण, खतरे के कारण नहीं)।"},
    "contact": {"en": "The simulated paths overlap in space and time (simulated contact).",
                "ta": "உருவகப் பாதைகள் இடத்திலும் நேரத்திலும் ஒன்றுடன் ஒன்று மோதுகின்றன.",
                "hi": "सिम्युलेटेड रास्ते स्थान और समय में मिलते हैं (सिम्युलेटेड संपर्क)।"},
    "none": {"en": "paths do not cross", "ta": "பாதைகள் குறுக்கிடவில்லை", "hi": "रास्ते नहीं कटते"},
    "yes": {"en": "yes", "ta": "ஆம்", "hi": "हाँ"},
    "no": {"en": "no", "ta": "இல்லை", "hi": "नहीं"},
    "same": {"en": "No change in estimated risk.", "ta": "மதிப்பிடப்பட்ட அபாயத்தில் மாற்றமில்லை.", "hi": "अनुमानित जोखिम में कोई बदलाव नहीं।"},
}
LEVEL_T = {"high": {"en": "high", "ta": "அதிகம்", "hi": "उच्च"}, "medium": {"en": "medium", "ta": "நடுத்தரம்", "hi": "मध्यम"},
           "low": {"en": "low", "ta": "குறைவு", "hi": "कम"}, "uncertain": {"en": "uncertain", "ta": "உறுதியற்றது", "hi": "अनिश्चित"}}


def _fmt(v, unit, lang):
    if v is None:
        return CMP_T["none"][lang]
    return f"{v:.2f} {unit}"


def _yn(v, lang):
    if v is None:
        return "n/a"
    return CMP_T["yes" if v else "no"][lang]


def compare(orig: dict, mod: dict, lang: str = "en") -> dict:
    a, b = orig["worst"], mod["worst"]
    ra, rb = a["risk"], b["risk"]
    lines = []
    la = LEVEL_T[ra["level"]][lang]
    lb = LEVEL_T[rb["level"]][lang]
    if ra["level"] != rb["level"] or abs(ra["severity"] - rb["severity"]) > 0.02:
        lines.append(CMP_T["risk"][lang].format(a=f"{la} ({ra['severity']:.2f})", b=f"{lb} ({rb['severity']:.2f})"))
    else:
        lines.append(CMP_T["same"][lang])
    if a["pet_s"] != b["pet_s"]:
        lines.append(CMP_T["pet"][lang].format(a=_fmt(a["pet_s"], "s", lang), b=_fmt(b["pet_s"], "s", lang)))
    if a["min_separation"] != b["min_separation"]:
        u = a["separation_unit"]
        lines.append(CMP_T["sep"][lang].format(a=_fmt(a["min_separation"], u, lang), b=_fmt(b["min_separation"], u, lang)))
    if a.get("could_stop") != b.get("could_stop"):
        lines.append(CMP_T["stop"][lang].format(a=_yn(a.get("could_stop"), lang), b=_yn(b.get("could_stop"), lang)))
    ya, yb = bool(a.get("yield") and a["yield"].get("brake_at_s") is not None), bool(b.get("yield") and b["yield"].get("brake_at_s") is not None)
    if orig["scenario"]["units"] == "m" and ya != yb:
        lines.append(CMP_T["yield"][lang].format(a=_yn(ya, lang), b=_yn(yb, lang)))
    sa = (a.get("yield") or {}).get("distance_m")
    sb = (b.get("yield") or {}).get("distance_m")
    if orig["scenario"]["units"] == "m" and sa != sb:
        fa = CMP_T["notseen"][lang] if sa is None else f"{sa:.1f} m"
        fb = CMP_T["notseen"][lang] if sb is None else f"{sb:.1f} m"
        lines.append(CMP_T["sight"][lang].format(a=fa, b=fb))
    if abs(ra["confidence"] - rb["confidence"]) > 0.02:
        lines.append(CMP_T["conf"][lang].format(a=f"{ra['confidence']:.2f}", b=f"{rb['confidence']:.2f}"))
    if b["contact"] and not a["contact"]:
        lines.append(CMP_T["contact"][lang])
    changed_params = {k: {"from": orig["params"].get(k), "to": v} for k, v in mod["params"].items()
                      if orig["params"].get(k) != v}
    return {"lines": lines, "changed_params": changed_params, "level_from": ra["level"], "level_to": rb["level"],
            "severity_delta": round(rb["severity"] - ra["severity"], 3), "lang": lang}
