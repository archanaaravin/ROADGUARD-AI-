"""Every tunable threshold of the analysis engine, in one documented place.

None of these values is empirically calibrated on labelled near-miss data. They are
engineering defaults chosen to be conservative and readable; the team should tune them on
annotated footage (see docs/PLAN.md, "Testing and validation"). Every value can be overridden
per analysis session through the API (`config` field of POST /api/sessions).
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, fields


@dataclass
class AnalysisConfig:
    # --- Frame sampling -------------------------------------------------------------
    analysis_fps: float = 15.0          # frames per second actually analysed (others skipped)
    max_seconds: float = 180.0          # hard cap on analysed duration per video
    preview_max_width: int = 960        # width of the stored, browser-playable preview

    # --- Detection --------------------------------------------------------------------
    detection_conf: float = 0.30        # YOLO confidence threshold
    rider_overlap: float = 0.35         # a person box this much inside a two-wheeler box = rider

    # --- Tracking / history -------------------------------------------------------------
    max_lost_s: float = 1.0             # keep a track alive (coasting) this long without detections
    min_track_age_s: float = 0.4        # a track must exist this long before it is analysed
    velocity_window_s: float = 0.6      # least-squares window for velocity estimation
    history_keep_s: float = 12.0        # how much history each live track keeps in memory

    # --- Pedestrian movement-state estimation ------------------------------------------
    state_window_s: float = 1.2         # observation window for movement-state estimation
    stationary_speed_bh: float = 0.12   # body-heights / s below which a pedestrian is "stationary"
    direction_change_deg: float = 40.0  # heading change between half-windows = "changing direction"
    zone_lookahead_s: float = 3.0       # how far ahead we check whether a pedestrian will reach a zone
    state_min_confidence: float = 0.45  # below this the state is reported as "uncertain"

    # --- Conflict analysis (image plane) -------------------------------------------------
    horizon_s: float = 3.0              # constant-velocity projection horizon
    gap_threshold_s: float = 1.5        # predicted arrival-time gap at the crossing point
    cpa_threshold_bh: float = 0.6       # closest approach (in body-heights) for "close pass"
    min_vehicle_speed_bh: float = 0.4   # vehicles slower than this (bh/s) are not projected
    persistence_s: float = 0.3          # candidate must persist this long to open an event
    release_s: float = 0.6              # event closes after the candidate is absent this long
    finalize_delay_s: float = 1.5       # wait after close so both users can pass the conflict point
    finalize_max_wait_s: float = 5.0    # ...but never longer than this if one of them has not passed yet
    cooldown_s: float = 2.0             # no new event for the same pair within this time

    # --- Near-miss classification ----------------------------------------------------------
    pet_near_miss_s: float = 1.0        # observed PET at or below this = potential near miss
    min_sep_near_miss_bh: float = 0.4   # observed separation at or below this = potential near miss
    store_low_risk: bool = False        # keep low-severity potential conflicts in the database

    # --- Risk engine (see app/core/risk.py for the meaning of each weight) --------------------
    w_time_gap: float = 0.50            # time-based: valid without camera calibration
    w_urgency: float = 0.20             # time-based
    w_proximity: float = 0.20           # image-plane distance: perspective compresses depth
    w_context: float = 0.10
    gap_good_s: float = 3.0
    gap_bad_s: float = 0.5
    urgency_good_s: float = 4.0
    urgency_bad_s: float = 1.0
    sep_good_bh: float = 3.0
    sep_bad_bh: float = 0.5
    sep_good_m: float = 5.0
    sep_bad_m: float = 1.0
    high_threshold: float = 0.70
    medium_threshold: float = 0.40
    uncertain_confidence: float = 0.45  # evidence confidence below this = "uncertain"

    # --- Privacy -----------------------------------------------------------------------------
    blur_heads: bool = False            # blur the head region of pedestrians in the stored preview

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_overrides(cls, overrides: dict | None) -> "AnalysisConfig":
        cfg = cls()
        if not overrides:
            return cfg
        valid = {f.name: f.type for f in fields(cls)}
        for key, value in overrides.items():
            if key not in valid:
                raise ValueError(f"Unknown config key: {key}")
            current = getattr(cfg, key)
            if isinstance(current, bool):
                value = bool(value)
            elif isinstance(current, int):
                value = int(value)
            elif isinstance(current, float):
                value = float(value)
            setattr(cfg, key, value)
        return cfg


VRU_CATEGORIES = {"pedestrian", "two_wheeler", "bicycle"}
VEHICLE_CATEGORIES = {"two_wheeler", "bicycle", "car", "bus", "truck"}
MOTOR_VEHICLES = {"car", "bus", "truck"}

CATEGORY_LABELS = {
    "pedestrian": "Pedestrian",
    "two_wheeler": "Two-wheeler",
    "bicycle": "Bicycle",
    "car": "Car",
    "bus": "Bus",
    "truck": "Truck",
}

# Default physical sizes (metres) used only by the synthetic renderer and the what-if simulator.
TYPICAL_RADIUS_M = {"pedestrian": 0.3, "two_wheeler": 0.6, "bicycle": 0.5, "car": 1.2, "bus": 1.6, "truck": 1.6}

# Typical image-plane scale: how tall each category's box is relative to a standing adult.
# Used only when a pair has no pedestrian to normalise distances with.
HEIGHT_RATIO_TO_PERSON = {"pedestrian": 1.0, "two_wheeler": 0.85, "bicycle": 0.9, "car": 0.85, "bus": 1.8, "truck": 1.8}

