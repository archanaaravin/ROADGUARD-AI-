"""Detection + tracking back-ends.

YoloByteTrack     Real footage. Ultralytics YOLO11n (COCO-pretrained, ~2.6 M parameters, runs on a
                  laptop CPU) with the ByteTrack multi-object tracker built into Ultralytics.
                  Licence note: Ultralytics code and weights are AGPL-3.0; see docs/PLAN.md.
SimulatedTracker  Synthetic scenarios. Replays the scenario's noisy detections through the
                  IoU tracker in tracker.py (no ground-truth IDs leak into tracking).

Both return per-frame observations: {"id", "box", "conf", "label", "detected", "gt_id"?}.
"""
from __future__ import annotations

import importlib.util
import os
import shutil
from typing import Optional

from .geometry import intersection_over_area
from .tracker import IoUTracker

# COCO class id -> ROADGUARD category
COCO_MAP = {0: "pedestrian", 1: "bicycle", 2: "car", 3: "two_wheeler", 5: "bus", 7: "truck"}


def yolo_available() -> bool:
    return importlib.util.find_spec("ultralytics") is not None


def suppress_riders(dets: list[dict], overlap: float) -> list[dict]:
    """A person box mostly inside a motorcycle/bicycle box is its rider, not a pedestrian."""
    cycles = [d["box"] for d in dets if d["label"] in ("two_wheeler", "bicycle")]
    if not cycles:
        return dets
    out = []
    for d in dets:
        if d["label"] == "pedestrian":
            x1, y1, x2, y2 = d["box"]
            lower = (x1, y1 + 0.5 * (y2 - y1), x2, y2)  # legs/hips sit on the vehicle
            if any(intersection_over_area(lower, c) >= overlap for c in cycles):
                continue
        out.append(d)
    return out


class YoloByteTrack:
    name = "YOLO11n + ByteTrack (Ultralytics)"

    def __init__(self, model_path: str, conf: float, rider_overlap: float):
        from ultralytics import YOLO  # imported lazily: heavy

        if not os.path.exists(model_path):
            os.makedirs(os.path.dirname(model_path) or ".", exist_ok=True)
            m = YOLO(os.path.basename(model_path))  # downloads into the working directory on first use
            local = os.path.basename(model_path)
            if os.path.exists(local) and not os.path.exists(model_path):
                shutil.move(local, model_path)
            self.model = m
        else:
            self.model = YOLO(model_path)
        self.conf = conf
        self.rider_overlap = rider_overlap

    def __call__(self, frame, frame_index: int) -> list[dict]:
        res = self.model.track(frame, persist=True, tracker="bytetrack.yaml", conf=self.conf,
                               classes=list(COCO_MAP.keys()), verbose=False)[0]
        boxes = res.boxes
        if boxes is None or boxes.id is None or len(boxes) == 0:
            return []
        xyxy = boxes.xyxy.cpu().numpy().tolist()
        ids = boxes.id.int().cpu().numpy().tolist()
        cls = boxes.cls.int().cpu().numpy().tolist()
        confs = boxes.conf.cpu().numpy().tolist()
        dets = [{"id": int(i), "box": tuple(b), "conf": float(c), "label": COCO_MAP.get(int(k), "other")}
                for b, i, k, c in zip(xyxy, ids, cls, confs) if int(k) in COCO_MAP]
        return suppress_riders(dets, self.rider_overlap)


class SimulatedTracker:
    name = "Simulated detector (synthetic scenario) + IoU tracker"

    def __init__(self, detections_per_frame: list[list[dict]]):
        self.dets = detections_per_frame
        self.tracker = IoUTracker()

    def __call__(self, frame, frame_index: int) -> list[dict]:
        dets = self.dets[frame_index] if frame_index < len(self.dets) else []
        return self.tracker.update([dict(d, box=tuple(d["box"])) for d in dets])


def make_detector(mode: str, model_path: str, conf: float, rider_overlap: float,
                  sim_detections: Optional[list] = None):
    if mode == "simulated":
        if sim_detections is None:
            raise ValueError("Simulated mode needs the scenario's detections")
        return SimulatedTracker(sim_detections)
    if not yolo_available():
        raise RuntimeError("Ultralytics is not installed. Install it with: pip install -r requirements-ai.txt "
                           "(or use a synthetic demo scenario).")
    return YoloByteTrack(model_path, conf, rider_overlap)
