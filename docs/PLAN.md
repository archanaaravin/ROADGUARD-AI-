# ROADGUARD AI — Team plan, roadmap, risks and jury review

## 1. Answers to the five planning questions

1. **Can all five features run software-only?** Yes, and they do in this build: detection/tracking (YOLO11n +
   ByteTrack on CPU), movement states, near-miss events, explanations, simulator, multilingual assistant, map.
   Real-time speed on a laptop CPU is the constraint (≈8 fps measured on a 2-vCPU VM), so analysis runs as a
   background job on recorded footage rather than live webcam-first.
2. **Credible near-miss detection?** Use time, not pixels: projected path crossing with an arrival-time gap,
   persistence, waiting until both users pass, then the observed post-encroachment time. Separate severity, confidence
   and tracking reliability. Label results as *potential* and let a person confirm.
3. **Pedestrian analysis beyond tracking?** Combine velocity with scene zones (road, crossing) and a calibrated
   “uncertain” output; track direction change and zone approach over a 1.2 s window, with confidence.
4. **Meaningful what-if without pretending to be physics?** A small documented kinematic model (constant speed,
   reaction time, braking, visibility, line-of-sight occlusion) whose outputs (PET, stopping feasibility) are standard,
   interpretable quantities. Everything is labelled *simulated*.
5. **Assistant grounded in evidence?** Intent routing + database queries + templates; an LLM may only rephrase,
   and a numbers guard rejects any figure the facts do not contain. Missing data is reported as missing.

## 2. Three-person responsibility matrix

| Area | Member 1: AI & CV | Member 2: Backend & systems | Member 3: Frontend & product |
|---|---|---|---|
| Owns | `core/detectors, tracker, motion, pedestrian, conflict, nearmiss, risk, synthetic, evaluation` | `api/*, jobs.py, models.py, database.py, services/*, core/whatif.py` | `frontend/*` (landing, 9 screens, overlay, motion system) |
| Next tasks | annotate 20 real clips; tune thresholds; homography calibration option; earlier warnings | PostgreSQL + Alembic option; auth for multi-user; retention jobs; WebSocket live webcam mode | accessibility audit; mobile layout; React port if desired; demo polish |
| Reviews | backend PRs touching `core/` | all API changes | UI copy for honesty (no over-claiming) |

All three must be able to explain the pipeline diagram and the risk model in `ARCHITECTURE.md`.
**API contract**: `docs/API.md` + `/docs`. Change a response shape only with a PR that updates both sides and the tests.

### GitHub workflow
* `main` is always runnable (`run.bat` works). Work on short branches: `feat/cv-homography`, `fix/vision-seek`.
* Pull request → one reviewer → `run.bat --test` (or `python -m pytest`) must pass → squash merge.
* Avoid merge conflicts by file ownership (table above) and small PRs; rebase on `main` daily (`git pull --rebase`).
* Never commit `backend/.env`, `backend/data/*` (except the model) or `.venv`.
* Integration test before every demo: fresh clone → `run.bat` → run the 60-second demo script.

## 3. Roadmap and status

| Phase | Deliverable | Status in this build | Definition of done |
|---|---|---|---|
| 1 Foundation | repo, FastAPI, SQLite, static frontend, health | ✅ done | `run.bat` starts, `/api/health` ok |
| 2 Computer vision | upload, sampling, YOLO11n, ByteTrack, overlays | ✅ done | real clip analysed; overlay in sync |
| 3 Safety intelligence | movement, states, conflicts, events, risk | ✅ done | synthetic P/R measured; unit tests pass |
| 4 Explainability | factors, evidence frames, EN/TA/HI | ✅ done | explanation numbers equal engine output (tested) |
| 5 What-if | scenarios, parameters, comparison | ✅ done | deterministic; base scenario not mutated (tested) |
| 6 Assistant | intents, grounding, translation, fallback | ✅ done; native-speaker review pending | missing data reported; TA/HI answers |
| 7 Premium UI | landing, motion, 9 screens | ✅ done | 19/19 browser checks, no JS errors |
| 8 Validation on real footage | annotated clips, precision/recall | ⏳ **next** | see §5 |
| 9 Presentation | demo video, slides, architecture diagram | ⏳ next | rehearsed twice on the demo laptop |

## 4. Datasets (verify every licence on the official site before use)

| Dataset | What it provides | How it helps ROADGUARD | Near-miss labels? |
|---|---|---|---|
| JAAD | driving clips with pedestrian boxes and behaviour annotations around crossings | movement-state and crossing-behaviour validation | No |
| PIE | longer driving video with pedestrian intention annotations | compare our movement states with annotated intention, honestly as different things | No |
| BDD100K | large, diverse driving video with detection and tracking labels | detection/tracking robustness (night, rain) | No |
| CityPersons | pedestrian boxes on Cityscapes images | pedestrian detection under crowding | No |
| MOT17 / MOT20 | multi-object tracking benchmarks | ByteTrack ID stability (IDF1, ID switches) | No |

Most are released for research and often non-commercial use. Check terms before redistributing clips.
**None of them labels near misses**, so they validate components (detection, tracking, states), not the event classifier.

