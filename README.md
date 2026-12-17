---
title: RoadGuard AI
emoji: 🛡️
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# ROADGUARD AI

**AI-Powered Two-Wheeler and Pedestrian Safety System**
*Context-aware predictive safety intelligence: see the risk, understand the movement, warn with context.*

ROADGUARD AI is a **software-only driver-assistance research prototype**. It analyses road video, tracks
pedestrians and vehicles, estimates pedestrian movement states, measures how close interactions came
(post-encroachment time), classifies *potential* conflicts and near misses, and explains every alert in
English, தமிழ் and हिन्दी. It is **not** an autonomous driving system and it does **not** guarantee that
accidents are prevented.

---

## 1. Quick start (Windows)

1. Install **Python 3.11 or 3.12** from <https://www.python.org/downloads/> and tick **“Add python.exe to PATH”**.
2. Unzip `ROADGUARD-AI.zip` anywhere (avoid OneDrive-synced folders if possible).
3. Double-click **`run.bat`**.
   * First run: it creates `.venv`, installs the core packages, then YOLO11n + ByteTrack (Ultralytics + PyTorch CPU,
     roughly 1 GB). This needs internet and takes several minutes.
   * Later runs start in seconds and work offline (except the map tiles).
4. Your browser opens <http://127.0.0.1:8000>. API docs: <http://127.0.0.1:8000/docs>.

Options: `run.bat --no-ai` skips the PyTorch install (synthetic demo, simulator, assistant and map still work);
`run.bat --test` runs the automated tests. macOS/Linux: `./run.sh`.

### 60-second demo
1. Landing page → **Run the 40-second demo**. A synthetic street scene is rendered and analysed live.
2. **AI Road Vision**: press play, toggle overlay layers, click a box to inspect it.
3. **Near-Miss Intelligence**: open `RG-00001`, view the evidence frame, replay, and confirm it as a reviewer.
4. **Explainable AI**: factor contributions, three separate gauges, explanation in தமிழ் / हिन्दी (speaker button reads it aloud where a voice exists).
5. **What-If Simulator**: switch off *Parked van*. Risk drops from HIGH to LOW because the rider sees the child at 33.7 m instead of 16.2 m.
6. **AI Safety Assistant**: ask *“இந்த எச்சரிக்கை ஏன் வந்தது?”*.

To analyse real footage: **AI Road Vision → drop a video**, optionally draw *Road* and *Crossing* zones on the first
frame, then **Start analysis**.

---

## 2. What is in the box

| Screen | What it does (all data comes from the backend) |
|---|---|
| Landing | Animated perspective street scene: live tracking boxes, projected paths and a time-gap computed every frame. Includes mouse parallax, a custom cursor, a scroll-mouse cue and scroll-driven storytelling (path drawing, sticky pipeline). |
| Command Centre | System status, KPIs, live progress of the running analysis (Server-Sent Events), risk distribution, recent alerts. |
| AI Road Vision | Upload (type/size validated) or synthetic scenario; polygon zone editor; analysis settings; player with frame-synchronised overlays (boxes, IDs, trails, velocity, 2 s projections, movement states, zones, events); object inspector. |
| Near-Miss Intelligence | Timeline, filters, event cards, annotated evidence frame, focused replay, explanation, human review (confirm / dismiss), history, CSV export. |
| Explainable AI | Peak-frame visual explanation (observed paths, projections, predicted conflict point, observed crossing point), factor contributions against their weights, separate severity / confidence / tracking gauges, multilingual explanation with limitations. |
| Pedestrian Intelligence | Per-pedestrian state timeline, trail coloured by state, heading compass, confidence-over-time with the 0.45 reporting threshold, crossing-zone entries. |
| What-If Simulator | Documented kinematic model; presets in metres plus scenarios rebuilt from analysed events (image pixels); before/after risk; PET, separation, stopping distance, sight line blocked by a parked van; explanation of the change. |
| AI Safety Assistant | Grounded answers in EN/TA/HI from stored events, tracks and simulation runs; safety concepts; voice input/output where the browser supports it; optional LLM rephrasing guarded against new numbers. |
| Analytics & Reports | Risk, kinds, interactions, movement-state shares, confidence and reliability histograms, measured processing performance, synthetic ground-truth evaluation, CSV/JSON export. |
| Road Intelligence | Leaflet map. Tiles come through the app's own `/api/tiles` proxy (OpenStreetMap, then Esri as a backup) and are cached on disk, so school networks and ad-blockers no longer leave the map blank; geolocation with permission (else clearly labelled simulated location); user hazard reports with categories, filters and verification status. AI video events are deliberately *not* mapped (no reliable location metadata). |

