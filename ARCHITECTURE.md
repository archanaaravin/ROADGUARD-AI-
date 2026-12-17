# ROADGUARD AI — Architecture

Beginner-friendly explanations are given for each design decision.

## 1. System overview

```
 Browser (frontend/, plain ES modules, no build step)
   │  REST JSON + Server-Sent Events (/api/...)
   ▼
 FastAPI app (backend/app/main.py)
   ├─ api/videos.py     upload + validation, synthetic scenarios, zones, thumbnails
   ├─ api/sessions.py   start/cancel analysis, SSE progress, tracks, preview video, pedestrians
   ├─ api/events.py     events, explanations (EN/TA/HI), evidence snapshots, human review
   └─ api/misc.py       health, system, what-if, assistant, analytics, hazards, CSV/JSON reports
        │
        ├─ jobs.py      one background worker thread → core/pipeline.py
        ├─ services/    assistant (grounded) · llm (optional) · analytics
        └─ models.py    SQLAlchemy → SQLite (data/roadguard.db), PostgreSQL via RG_DATABASE_URL
 core/ (pure Python, testable without the web server)
   detectors → tracker → motion → pedestrian → conflict → nearmiss → risk → explain/i18n
   whatif (simulator) · synthetic (scenario generator) · evaluation (ground-truth metrics)
```

**Why plain JavaScript modules and no React?** The judges and the team can run it with Python alone: no Node.js,
no build, nothing to break on demo day. Each screen is still its own module (`frontend/js/pages/*.js`) with a shared
API client, state store and UI kit, so a React port later is a mechanical change. The API contract is the same either way.

**Why one worker thread?** YOLO on a laptop CPU uses all cores. Two analyses at once would make both slower.
Jobs queue; progress streams to every open page.

## 2. Computer-vision pipeline (`core/pipeline.py`)

| Step | Implementation | Notes |
|---|---|---|
| Frame sampling | every `stride`-th frame, `analysis_fps` default 15 | `max_seconds` cap (180 s) |
| Detection | Ultralytics **YOLO11n** (COCO: person, bicycle, car, motorcycle, bus, truck), conf ≥ 0.30 | ~2.6 M parameters, CPU-friendly; AGPL-3.0 |
| Rider suppression | person whose lower half sits ≥ 35 % inside a two-wheeler box is dropped | avoids “pedestrian” riders |
| Tracking | **ByteTrack** (inside Ultralytics) for real video; IoU + Hungarian tracker for synthetic detections | stable IDs |
| Track loss | tracks *coast* with constant velocity up to 1 s, marked “not detected” | lowers reliability |
| Movement | foot point = bottom-centre of box; least-squares velocity over 0.6 s; scale = median box height | |
| Preview | H.264 MP4 via bundled FFmpeg (imageio-ffmpeg), optional head blur | plays in every browser |
| Evidence | annotated JPEG of each event's peak frame | |

**Why the foot point?** People and vehicles move on the ground. A camera maps the ground plane to the image with a
homography, which keeps straight lines straight and keeps intersections, so paths that cross on the road also cross
in the image. Times come from the frame rate, so the time between two users passing a point (PET) is valid without
calibration. Distances are not: a pixel near the horizon covers far more road than one near the camera.

## 3. Pedestrian movement states (`core/pedestrian.py`)
Window 1.2 s of detected positions. Order of tests: tracking lost → too little history → unstable tracking →
stationary (< 0.12 body-heights/s) → changing direction (> 40° between half-windows) → approaching crossing zone →
moving towards road zone → moving away from zones → walking straight (heading consistency ≥ 0.75) → uncertain.
Confidence = margin × sample coverage × tracking reliability × noise factor. Below 0.45 the state becomes
**uncertain** (the best guess is kept as `candidate`). Without drawn zones, zone-based states cannot occur.

## 4. Conflict analysis and events (`core/conflict.py`, `core/nearmiss.py`)
Pairs analysed: pedestrian ↔ any vehicle (including two-wheelers and bicycles), two-wheeler/bicycle ↔ car/bus/truck.
* **Projected crossing**: extend both velocities 3 s; if segments cross, arrival times *ta*, *tb*; gap = |ta − tb|.
* **Closest point of approach** under constant velocity, distance in body-heights.
* **Candidate** if gap ≤ 1.5 s and first arrival ≤ 3 s, or closing in with CPA ≤ 0.6 body-heights.
* **Scene context**: with zones drawn, a pedestrian who is off the road and not heading onto it is skipped.
* **Persistence** ≥ 0.3 s opens an event; absence > 0.6 s closes it; finalisation waits until both users have
  passed the point (max 5 s); cooldown 2 s prevents duplicates for the same pair.
