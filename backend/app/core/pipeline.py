"""End-to-end analysis of one video.

Video -> frame sampling -> detection -> tracking -> movement estimation -> pedestrian
movement states -> pairwise conflict analysis -> near-miss event classification -> risk
assessment -> evidence snapshots. Returns plain dicts; the web layer stores them.

The pipeline is independent of FastAPI and the database, so it can be tested and reused alone.
"""
from __future__ import annotations

import os
import time
from typing import Callable, Optional

import cv2
import numpy as np

from .detectors import make_detector
from .motion import TrackManager
from .nearmiss import EventManager
from .pedestrian import estimate_state
from .settings import AnalysisConfig

ProgressFn = Callable[[float, dict], None]


class Cancelled(Exception):
    pass


def _scale_zones(zones_norm: dict | None, w: int, h: int) -> dict:
    out = {}
    for key in ("road", "crossing"):
        polys = []
        for poly in (zones_norm or {}).get(key, []) or []:
            if len(poly) >= 3:
                polys.append([(float(x) * w, float(y) * h) for x, y in poly])
        out[key] = polys
    return out


def _blur_heads(img: np.ndarray, boxes: list[tuple], k: float) -> None:
    for x1, y1, x2, y2 in boxes:
        x1, x2 = int(max(0, x1 * k)), int(min(img.shape[1], x2 * k))
        y1 = int(max(0, y1 * k))
        y2 = int(min(img.shape[0], y1 + (y2 * k - y1) * 0.22))
        if x2 - x1 > 3 and y2 - y1 > 3:
            img[y1:y2, x1:x2] = cv2.GaussianBlur(img[y1:y2, x1:x2], (0, 0), 6)


