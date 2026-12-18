# ROADGUARD AI — Testing and measured results

All numbers below were measured while building this version on a 2-vCPU cloud Linux VM without a GPU
(Python 3.13, Chrome headless). Re-run them on your laptop and replace these numbers before presenting.

## 1. Automated tests: `run.bat --test` (or `cd backend && python -m pytest`)
**42 passed (≈30 s).** Coverage by feature:

| Feature | Tests (backend/tests) |
|---|---|
| Geometry | segment intersection, parallel segments, closest approach, timed polyline crossings, point-in-polygon |
| Risk engine | high for small PET, low for large gap, low confidence → uncertain with indicative level, severity independent of evidence quality, missing factors not counted as safe, contributions sum to severity |
| Near-miss detection | crossing paths → candidate; parallel movement → no conflict; footpath pedestrian filtered by zones; vehicle–vehicle ignored; observed PET ≈ 0.5 s → near miss; 3 s gap → not a near miss; no duplicate events |
| Pedestrian states | stationary, walking straight, direction change, approaching crossing, short history → uncertain, tracking lost → uncertain |
| Explainability | explanation severity and PET equal the engine output in EN/TA/HI; limitations always present |
| Synthetic evaluation | ground truth as scripted; recall = precision = 1; 2.5 s interaction stored as conflict, not near miss; no events in the non-conflicting episode; occluded pedestrian keeps one ID |
| What-if | parked van removal lowers risk; deterministic; base scenario not mutated (reset-safe); speed raises stopping distance; low tracking lowers confidence not severity; comparison in 3 languages |
| Assistant | language detection + intent for EN/TA/HI; concepts; summary; translate; missing data reported instead of guessed |
| Map tiles | tile proxy rejects unknown providers and out-of-range tiles, lists providers in fallback order, serves cached tiles |
| API | health/system; upload type and content validation (415/422); full flow: synthetic → analysis → 3 events → explanations ×3 languages → snapshot → Range request (206) → review → simulate from event → invalid parameter (422) → Tamil assistant grounded on the event → analytics → CSV → hazards (201 / 422) |

## 2. Browser walk-through (headless Chrome, `tools/e2e_roadguard.py`)
22 checks: landing hero and 9-step demo flow, Command Centre, demo started from the UI and completed, object
inspector, near-miss cards + evidence + replay, review persisted, explanation factors, Tamil explanation,
**whole interface switches to Tamil**, **0 untranslated phrases**, pedestrian list and state band, simulator (van
removal HIGH → LOW, event scenario), assistant answers in EN/TA/HI, analytics evaluation table, **map tiles load
through the app's tile proxy**, hazard report created, no JavaScript errors.
In the build VM 20/22 passed: the map-tile check and the JavaScript-error check failed only because that VM has no
access to the map servers. Run it on a machine with internet to see 22/22.

## 3. Event detector on synthetic ground truth (simulated detector noise)

| Seed | TP | FP | FN | Mean abs PET error |
|---|---|---|---|---|
| 7 (default) | 2 | 0 | 0 | 0.066 s |
| 1 | 2 | 0 | 0 | 0.104 s |
| 2 | 2 | 0 | 0 | 0.119 s |
| 3 | 2 | 0 | 0 | 0.081 s |
| 4 | 2 | 0 | 0 | 0.163 s |
| 5 | 2 | 0 | 0 | 0.107 s |

Ground truth for seed 7: true PET 0.60 s → observed 0.69 s (near miss, high); 0.80 s → 0.84 s (near miss, high);
2.50 s → 2.43 s (potential conflict, medium). Mean warning lead time: **0.17 s**, which is too late for live alerts
(a listed weakness). Scope: this checks tracking + conflict + event logic under the noise model; it says nothing
about real-world detection accuracy. Only two near misses are scripted, so these are smoke-level numbers.

## 4. Real detector smoke test
A 4-second clip made by panning over Ultralytics' sample street photo (640×480) was uploaded through the API and
analysed with YOLO11n + ByteTrack: 4 people and 1 bus tracked with stable IDs, mean confidence 0.67–0.89,
**115.7 ms/frame detector, 8.2 fps end-to-end** on CPU. This proves the real pipeline runs; it is **not** an
accuracy measurement on traffic footage.
Found and fixed during this test: ByteTrack needs the `lap` package (now in `requirements-ai.txt`).

## 5. Install test
Fresh virtual environment from `requirements.txt` (no AI extras): server starts, synthetic analysis completes with
precision/recall 1.0, YOLO requests return a clear 503 explaining how to install the AI packages.
`run.bat` itself could not be executed in the Linux build environment. Please test it once on the demo laptop.

## 6. Manual checks still to do on your machine
- [ ] `run.bat` on Windows: first-run install, browser opens, demo works.
- [ ] A real road clip of yours: draw zones, analyse, check that events make sense; note false positives.
- [ ] Tamil and Hindi wording reviewed by native speakers (template file `backend/app/core/i18n.py`, assistant texts in `services/assistant.py`).
- [ ] Voice: text-to-speech voices for ta-IN / hi-IN exist on the demo laptop (Windows: Settings → Time & language → Speech).
- [ ] Map tiles load with internet (through `/api/tiles`); geolocation permission prompt works.
- [ ] Switching to தமிழ் or हिन्दी translates every screen (menu, headings, buttons, charts), not only the assistant.
- [ ] Record measured FPS on the demo laptop and update README §4.