* **Observed PET** = time between the two observed paths passing their crossing point.
* **Potential near miss** if observed PET ≤ 1.0 s or observed separation ≤ 0.4 body-heights **and** confidence is
  sufficient. Otherwise **potential conflict** (low-severity conflicts are not stored by default).
* A person can mark an event *confirmed* or *dismissed*. That is the only path to a “confirmed” label.

## 5. Risk engine (`core/risk.py`)
Severity = Σ factor score × weight, re-normalised over the factors actually measured.

| Factor | Weight | Score 0 → 1 | Why |
|---|---|---|---|
| time_gap (observed PET, else predicted gap) | 0.50 | 3.0 s → 0.5 s | time-based, calibration-free; PET under ~1–1.5 s is commonly treated as serious in surrogate-safety work |
| urgency (time to conflict point) | 0.20 | 4 s → 1 s | time-based |
| proximity (body-heights or metres) | 0.20 | 3 → 0.5 bh (5 → 1 m) | lower weight: perspective compresses depth |
| context (movement state / in crossing) | 0.10 | table in risk.py | scene context |

Levels: high ≥ 0.70, medium ≥ 0.40, else low. **Confidence** = 0.4·detector trust + 0.4·tracking reliability +
0.2·persistence (detector trust maps raw score 0.25→0 … 0.75→1, times visibility). If confidence < 0.45, or fewer
than two measured factors exist, the level is **uncertain** and the severity level is shown only as *indicative*.
These weights are engineering defaults, **not fitted to data**; all live in `core/settings.py` and can be overridden
per analysis.

## 6. Explainability (`core/explain.py`, `core/i18n.py`)
Explanations are assembled from the stored risk factors, metrics and limitations through templates in three
languages. No LLM is involved. The assistant may optionally pass that text to an LLM to rephrase it. The reply is
**rejected** if it contains any number not present in the facts (`services/llm.py`).

## 7. What-If simulator (`core/whatif.py`)
Constant-speed point agents with safety radii; one optional instant pedestrian turn; driver yields only if the
pedestrian is in or about to enter the crossing **and visible** (within 80 m × visibility, sight line not blocked by a
parked-vehicle rectangle); 1.5 s reaction, 6 m/s² braking, resume after the lane clears. Outputs simulated PET,
minimum separation, stopping feasibility and the same risk assessment. Scenarios rebuilt from analysed events run in
image pixels with no driver model. All results are labelled *simulated*.

## 8. Synthetic scenarios (`core/synthetic.py`)
A pinhole camera (f = 820 px, 6 m high, 18° pitch) renders a scripted street (four episodes, 40 s). A simulated
detector adds 2 % box jitter, confidence noise, 3 % misses, occlusion drops (> 55 % covered) and 1 % false
positives. Ground-truth PETs are exact, enabling precision/recall of the **event logic**. Every frame carries a
“SYNTHETIC” watermark.

## 9. Database schema (SQLite, `models.py`)

| Table | Key columns |
|---|---|
| videos | id, filename, source (upload/synthetic), path, size, width, height, fps, duration, zones (JSON), meta (JSON) |
| analysis_sessions | id, video_id → videos, status, progress, mode (yolo/simulated), detector, config, zones, fps, dims, stats, evaluation, timestamps |
| tracks | session_id → sessions, track_id, category, frames, mean_conf, reliability, hits/misses, points (JSON), states (JSON), dominant_state; unique (session_id, track_id) |
| events | code RG-#####, session_id, kind, risk_level, severity, confidence, detection_confidence, tracking_reliability, interaction, mechanism, tracks, times/frames, metrics, risk (JSON), snapshot, review_status/note/at |
| explanations | event_id, lang, payload (cached), unique (event_id, lang) |
| simulation_runs | scenario_key, source_event_id, params, original/modified risk, comparison (EN/TA/HI) |
| assistant_messages | conversation_id, role, language, text, intent, grounding, used_llm |
| hazard_reports | lat, lng, category, description, location_source (gps/simulated/manual), verification, timestamps |

Indexes on all foreign keys, status, kind, risk level, review status and created_at. Schema versioning lives in
`database.py` (`SCHEMA_VERSION` + SQL migration steps).

## 10. Privacy & reliability
Local processing only; uploads validated (extension, size streamed to disk, decodability); partial uploads cleaned at
start-up; optional head blur in stored previews; configurable retention (`RG_RETENTION_DAYS`); delete video removes
its analyses and files; secrets only in `backend/.env` (never sent to the browser); CORS restricted to localhost
origins; interrupted jobs are marked failed on restart; all errors return JSON with a readable message.