def _draw_evidence(img: np.ndarray, ev: dict, tracks_lookup, k: float) -> np.ndarray:
    """Annotate the peak frame: both boxes, recent trails, velocity arrows, conflict point."""
    out = img.copy()
    colors = {"a": (255, 200, 40), "b": (60, 90, 255)}
    m = ev["metrics"]
    for key, tid, box in (("a", ev["track_a"], ev["box_a"]), ("b", ev["track_b"], ev["box_b"])):
        col = colors[key]
        x1, y1, x2, y2 = [int(v * k) for v in box]
        cv2.rectangle(out, (x1, y1), (x2, y2), col, 2, cv2.LINE_AA)
        cv2.putText(out, f"#{tid} {ev['cat_' + key].replace('_', '-')}", (x1, max(14, y1 - 6)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, col, 1, cv2.LINE_AA)
        hist = tracks_lookup(tid)
        if hist is not None:
            path = hist.timed_path(ev["t_peak"] - 2.0, ev["t_peak"])
            pts = np.array([[int(p[0] * k), int(p[1] * k)] for _, p in path], np.int32)
            if len(pts) > 1:
                cv2.polylines(out, [pts], False, col, 2, cv2.LINE_AA)
        p = m["pa" if key == "a" else "pb"]
        v = m["va" if key == "a" else "vb"]
        cv2.arrowedLine(out, (int(p[0] * k), int(p[1] * k)), (int((p[0] + 0.5 * v[0]) * k), int((p[1] + 0.5 * v[1]) * k)),
                        col, 2, cv2.LINE_AA, tipLength=0.2)
    cp = m.get("observed_crossing_point") or m.get("predicted_conflict_point")
    if cp:
        c = (int(cp[0] * k), int(cp[1] * k))
        cv2.circle(out, c, 16, (40, 40, 255), 2, cv2.LINE_AA)
        cv2.circle(out, c, 4, (40, 40, 255), -1, cv2.LINE_AA)
    cv2.rectangle(out, (0, 0), (out.shape[1], 26), (16, 18, 28), -1)
    label = "POTENTIAL NEAR MISS" if ev["kind"] == "potential_near_miss" else "POTENTIAL CONFLICT"
    cv2.putText(out, f"{label}  |  risk {ev['risk']['level'].upper()}  |  t={ev['t_peak']:.2f}s  |  algorithmic estimate",
                (8, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (230, 230, 230), 1, cv2.LINE_AA)
    return out


def run_analysis(video_path: str, out_dir: str, cfg: AnalysisConfig, zones_norm: dict | None, mode: str,
                 model_path: str, sim_detections: list | None = None, progress: Optional[ProgressFn] = None,
                 cancel: Optional[Callable[[], bool]] = None) -> dict:
    import imageio_ffmpeg

    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(os.path.join(out_dir, "events"), exist_ok=True)
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise ValueError("The video could not be opened. Use MP4 (H.264), MOV, AVI, MKV or WebM.")
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    if src_fps <= 1 or src_fps > 240:
        src_fps = 25.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0
    stride = max(1, int(round(src_fps / cfg.analysis_fps)))
    out_fps = src_fps / stride
    max_frames = int(cfg.max_seconds * src_fps)
    planned = min(total, max_frames) if total else max_frames
    planned_out = max(1, planned // stride)

    k = min(1.0, cfg.preview_max_width / max(1, width))
    pw, ph = int(width * k) // 2 * 2, int(height * k) // 2 * 2
    k = pw / width
    preview_path = os.path.join(out_dir, "preview.mp4")
    writer = imageio_ffmpeg.write_frames(preview_path, (pw, ph), fps=out_fps, codec="libx264", pix_fmt_in="bgr24",
                                         output_params=["-crf", "24", "-preset", "veryfast", "-movflags", "+faststart"],
                                         macro_block_size=2)
    writer.send(None)

    zones = _scale_zones(zones_norm, width, height)
    detector = make_detector(mode, model_path, cfg.detection_conf, cfg.rider_overlap, sim_detections)
    manager = TrackManager(cfg)
    current = {"img": None}
    peak_images: dict[int, np.ndarray] = {}

    def on_peak(ev: dict) -> None:
        if current["img"] is not None:
            peak_images[ev["_key"]] = current["img"]

    events_mgr = EventManager(cfg, zones, on_peak=on_peak)
    finished_by_id = {}

    def lookup(tid: int):
        return manager.live.get(tid) or finished_by_id.get(tid)

    events: list[dict] = []
    det_count = 0
    started = time.perf_counter()
    det_time = 0.0
    src_idx = -1
    pidx = -1
    try:
        while True:
            if src_idx + 1 >= max_frames:
                break
            if cancel and cancel():
                raise Cancelled()
            ok = cap.grab()
            if not ok:
                break
            src_idx += 1
            if src_idx % stride:
                continue
            ok, frame = cap.retrieve()
            if not ok:
                break
            pidx += 1
            t = pidx / out_fps
            t0 = time.perf_counter()
            obs = detector(frame, src_idx)
            det_time += time.perf_counter() - t0
            det_count += len(obs)
            for tr in manager.update(pidx, t, obs):
                finished_by_id[tr.track_id] = tr

            preview = cv2.resize(frame, (pw, ph), interpolation=cv2.INTER_AREA) if k != 1.0 else frame.copy()
            if cfg.blur_heads:
                _blur_heads(preview, [o["box"] for o in obs if o["label"] == "pedestrian"], k)
            current["img"] = preview

            states = {}
            eligible = manager.eligible()
            for h in eligible:
                if h.category != "pedestrian":
                    continue
                st = estimate_state(h, cfg, zones)
                states[h.track_id] = st
                last = h.states[-1] if h.states else None
                if last is None or last[1] != st["state"] or pidx - last[0] >= 5:
                    h.states.append([pidx, st["state"], st["confidence"], st["heading_deg"], st["speed_bh"],
                                     st["next_dir"], st["reason"], int(st["in_crossing"]), int(st["in_road"])])
            for ev in events_mgr.update(t, pidx, eligible, states, lookup):
                events.append(ev)
            writer.send(np.ascontiguousarray(preview))

            if progress and pidx % 8 == 0:
                progress(min(0.99, (pidx + 1) / planned_out), {
                    "frames": pidx + 1, "planned_frames": planned_out, "live_tracks": len(manager.live),
                    "events": len(events) + len(events_mgr.pending), "t": round(t, 2),
                })
        t_end = max(0.0, pidx / out_fps)
        for tr in manager.close_all():
            finished_by_id[tr.track_id] = tr
        events.extend(events_mgr.flush(t_end + cfg.finalize_delay_s, lookup))
    finally:
        cap.release()
        writer.close()

    # Evidence snapshots: the analysed frame at each event's peak, annotated.
    events.sort(key=lambda e: e["t_start"])
    for n, ev in enumerate(events):
        ev["snapshot"] = None
        img = peak_images.get(ev.pop("_peak_key", None))
        if img is not None:
            name = f"event_{n + 1:03d}.jpg"
            cv2.imwrite(os.path.join(out_dir, "events", name), _draw_evidence(img, ev, lookup, k),
                        [cv2.IMWRITE_JPEG_QUALITY, 88])
            ev["snapshot"] = name
    peak_images.clear()
    elapsed = time.perf_counter() - started

    tracks = []
    for tr in sorted(finished_by_id.values(), key=lambda h: h.track_id):
        if tr.hits < 3 or tr.age_s < 0.3:
            continue
        gt = tr.gt_votes.most_common(1)[0][0] if tr.gt_votes else None
        tracks.append({
            "track_id": tr.track_id, "category": tr.category, "first_frame": tr.first_frame,
            "last_frame": tr.all_points[-1][0], "mean_conf": round(tr.mean_conf, 3),
            "reliability": round(tr.reliability, 3), "hits": tr.hits, "misses": tr.misses,
            "points": tr.all_points, "states": tr.states, "gt_id": gt,
        })

    return {
        "fps": round(out_fps, 3), "source_fps": round(src_fps, 3), "stride": stride, "width": width, "height": height,
        "preview_width": pw, "preview_height": ph, "frames": pidx + 1, "duration_s": round((pidx + 1) / out_fps, 2),
        "tracks": tracks, "events": events, "detector": detector.name, "zones": zones_norm or {},
        "stats": {
            "elapsed_s": round(elapsed, 2), "processing_fps": round((pidx + 1) / elapsed, 2) if elapsed > 0 else None,
            "detector_ms_per_frame": round(1000 * det_time / max(1, pidx + 1), 2), "detections": det_count,
            "candidates_seen": events_mgr.candidates_seen,
        },
    }