## 5. Annotation & evaluation plan for real footage
1. Record or collect 20–40 legal clips of school/campus crossings (fixed camera, 20–60 s each; no staged danger).
2. Annotate per clip: road & crossing polygons; for each VRU–vehicle interaction the frame where each user passes the
   shared point. Two annotators, disagreements resolved, giving a ground-truth PET per interaction.
3. Label interactions with PET ≤ 1.0 s as near-miss ground truth (and PET ≤ 3 s as conflicts).
4. Run ROADGUARD, then report precision, recall, F1, false-positive rate per hour, PET error, warning lead time,
   tracking stability (ID switches) and processing FPS, with hardware and the train/tune vs test split stated.
5. Tune thresholds only on the tuning split; report on the untouched test split.

## 6. Competitor and innovation analysis (to do, with sources)
This build does not include a researched competitor survey. Before the pitch, collect sources (papers, product
pages) on: surrogate-safety video analytics for traffic engineering; ADAS pedestrian detection; pedestrian
crossing-intention research using JAAD/PIE; near-miss video analytics vendors. For each, record what it does, its
approach, its limitations and a link. Present ROADGUARD's defensible angle as the **combination**: two-wheeler +
pedestrian focus, calibration-free time-based measures, separate confidence/reliability, a what-if simulator tied to
analysed events, and grounded multilingual (Tamil/Hindi) explanations. Do not claim global uniqueness.

## 7. Risk and limitation register

| Risk / limitation | Impact | Mitigation in build | Next step |
|---|---|---|---|
| No camera calibration | distances approximate | time-based PET weighted highest; body-height units; labelled | optional 4-point homography to metres |
| Occlusion | missed users, broken tracks | coasting 1 s; reliability lowers confidence | longer re-ID, appearance features |
| CPU speed | ≈8 fps on weak CPUs | frame sampling, background jobs | ONNX/OpenVINO export, GPU if available |
| Warning lead time 0.17 s (synthetic) | alerts arrive late for live use | events judged post-hoc for review use | lower persistence, use “approaching” state for early alerts |
| Threshold choice | false positives/negatives | all thresholds in settings.py, per-session overrides | tune on annotated split |
| Translation quality | misleading TA/HI wording | templates only, no MT | native-speaker review, user testing |
| Over-trust by users | unsafe reliance | “potential”, uncertainty, advisory everywhere | usability study |
| AGPL licence (Ultralytics) | obligations when distributing | documented | consider an Apache-licensed detector if needed |
| Privacy | footage of people | local processing, head blur, retention, delete | face blur model, consent signage |

## 8. Critical jury review

**Ten reasons a jury may select it**
1. Working end-to-end product, not slides: upload → analysis → events → explanation → review.
2. Time-based, calibration-free near-miss measure (PET) instead of “boxes are close”.
3. Severity, confidence and tracking reliability kept separate, with an honest *uncertain* class.
4. Explanations generated from engine numbers, tested to match in three languages.
5. Tamil and Hindi support with a grounded assistant: clear local social impact.
6. What-if simulator that connects to analysed events and shows occlusion by parked vehicles.
7. Measured evaluation harness (synthetic ground truth) and 41 automated tests.
8. Human-in-the-loop review that separates algorithmic labels from confirmed incidents.
9. Polished, distinctive UI with motion design that serves the story.
10. Runs on a laptop, offline, one click, no hardware.

**Ten reasons a jury may reject it, and the fix for each**
1. *No real-footage accuracy numbers.* Annotate 20+ clips (§5) and report precision/recall before the finals.
2. *Synthetic evaluation looks too perfect.* Show it as a logic test only; add harder synthetic cases (crowds, night noise).
3. *Late warnings (0.17 s lead).* Add an early-alert mode using projected gaps and “approaching” states; report lead time.
4. *Image-plane distances.* Add optional homography calibration from four known road points.
5. *CPU speed for live use.* Export to ONNX/OpenVINO; show the measured FPS honestly.
6. *Threshold weights look arbitrary.* Show the sensitivity analysis and tuning on annotated data.
7. *Translations unverified.* Native-speaker review log; collect feedback from target users.
8. *Similar commercial tools exist.* Do the sourced competitor analysis (§6) and pitch the combination, not uniqueness.
9. *AGPL licensing questions.* Prepare a one-slide licence answer and an alternative-detector plan.
10. *Unclear user.* Define the first user (school safety committee / campus security) and their weekly workflow.

## 9. Demo strategy (5 minutes)
1. 0:00 Problem (landing hero, scroll to “detecting ≠ understanding”).
2. 0:40 Live: synthetic demo analysis starts; while it runs, explain the pipeline section.
3. 1:40 Road Vision overlays → Near-Miss card RG-00001 → evidence frame → confirm as reviewer.
4. 2:40 Explainable AI in Tamil; point at the three separate gauges.
5. 3:20 What-If: remove the parked van (HIGH → LOW), raise speed.
6. 4:00 Assistant in Hindi; analytics evaluation table with its scope disclaimer.
7. 4:30 Limitations slide and next steps (§5).
Backup: a pre-analysed database copy (`backend/data`) in case the laptop is slow; a screen recording of the full flow.
