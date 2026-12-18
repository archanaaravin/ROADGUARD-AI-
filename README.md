---
title: RoadGuard AI
emoji: 🛡️
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# RoadGuard AI

**See the near-miss before it becomes a crash.**
Software that watches ordinary road video, finds the moments when a pedestrian and a two-wheeler *almost* collided,
explains why in English, தமிழ் and हिन्दी, and shows which fix would make that spot safer.

| | |
|---|---|
| 🎬 Demo video (≤ 2 min) | **[ADD LINK HERE]** |
| 📊 Pitch deck (PDF) | **[ADD LINK HERE]** |
| 📁 Proof-of-concept files (Google Drive) | **[ADD LINK HERE]** |
| ▶️ Run it yourself | [Proof of concept → Run it](#run-it-windows) |

> RoadGuard AI is a **software-only research prototype** for road-safety teams. It is not an autonomous-driving
> system and does not claim to prevent crashes on its own. It finds dangerous spots earlier, with evidence.

**Where each judging criterion is answered**

| Criterion | Section |
|---|---|
| Road safety impact | [2. Solution and impact](#2-our-solution-and-its-road-safety-impact) |
| Proof of concept | [3. Proof of concept](#3-proof-of-concept-what-works-today) |
| Novelty and innovation | [4. What is new](#4-what-is-new) |
| Solution and technical soundness | [5. How it works](#5-how-it-works) |
| Problem understanding and evidence | [1. The problem](#1-the-problem) |
| Feasibility and pilot readiness | [6. Pilot plan](#6-pilot-plan-cost-and-effort) |
| Demo video | [8. Demo video](#8-demo-video) |
| Scalability and cost | [7. Scalability](#7-scalability-and-cost) |

---

## 1. The problem

India's roads kill more people than any other country's, and most of them are **not in cars**.

| Fact | Figure | Source |
|---|---|---|
| Road deaths in India, 2023 | **1,72,890** from 4,80,583 crashes (≈ 20 deaths every hour) | MoRTH, *Road Accidents in India 2023* ([report](https://morth.nic.in/sites/default/files/Road-Accident-in-India-2023-Publications.pdf), [summary](https://theprint.in/india/india-saw-4-8-lakh-road-accidents-in-2023-tamil-nadu-accounted-for-14-highest-fatalities-in-up/2731870)) |
| Two-wheeler riders among those deaths | **44.8 %** (≈ 77,000 people) | MoRTH 2023 |
| Pedestrians among those deaths | **35,221** (≈ 20 %) | MoRTH 2023 ([analysis](https://opencity.in/road-crashes-in-2023-pedestrians-left-high-and-dry-as-fatalities-mount/)) |
| Tamil Nadu | **67,213 crashes** (most of any state, 13.9 % of India) and **18,347 deaths**; 8,113 two-wheeler deaths and 4,577 pedestrian deaths | MoRTH 2023; [DT Next](https://www.dtnext.in/news/tamilnadu/from-18347-to-18074-road-crash-deaths-marginally-down-in-tamil-nadu-831100), [DT Next](https://www.dtnext.in/news/tamilnadu/tamil-nadu-saw-8113-two-wheeler-accident-deaths-in-2023-one-third-werent-wearing-helmets-787798) |
| Worldwide | **1.19 million** road deaths a year; pedestrians 23 % and powered two/three-wheelers 21 %; the leading killer of people aged 5–29 | [WHO Global status report on road safety 2023](https://www.who.int/news/item/13-12-2023-despite-notable-progress-road-safety-remains-urgent-global-issue) |

**Why this keeps happening:** cities find dangerous spots by counting crashes after they happen. A junction has to
hurt people for a year or more before it shows up as a "black spot". Meanwhile, the same junction produces many
*near-misses* every day: a scooter that misses a child by half a second, a pedestrian hidden behind a parked van.
Nobody records them, so nobody fixes the spot until someone is hurt.

**Who we build for first:** school and campus safety committees, traffic police and city road engineers who already
have CCTV or can put a phone on a tripod, but have no way to turn that footage into evidence.

---

## 2. Our solution and its road-safety impact

RoadGuard turns ordinary road video into a list of **measured near-misses**, each with evidence and a reason.

1. **Detect and follow** every pedestrian, two-wheeler and vehicle (YOLO11n + ByteTrack).
2. **Measure** how close each crossing came, as a time gap (post-encroachment time, PET). Under ≈ 1 s is a near-miss.
3. **Explain** each alert in plain English, Tamil or Hindi: the time gap, closing speed, distance and how sure the AI is.
4. **Test fixes** in a what-if simulator: remove the parked van, lower the speed, move the crossing, and see the risk change.
5. **Act**: reviewers confirm or dismiss each alert; local people pin hazards on a map; reports export as CSV/JSON.

**How this saves lives.** Traffic engineers have used near-miss counting (the *traffic conflict technique*) for
decades because near-misses are far more frequent than crashes and point to the same causes. RoadGuard automates it,
so a dangerous spot can be found in **days of footage instead of years of injuries**.

**Measurable outcome we will track in a pilot**

| Measure | How it is measured | Pilot target |
|---|---|---|
| High-risk near-misses per 1,000 pedestrian crossings at a site | RoadGuard count, confirmed by a reviewer | **−30 %** within 8 weeks of a fix (e.g. no-parking zone, speed hump, moved crossing) |
| Time to identify a dangerous spot | days of footage needed for a confirmed pattern | **≤ 7 days** (vs. a year or more of crash records) |
| Share of alerts confirmed by a human reviewer | confirmed ÷ (confirmed + dismissed) | **≥ 70 %** before scaling |

These are pilot targets, not results. The prototype makes all three measurable today.

**Theme fit:** two-wheeler and pedestrian safety, the two groups that make up about two-thirds of India's road deaths.

---

## 3. Proof of concept: what works today

Everything below runs on an ordinary laptop, offline, with no paid service.

### Run it (Windows)

1. Install **Python 3.11 or 3.12** from <https://www.python.org/downloads/> and tick **“Add python.exe to PATH”**.
2. Unzip `ROADGUARD-AI.zip` anywhere (avoid OneDrive-synced folders if possible).
3. Double-click **`run.bat`**.
   * First run: it creates `.venv`, installs the core packages, then YOLO11n + ByteTrack (Ultralytics + PyTorch CPU,
     roughly 1 GB). This needs internet and takes several minutes.
   * Later runs start in seconds and work offline (except the map tiles).
4. Your browser opens <http://127.0.0.1:8000>. API docs: <http://127.0.0.1:8000/docs>.

Options: `run.bat --no-ai` skips the PyTorch install (synthetic demo, simulator, assistant and map still work);
`run.bat --test` runs the automated tests. macOS/Linux: `./run.sh`.

### 60-second demo (the app numbers its screens 01–09 in this order)
1. **01 Command Centre** → **Run the demo**. A synthetic school-crossing scene is rendered and analysed live.
2. **02 Road Vision**: press play, toggle overlay layers, click a box to inspect it.
3. **03 Near-misses**: open `RG-00001`, view the evidence photo, replay, and confirm it as a reviewer.
4. **04 Why it's risky**: the factor bars and three separate gauges. Switch the whole app to தமிழ் or हिन्दी at the top right.
5. **06 What-if simulator**: switch off *A van is parked at the pickup point*. Risk drops from HIGH to LOW because the rider sees the child at 33.7 m instead of 16.2 m.
6. **07 Safety assistant**: ask *“இந்த எச்சரிக்கை ஏன் வந்தது?”*.

Every screen opens with a one-line **What** and **Why** and three **Demo it** steps, so the demo can be followed without notes.
A 2-minute recording script is in [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md).


To analyse real footage: **AI Road Vision → drop a video**, optionally draw *Road* and *Crossing* zones on the first
frame, then **Start analysis**.


### Screens

| # | Screen | What it shows |
|---|---|---|
| 01 | Command Centre | One-glance summary: videos analysed, near-misses, pedestrians tracked, processing speed, what to open next. |
| 02 | Road Vision | Upload or demo scene, road/crossing zone editor, player with live AI overlay (boxes, IDs, trails, speed arrows, predicted paths), click-to-inspect. |
| 03 | Near-misses | Timeline, filters, evidence photo, focused replay, human review (confirm / dismiss), CSV export. |
| 04 | Why it's risky | Factor bars (time gap, urgency, closeness, approach), separate severity / confidence / tracking gauges, explanation in EN/TA/HI, read aloud. |
| 05 | Pedestrians | Per-person movement states over time (walking, approaching crossing, stopping, turning) with confidence; "uncertain" when unsure. |
| 06 | What-if simulator | Change speed, visibility, a parked van, crossing location; before/after risk with the reason it changed. |
| 07 | Safety assistant | Chat in English, Tamil or Hindi, answered only from stored evidence; voice in/out where the browser supports it. |
| 08 | Analytics | Charts, measured accuracy on ground-truth scenes, processing speed, CSV/JSON export. |
| 09 | Road hazard map | Report potholes, faded crossings, blind corners on a real map with verification status. |

The whole interface (menus, headings, buttons, charts, explanations) switches between English, தமிழ் and हिन्दी.

### Measured results (honest scope)

Measured on a 2-vCPU cloud Linux VM with no GPU. A laptop will differ; re-run before presenting.

| Check | Result |
|---|---|
| Automated tests (`run.bat --test`) | **42 passed** |
| Browser walk-through of every screen (`tools/e2e_roadguard.py`, headless Chrome) | **22 checks**, including "whole screen switches to Tamil" and "0 untranslated phrases" (the 2 map checks need internet for map images) |
| Near-miss detector on the synthetic scene, 6 noise seeds | **2/2 near-misses found, 0 false alarms**, time-gap error 0.07–0.16 s |
| YOLO11n + ByteTrack, 640×480, CPU only | ≈ 116 ms per frame, **≈ 8 fps end-to-end** |
| Mean warning lead time (synthetic) | 0.17 s: fine for after-the-fact review, too late for live in-vehicle alerts (see roadmap) |

The synthetic scores check the tracking and event logic with a simulated, noisy detector. They are **not**
real-world accuracy. Real footage is supported today (drop any MP4 into Road Vision); the plan for measuring
real-world accuracy on annotated clips is in [`docs/PLAN.md`](docs/PLAN.md) §5. Full test list: [`docs/TESTING.md`](docs/TESTING.md).

**Reproducible:** all code, model weights and one-click launchers are in this repository. No build step, no API keys.

---

## 4. What is new

| Existing approach | What it does | Gap RoadGuard fills |
|---|---|---|
| Crash records / black-spot lists (police FIRs, iRAD) | Lists places where people were already hurt | Reactive and slow; RoadGuard finds danger **before** injuries, from near-misses |
| In-vehicle ADAS and fleet pilots (e.g. [iRASTE](https://www.iiit.ac.in/iraste/), Nagpur) | Warns the driver of one equipped vehicle and maps "grey spots" | Needs hardware in every vehicle; RoadGuard uses **any fixed camera or phone** and looks at the crossing itself |
| Traffic-engineering conflict studies | Experts watch hours of video by hand | Slow and expensive; RoadGuard automates the measurement and keeps a human reviewer for the final call |
| Generic CCTV analytics | Counts objects or flags "too close" in pixels | No reason, no uncertainty, English only; RoadGuard measures **time gaps**, explains in **Tamil and Hindi**, and says when it is unsure |

**What we believe is genuinely new as a combination:**
- **Calibration-free near-miss measure.** Time gaps (PET) work from one ordinary camera without measuring the road.
- **Honest uncertainty.** Severity, confidence and tracking reliability are kept separate, with an explicit "uncertain" label.
- **From warning to fix.** The what-if simulator rebuilds a detected near-miss and tests which change removes the risk.
- **Local language, grounded.** Every explanation and assistant answer is built from stored numbers, in English, Tamil or Hindi; an optional LLM may only rephrase and is blocked from inventing figures.

We do not claim that no one has built parts of this; the combination, aimed at Indian pedestrians and two-wheelers, is our angle.

---

## 5. How it works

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


**Why it is more than "two objects are close":** a pair only becomes a candidate when their paths are projected to
cross with a small time gap, the condition persists, and the final label uses the **observed** time gap. A time is
meaningful without camera calibration, so distances in the image are never reported as metres.

**Safety and privacy by design:** footage is processed locally and never uploaded; faces can be blurred; data can be
deleted from the app; every alert is labelled *potential* until a person confirms it.

Full details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · API: [`docs/API.md`](docs/API.md) ·
Plan, risks and jury review: [`docs/PLAN.md`](docs/PLAN.md)

---

## 6. Pilot plan, cost and effort

**Pilot: two school crossings, 8 weeks.**

| Week | Step | Who |
|---|---|---|
| 0 | Agreement with one school and the local traffic police; consent signage at the crossings | Team + school |
| 1–2 | Record 2 hours a day (school arrival and dismissal) from an existing CCTV or a phone on a tripod; RoadGuard runs overnight on one laptop | Team |
| 2 | Reviewers confirm or dismiss every alert; report the top 3 dangerous patterns to the school and police | School safety committee |
| 3 | One low-cost fix per site (e.g. no-parking zone at the gate, volunteer crossing guard, speed hump) | Police / municipality |
| 4–8 | Keep recording; compare near-misses per 1,000 crossings before and after | Team |

**Cost of the pilot (estimates, Indian market prices)**

| Item | Cost |
|---|---|
| Software | **₹0** (open source; runs offline) |
| Camera | **₹0** with existing CCTV or a phone; or ≈ ₹3,000–6,000 for an outdoor IP camera per site |
| Computer | **₹0** with an existing laptop; or ≈ ₹25,000–35,000 for a mini PC that serves several cameras |
| Reviewer time | ≈ 30 minutes per site per day |
| **Total for 2 sites** | **≈ ₹0–50,000** |

**Effort and risks we already understand:** footage permission and privacy (local processing, consent signs, face
blur); night and rain accuracy (measure on real clips before scaling); alerts arrive after the event, so the first use
is planning and enforcement, not live warnings. The full risk register is in [`docs/PLAN.md`](docs/PLAN.md) §7.

---

## 7. Scalability and cost

- **Works anywhere there is a camera.** No road measurement or calibration is needed, because the core measure is a time gap.
- **Cheap compute.** At ≈ 8 fps on a 2-core CPU, one ordinary laptop analyses about **12 hours of footage a day**. A city
  can start with the laptops and CCTV it already has.
- **Language is built in.** Tamil and Hindi are complete today; another Indian language is one translation file
  (`frontend/js/i18n-dict.js`) plus the explanation templates.
- **Grows in steps.** 1 school → a district's schools → city CCTV control rooms. Each step reuses the same software;
  only the number of computers grows. Moving the detector to ONNX/OpenVINO is the next speed step.
- **Affordable where it is needed most.** No cloud bills, no per-camera licence, no internet required after setup,
  which suits small towns and government schools.

---

## 8. Demo video

**[ADD LINK HERE]**: a 2-minute walk-through of the working prototype. Script: [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md).

---

## Project layout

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


## Troubleshooting

* **Port 8000 already in use**: close the other program, or set `RG_PORT` in `backend/.env` and open that port.
* **“YOLO is not installed”**: run `run.bat` again with internet, or `.venv\Scripts\python -m pip install -r backend\requirements-ai.txt`.
* **Uploaded video will not open**: convert it to MP4 (H.264). Analysis is capped at 180 s per video by default (`max_seconds`).
* **Map is blank**: map tiles need internet the first time (the server fetches them and caches them in `data/tiles`). If both OpenStreetMap and Esri are unreachable the map shows a message; reports still save.
* **Start over**: delete `backend/data/roadguard.db`, `backend/data/videos` and `backend/data/sessions`.


## Licences and data

Ultralytics YOLO11 (code and weights) is **AGPL-3.0**: if you distribute a modified version or offer it as a network
service, read the licence obligations. Leaflet (BSD-2), Fraunces, Inter Tight, Noto Sans Tamil, Noto Sans Devanagari and JetBrains Mono (SIL OFL), map data
© OpenStreetMap contributors (ODbL) and Esri. Use only footage you are allowed to use, and never stage dangerous road experiments.
