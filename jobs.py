"""Background analysis jobs.

One worker thread processes sessions in order (a laptop CPU should not run two YOLO jobs at
once). Live progress lives in memory for Server-Sent Events and is written to the database
every ~1.5 s so a page refresh still shows progress.
"""
from __future__ import annotations

import json
import logging
import shutil
import threading
import time
import traceback
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from .config import settings
from .core.evaluation import evaluate
from .core.pipeline import Cancelled, run_analysis
from .core.settings import AnalysisConfig
from .database import SessionLocal
from .models import AnalysisSession, Event, Track, now

log = logging.getLogger("roadguard.jobs")


def dominant_state(states: list) -> str | None:
    if not states:
        return None
    spans = Counter()
    for cur, nxt in zip(states, states[1:] + [None]):
        span = (nxt[0] - cur[0]) if nxt else 1
        spans[cur[1]] += max(1, span)
    return spans.most_common(1)[0][0]


class JobRunner:
    def __init__(self) -> None:
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="analysis")
        self.live: dict[str, dict] = {}
        self.cancelled: set[str] = set()
        self.lock = threading.Lock()

    def submit(self, session_id: str) -> None:
        with self.lock:
            self.live[session_id] = {"status": "queued", "progress": 0.0, "stage": "queued", "message": "Waiting for the analysis worker"}
        self.pool.submit(self._run, session_id)

    def cancel(self, session_id: str) -> None:
        self.cancelled.add(session_id)

    def snapshot(self, session_id: str) -> dict | None:
        with self.lock:
            d = self.live.get(session_id)
            return dict(d) if d else None

    def _set(self, sid: str, **kw) -> None:
        with self.lock:
            self.live.setdefault(sid, {}).update(kw)

    # ------------------------------------------------------------------------------------------
    def _run(self, sid: str) -> None:
        db = SessionLocal()
        last_db_write = 0.0
        try:
            s = db.get(AnalysisSession, sid)
            if s is None:
                return
            if sid in self.cancelled:
                s.status = "cancelled"
                db.commit()
                return
            video = s.video
            s.status = "running"
            s.started_at = now()
            s.message = "Loading detector"
            db.commit()
            self._set(sid, status="running", stage="loading", message=s.message, progress=0.0)

            cfg = AnalysisConfig.from_overrides(s.config)
            sim = None
            if s.mode == "simulated":
                with open(settings.data_dir / "videos" / video.id / "synthetic.json", encoding="utf-8") as f:
                    sim = json.load(f)["detections"]
            out_dir = settings.data_dir / "sessions" / sid

            def progress(frac: float, info: dict) -> None:
                nonlocal last_db_write
                self._set(sid, progress=round(frac, 4), stage="analysing", info=info,
                          message=f"Analysed {info['frames']} / {info['planned_frames']} frames")
                if time.time() - last_db_write > 1.5:
                    last_db_write = time.time()
                    s.progress = frac
                    s.message = f"Analysed {info['frames']} / {info['planned_frames']} frames"
                    db.commit()

            result = run_analysis(video.path, str(out_dir), cfg, s.zones, s.mode, settings.model_path,
                                  sim_detections=sim, progress=progress, cancel=lambda: sid in self.cancelled)
            self._set(sid, stage="saving", message="Saving tracks and events", progress=0.995)

            for t in result["tracks"]:
                db.add(Track(session_id=sid, track_id=t["track_id"], category=t["category"], first_frame=t["first_frame"],
                             last_frame=t["last_frame"], mean_conf=t["mean_conf"], reliability=t["reliability"],
                             hits=t["hits"], misses=t["misses"], points=t["points"], states=t["states"],
                             dominant_state=dominant_state(t["states"]), gt_id=t["gt_id"]))
            for ev in result["events"]:
                r = ev["risk"]
                row = Event(session_id=sid, kind=ev["kind"], risk_level=r["level"], severity=r["severity"],
                            confidence=r["confidence"], detection_confidence=r["detection_confidence"],
                            tracking_reliability=r["tracking_reliability"], interaction=ev["interaction"],
                            mechanism=ev["mechanism"], track_a=ev["track_a"], track_b=ev["track_b"], cat_a=ev["cat_a"],
                            cat_b=ev["cat_b"], t_start=ev["t_start"], t_end=ev["t_end"], t_peak=ev["t_peak"],
                            frame_start=ev["frame_start"], frame_end=ev["frame_end"], frame_peak=ev["frame_peak"],
                            metrics=ev["metrics"], risk=r, ped_state=ev["ped_state"],
                            boxes={"a": ev["box_a"], "b": ev["box_b"]}, snapshot=ev.get("snapshot"))
                db.add(row)
                db.flush()
                row.code = f"RG-{row.id:05d}"

            s.detector = result["detector"]
            for key in ("fps", "width", "height", "preview_width", "preview_height", "frames", "duration_s"):
                setattr(s, key, result[key])
            s.stats = {**result["stats"], "source_fps": result["source_fps"], "stride": result["stride"],
                       "tracks": len(result["tracks"]), "events": len(result["events"])}
            if s.mode == "simulated":
                with open(settings.data_dir / "videos" / video.id / "synthetic.json", encoding="utf-8") as f:
                    gt = json.load(f)["ground_truth"]
                s.evaluation = evaluate(result["events"], result["tracks"], gt, cfg.pet_near_miss_s)
            s.status = "completed"
            s.progress = 1.0
            s.finished_at = now()
            s.message = f"{len(result['events'])} events from {len(result['tracks'])} tracks"
            db.commit()
            self._set(sid, status="completed", progress=1.0, stage="done", message=s.message)
            log.info("session %s completed: %s", sid, s.message)
        except Cancelled:
            db.rollback()
            self._mark(db, sid, "cancelled", "Cancelled by user")
            shutil.rmtree(settings.data_dir / "sessions" / sid, ignore_errors=True)
        except Exception as exc:  # noqa: BLE001 - report every failure to the user
            db.rollback()
            log.error("session %s failed: %s\n%s", sid, exc, traceback.format_exc())
            self._mark(db, sid, "failed", str(exc)[:500])
        finally:
            db.close()
            self.cancelled.discard(sid)

    def _mark(self, db, sid: str, status: str, message: str) -> None:
        s = db.get(AnalysisSession, sid)
        if s is not None:
            s.status = status
            s.message = message
            s.finished_at = now()
            db.commit()
        self._set(sid, status=status, message=message, stage=status)


runner = JobRunner()
