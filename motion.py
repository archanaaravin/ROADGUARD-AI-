"""Track histories and movement estimation.

Every tracked road user keeps a short history of observations. From that history we estimate:
  * the ground-contact ("foot") point: the bottom-centre of the bounding box,
  * a smoothed velocity in image pixels per second (least-squares fit over a short window),
  * an image scale: the median box height, used to express distances in "body-heights",
  * tracking reliability: how often the tracker actually saw the object while the track lived.

Why the foot point? Road users move on the ground plane. A planar homography maps the ground
plane to the image, and homographies preserve straight lines and intersections, so two ground
paths that cross also cross in the image (and vice versa). Times are exact (from the frame
rate), so time-based measures such as post-encroachment time remain meaningful without any
camera calibration. Image distances, however, are NOT metres: we only report them as
pixels or body-height approximations.
"""
from __future__ import annotations

import math
from collections import Counter, deque
from dataclasses import dataclass, field
from typing import Optional

from .geometry import Point, norm
from .settings import HEIGHT_RATIO_TO_PERSON, AnalysisConfig


@dataclass
class Observation:
    frame: int
    t: float
    box: tuple[float, float, float, float]
    conf: float
    detected: bool  # False = coasting prediction while the detector missed the object

    @property
    def foot(self) -> Point:
        x1, y1, x2, y2 = self.box
        return ((x1 + x2) / 2.0, y2)

    @property
    def height(self) -> float:
        return self.box[3] - self.box[1]


