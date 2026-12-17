"""A compact IoU tracker (SORT-style, without a Kalman filter).

Used for detector outputs that carry no track IDs (the synthetic-scenario detector). Real
footage uses Ultralytics' ByteTrack instead (see detectors.py). Both feed the same
TrackManager, so everything downstream is identical.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.optimize import linear_sum_assignment

from .geometry import iou


@dataclass
class _Trk:
    tid: int
    box: tuple
    label: str
    vel: tuple = (0.0, 0.0, 0.0, 0.0)
    hits: int = 1
    missed: int = 0
    confirmed: bool = False


class IoUTracker:
    def __init__(self, iou_gate: float = 0.15, min_hits: int = 3, max_missed: int = 15):
        self.iou_gate = iou_gate
        self.min_hits = min_hits
        self.max_missed = max_missed
        self.tracks: list[_Trk] = []
        self._next = 1

    def _predict(self, trk: _Trk) -> tuple:
        return tuple(b + v for b, v in zip(trk.box, trk.vel))

    def update(self, detections: list[dict]) -> list[dict]:
        """detections: dicts with box, conf, label (+ passthrough keys). Returns confirmed matches with 'id'."""
        preds = [self._predict(t) for t in self.tracks]
        matches: list[tuple[int, int]] = []
        unmatched_d = set(range(len(detections)))
        unmatched_t = set(range(len(self.tracks)))
        if preds and detections:
            cost = np.ones((len(preds), len(detections)))
            for i, p in enumerate(preds):
                for j, d in enumerate(detections):
                    if self.tracks[i].label == d["label"]:
                        cost[i, j] = 1.0 - iou(p, d["box"])
            rows, cols = linear_sum_assignment(cost)
            for r, c in zip(rows, cols):
                if 1.0 - cost[r, c] >= self.iou_gate:
                    matches.append((r, c))
                    unmatched_d.discard(c)
                    unmatched_t.discard(r)

        out = []
        for r, c in matches:
            trk = self.tracks[r]
            d = detections[c]
            new_vel = tuple(n - o for n, o in zip(d["box"], trk.box))
            trk.vel = tuple(0.6 * nv + 0.4 * ov for nv, ov in zip(new_vel, trk.vel))
            trk.box = tuple(d["box"])
            trk.hits += 1
            trk.missed = 0
            if trk.hits >= self.min_hits:
                trk.confirmed = True
            if trk.confirmed:
                out.append({**d, "id": trk.tid})
        for r in unmatched_t:
            trk = self.tracks[r]
            trk.missed += 1
            trk.box = self._predict(trk)
        self.tracks = [t for t in self.tracks if t.missed <= self.max_missed]
        for c in unmatched_d:
            d = detections[c]
            self.tracks.append(_Trk(tid=self._next, box=tuple(d["box"]), label=d["label"]))
            self._next += 1
        return out