---

## 3. How the analysis works (short version)

```
video → sample ~15 fps → YOLO11n detection → ByteTrack IDs → foot-point history + least-squares velocity
      → pedestrian movement state (velocity + zones + uncertainty)
      → pair analysis: projected path crossing (arrival-time gap) + closest approach
      → persistence ≥ 0.3 s → event opened → closed → wait until both users pass the point
      → observed post-encroachment time (PET) → near miss if PET ≤ 1.0 s and evidence is sufficient
      → risk engine: severity (weighted) | confidence | tracking reliability   → explanation (EN/TA/HI)
```

Why it is more than “two objects are close”: a pair only becomes a candidate when their **paths are projected to
cross with a small time gap** (or they converge to a close pass), the condition **persists**, and the final label uses
the **observed PET**. PET is a *time*, so it is meaningful without camera calibration. Image distances are never
reported as metres; they are shown in pixels or “body-heights”.

Full details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · API: [`docs/API.md`](docs/API.md) ·
Plan, team split, risks, jury review: [`docs/PLAN.md`](docs/PLAN.md) · Measured results: [`docs/TESTING.md`](docs/TESTING.md)

---

## 4. Measured results (honest scope)

Measured in the build environment (2-vCPU cloud Linux VM, no GPU). Your laptop will differ.

| Check | Result |
|---|---|
| Automated tests (`run.bat --test`) | 41 passed |
| Browser walk-through of every screen (headless Chrome) | 19 / 19 checks, no JavaScript errors |
| Near-miss detector on the synthetic scenario (6 noise seeds) | 2/2 near misses found, 0 false positives, PET error 0.07–0.16 s |
| Mean warning lead time on the synthetic scenario | 0.17 s (a known weakness; see docs/PLAN.md) |
| YOLO11n + ByteTrack, 640×480, CPU | ≈116 ms/frame detector, ≈8 fps end-to-end |

The synthetic metrics test the tracking, conflict and event logic under a simulated detector. They are **not** a
measure of real-world accuracy. No real-world accuracy claims are made: that requires annotated footage
(see the annotation plan in docs/PLAN.md).

---

## 5. Project layout

```
ROADGUARD-AI/
├─ run.bat / run.sh            one-click launchers
├─ backend/
│  ├─ app/
│  │  ├─ core/                 analysis engine (no web, no DB): geometry, motion, tracker, detectors,
│  │  │                        pedestrian, conflict, risk, nearmiss, explain, i18n, whatif, synthetic,
│  │  │                        evaluation, pipeline, settings
│  │  ├─ api/                  FastAPI routers: videos, sessions, events, misc (simulate, assistant, analytics, hazards, reports)
│  │  ├─ services/             assistant (grounded), llm (optional rephrasing), analytics
│  │  ├─ models.py             SQLAlchemy tables      ├─ jobs.py   background analysis worker + live progress
│  │  ├─ config.py             environment settings   └─ main.py   app entry point
│  ├─ tests/                   pytest suite
│  ├─ data/models/yolo11n.pt   detector weights (AGPL-3.0, Ultralytics)
│  ├─ requirements.txt         core           requirements-ai.txt   YOLO + ByteTrack
│  └─ .env.example
├─ frontend/                   no build step: index.html, css/, js/ (one module per screen), vendor/ (Leaflet, fonts)
└─ docs/
```

## 6. Troubleshooting
* **Port 8000 already in use**: close the other program, or set `RG_PORT` in `backend/.env` and open that port.
* **“YOLO is not installed”**: run `run.bat` again with internet, or `.venv\Scripts\python -m pip install -r backend\requirements-ai.txt`.
* **Uploaded video will not open**: convert it to MP4 (H.264). Analysis is capped at 180 s per video by default (`max_seconds`).
* **Map is blank**: map tiles need internet the first time (the server fetches them and caches them in `data/tiles`). If both OpenStreetMap and Esri are unreachable the map shows a message; reports still save.
* **Start over**: delete `backend/data/roadguard.db`, `backend/data/videos` and `backend/data/sessions`.

## 7. Licences and data
Ultralytics YOLO11 (code and weights) is **AGPL-3.0**: if you distribute a modified version or offer it as a network
service, read the licence obligations. Leaflet (BSD-2), Fraunces, Inter Tight, Noto Sans Tamil, Noto Sans Devanagari and JetBrains Mono (SIL OFL), map data
© OpenStreetMap contributors (ODbL) and Esri. Use only footage you are allowed to use, and never stage dangerous road experiments.