@dataclass
class TrackHistory:
    track_id: int
    first_frame: int
    first_t: float
    obs: deque = field(default_factory=lambda: deque(maxlen=2000))
    labels: Counter = field(default_factory=Counter)
    all_points: list = field(default_factory=list)  # compact full history for storage
    hits: int = 0
    misses: int = 0
    last_detected_t: float = 0.0
    conf_sum: float = 0.0
    gt_votes: Counter = field(default_factory=Counter)  # synthetic mode only: ground-truth id votes
    states: list = field(default_factory=list)  # pedestrian movement-state timeline

    # ------------------------------------------------------------------ properties
    @property
    def category(self) -> str:
        return self.labels.most_common(1)[0][0] if self.labels else "unknown"

    @property
    def last(self) -> Observation:
        return self.obs[-1]

    @property
    def age_s(self) -> float:
        return self.last.t - self.first_t

    @property
    def mean_conf(self) -> float:
        return self.conf_sum / self.hits if self.hits else 0.0

    @property
    def reliability(self) -> float:
        """Share of frames in which the object was actually detected (0..1), damped for very young tracks."""
        total = self.hits + self.misses
        if total == 0:
            return 0.0
        ratio = self.hits / total
        maturity = min(1.0, total / 8.0)
        return ratio * (0.6 + 0.4 * maturity)

    # ------------------------------------------------------------------ updates
    def add(self, ob: Observation, label: Optional[str] = None) -> None:
        self.obs.append(ob)
        if ob.detected:
            self.hits += 1
            self.conf_sum += ob.conf
            self.last_detected_t = ob.t
            if label:
                self.labels[label] += 1
        else:
            self.misses += 1
        x1, y1, x2, y2 = ob.box
        self.all_points.append([ob.frame, round(ob.t, 3), round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1),
                                round(ob.conf, 3), 1 if ob.detected else 0])

    def trim(self, keep_s: float) -> None:
        while self.obs and self.last.t - self.obs[0].t > keep_s:
            self.obs.popleft()

    # ------------------------------------------------------------------ estimates
    def window(self, seconds: float, detected_only: bool = True) -> list[Observation]:
        t_end = self.last.t
        return [o for o in self.obs if t_end - o.t <= seconds + 1e-9 and (o.detected or not detected_only)]

    def scale_px(self) -> float:
        """Median box height over the last second, expressed as an equivalent standing-person height."""
        recent = [o.height for o in self.window(1.0)] or [self.last.height]
        recent.sort()
        h = recent[len(recent) // 2]
        ratio = HEIGHT_RATIO_TO_PERSON.get(self.category, 1.0)
        return max(h / ratio, 1.0)

    def velocity(self, window_s: float) -> Optional[Point]:
        """Least-squares velocity (px/s) of the foot point over the window, or None if too few samples."""
        pts = self.window(window_s)
        if len(pts) < 3:
            return None
        ts = [o.t for o in pts]
        t0 = sum(ts) / len(ts)
        denom = sum((t - t0) ** 2 for t in ts)
        if denom < 1e-9:
            return None
        xs = [o.foot[0] for o in pts]
        ys = [o.foot[1] for o in pts]
        x0 = sum(xs) / len(xs)
        y0 = sum(ys) / len(ys)
        vx = sum((t - t0) * (x - x0) for t, x in zip(ts, xs)) / denom
        vy = sum((t - t0) * (y - y0) for t, y in zip(ts, ys)) / denom
        return (vx, vy)

    def smoothed_position(self, window_s: float) -> Point:
        """Foot point predicted by the least-squares fit at the latest time (reduces box jitter)."""
        pts = self.window(window_s)
        if len(pts) < 3:
            return self.last.foot
        v = self.velocity(window_s) or (0.0, 0.0)
        t0 = sum(o.t for o in pts) / len(pts)
        x0 = sum(o.foot[0] for o in pts) / len(pts)
        y0 = sum(o.foot[1] for o in pts) / len(pts)
        dt = self.last.t - t0
        return (x0 + v[0] * dt, y0 + v[1] * dt)

    def jitter_bh(self, window_s: float) -> float:
        """RMS residual of foot points around the fitted line, in body-heights (noise indicator)."""
        pts = self.window(window_s)
        v = self.velocity(window_s)
        if len(pts) < 4 or v is None:
            return 0.0
        t0 = sum(o.t for o in pts) / len(pts)
        x0 = sum(o.foot[0] for o in pts) / len(pts)
        y0 = sum(o.foot[1] for o in pts) / len(pts)
        sq = 0.0
        for o in pts:
            ex = x0 + v[0] * (o.t - t0)
            ey = y0 + v[1] * (o.t - t0)
            sq += (o.foot[0] - ex) ** 2 + (o.foot[1] - ey) ** 2
        return math.sqrt(sq / len(pts)) / self.scale_px()

    def timed_path(self, t_from: float, t_to: float) -> list[tuple[float, Point]]:
        """Foot-point path (time, point) between two times, from the full stored history."""
        out = []
        for p in self.all_points:
            if t_from <= p[1] <= t_to:
                out.append((p[1], ((p[2] + p[4]) / 2.0, p[5])))
        return out


class TrackManager:
    """Keeps live track histories, handles track loss (coasting) and retirement."""

    def __init__(self, cfg: AnalysisConfig):
        self.cfg = cfg
        self.live: dict[int, TrackHistory] = {}
        self.finished: list[TrackHistory] = []

    def update(self, frame: int, t: float, observations: list[dict]) -> list[TrackHistory]:
        """observations: dicts with keys id, box, conf, label, optional gt_id and detected (default True).

        Returns the tracks retired in this step.
        """
        seen = set()
        for ob in observations:
            tid = int(ob["id"])
            seen.add(tid)
            hist = self.live.get(tid)
            if hist is None:
                hist = TrackHistory(track_id=tid, first_frame=frame, first_t=t)
                self.live[tid] = hist
            detected = ob.get("detected", True)
            hist.add(Observation(frame, t, tuple(ob["box"]), float(ob.get("conf", 0.0)), detected), ob.get("label"))
            if ob.get("gt_id") is not None and detected:
                hist.gt_votes[ob["gt_id"]] += 1

        # Objects not reported this frame: coast with constant velocity for up to max_lost_s.
        retired = []
        for tid, hist in list(self.live.items()):
            if tid in seen:
                hist.trim(self.cfg.history_keep_s)
                continue
            if t - hist.last_detected_t > self.cfg.max_lost_s:
                retired.append(hist)
                del self.live[tid]
                continue
            v = hist.velocity(self.cfg.velocity_window_s) or (0.0, 0.0)
            dt = t - hist.last.t
            x1, y1, x2, y2 = hist.last.box
            box = (x1 + v[0] * dt, y1 + v[1] * dt, x2 + v[0] * dt, y2 + v[1] * dt)
            hist.add(Observation(frame, t, box, 0.0, False))
            hist.trim(self.cfg.history_keep_s)
        self.finished.extend(retired)
        return retired

    def close_all(self) -> list[TrackHistory]:
        rest = list(self.live.values())
        self.finished.extend(rest)
        self.live.clear()
        return rest

    def eligible(self) -> list[TrackHistory]:
        """Live tracks old enough to analyse."""
        return [h for h in self.live.values() if h.age_s >= self.cfg.min_track_age_s and h.hits >= 3]


def speed_bh(hist: TrackHistory, cfg: AnalysisConfig) -> float:
    v = hist.velocity(cfg.velocity_window_s)
    return norm(v) / hist.scale_px() if v else 0.0
