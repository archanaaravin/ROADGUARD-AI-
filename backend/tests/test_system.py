"""Synthetic end-to-end evaluation, what-if simulator, assistant and REST API tests."""
import os
import tempfile
import time

import pytest

os.environ.setdefault("RG_DATA_DIR", tempfile.mkdtemp(prefix="rg_test_"))

from fastapi.testclient import TestClient  # noqa: E402

from app.core import synthetic, whatif  # noqa: E402
from app.core.evaluation import evaluate  # noqa: E402
from app.core.pipeline import run_analysis  # noqa: E402
from app.core.settings import AnalysisConfig  # noqa: E402
from app.main import app  # noqa: E402
from app.services.assistant import classify, detect_language  # noqa: E402


@pytest.fixture(scope="module")
def synthetic_run(tmp_path_factory):
    d = tmp_path_factory.mktemp("syn")
    g = synthetic.generate("demo_mix", str(d / "demo.mp4"))
    r = run_analysis(str(d / "demo.mp4"), str(d / "out"), AnalysisConfig(), g["zones"], "simulated", "unused",
                     sim_detections=g["detections"])
    return g, r


# ----------------------------------------------------------------------------------- synthetic evaluation
def test_synthetic_ground_truth_is_as_scripted(synthetic_run):
    g, _ = synthetic_run
    pets = sorted(x["pet_s"] for x in g["ground_truth"])
    assert pets == pytest.approx([0.6, 0.8, 2.5], abs=0.02)


def test_event_detector_against_ground_truth(synthetic_run):
    g, r = synthetic_run
    ev = evaluate(r["events"], r["tracks"], g["ground_truth"])
    assert ev["recall"] == 1.0 and ev["precision"] == 1.0
    assert ev["mean_abs_pet_error_s"] < 0.15
    # The 2.5 s interaction is stored as a potential conflict, not a near miss.
    pc = [c for c in ev["ground_truth_conflicts"] if c["gt"]["pet_s"] > 2]
    assert pc and pc[0]["event_kind"] == "potential_conflict"


def test_non_conflicting_episode_produces_no_events(synthetic_run):
    _, r = synthetic_run
    assert not [e for e in r["events"] if 20.0 <= e["t_start"] <= 29.0]


def test_tracks_survive_occlusion(synthetic_run):
    _, r = synthetic_run
    p5 = [t for t in r["tracks"] if t["gt_id"] == "P5"]
    assert len(p5) == 1, "pedestrian behind the bus keeps one ID"


# ----------------------------------------------------------------------------------- what-if simulator
def test_whatif_removing_parked_van_lowers_risk():
    scn = whatif.preset_scenarios()["school_crossing"]
    a, b = whatif.simulate(scn), whatif.simulate(scn, {"parked_van": False})
    assert a["risk"]["level"] == "high" and b["risk"]["level"] == "low"
    assert b["worst"]["yield"]["distance_m"] > a["worst"]["yield"]["distance_m"]


def test_whatif_is_deterministic_and_reset_safe():
    scn = whatif.preset_scenarios()["mid_block"]
    assert whatif.simulate(scn)["risk"] == whatif.simulate(scn)["risk"]
    whatif.simulate(scn, {"use_crossing": True})
    assert scn["params"] == scn["params_default"], "a run must not mutate the base scenario"


def test_whatif_speed_increases_stopping_distance():
    scn = whatif.preset_scenarios()["school_crossing"]
    slow = whatif.simulate(scn, {"vehicle_speed_kmh": 20, "parked_van": False})["worst"]
    fast = whatif.simulate(scn, {"vehicle_speed_kmh": 50, "parked_van": False})["worst"]
    assert fast["stopping_distance_m"] > slow["stopping_distance_m"]


def test_whatif_low_tracking_confidence_lowers_confidence_not_severity():
    scn = whatif.preset_scenarios()["mid_block"]
    a = whatif.simulate(scn)["risk"]
    b = whatif.simulate(scn, {"tracking_confidence": 0.2, "detection_confidence": 0.3})["risk"]
    assert b["confidence"] < a["confidence"] and b["severity"] == a["severity"]


def test_whatif_comparison_in_three_languages():
    scn = whatif.preset_scenarios()["school_crossing"]
    a, b = whatif.simulate(scn), whatif.simulate(scn, {"parked_van": False})
    for lang in ("en", "ta", "hi"):
        assert len(whatif.compare(a, b, lang)["lines"]) >= 2


# ----------------------------------------------------------------------------------- assistant routing
@pytest.mark.parametrize("text,lang", [("Why was this alert raised?", "en"), ("இந்த எச்சரிக்கை ஏன் வந்தது?", "ta"),
                                       ("यह चेतावनी क्यों आई?", "hi")])
def test_assistant_language_and_intent(text, lang):
    assert detect_language(text, "en") == lang
    assert classify(text) == "why"


def test_assistant_concepts_and_summary():
    assert classify("What is post-encroachment time?") == "concept:pet"
    assert classify("Summarise today's potential near-miss events") == "summary"
    assert classify("translate this to Tamil") == "translate"


# ----------------------------------------------------------------------------------- REST API
@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health_and_system(client):
    assert client.get("/api/health").json()["status"] == "ok"
    assert "analysis_defaults" in client.get("/api/system").json()


def test_upload_validation(client):
    assert client.post("/api/videos", files={"file": ("x.txt", b"x", "text/plain")}).status_code == 415
    assert client.post("/api/videos", files={"file": ("x.mp4", b"not a video", "video/mp4")}).status_code == 422


def test_assistant_reports_missing_data_instead_of_guessing(client):
    r = client.post("/api/assistant", json={"message": "Why did ROADGUARD AI generate this warning?", "lang": "en"}).json()
    if r["grounding"]:
        pytest.skip("database already has events")
    assert "No analysed events" in r["reply"]


def test_full_api_flow(client):
    v = client.post("/api/videos/synthetic", json={"scenario": "demo_mix"}).json()
    s = client.post("/api/sessions", json={"video_id": v["id"]}).json()
    for _ in range(240):
        st = client.get(f"/api/sessions/{s['id']}").json()
        if st["status"] not in ("queued", "running"):
            break
        time.sleep(0.5)
    assert st["status"] == "completed", st["message"]
    events = client.get(f"/api/events?session_id={s['id']}").json()
    assert len(events) == 3 and sum(e["kind"] == "potential_near_miss" for e in events) == 2
    eid = events[0]["id"]
    for lang in ("en", "ta", "hi"):
        assert client.get(f"/api/events/{eid}/explanation?lang={lang}").json()["factors"]
    assert client.get(f"/api/events/{eid}/snapshot").headers["content-type"] == "image/jpeg"
    r = client.get(f"/api/sessions/{s['id']}/preview", headers={"Range": "bytes=0-99"})
    assert r.status_code == 206
    assert client.patch(f"/api/events/{eid}/review", json={"status": "confirmed"}).json()["review_status"] == "confirmed"
    assert client.post("/api/simulate", json={"event_id": eid, "params": {"vehicle_speed_factor": 0.5}}).status_code == 200
    assert client.post("/api/simulate", json={"scenario_key": "school_crossing", "params": {"nope": 1}}).status_code == 422
    a = client.post("/api/assistant", json={"message": "இந்த எச்சரிக்கை ஏன் வந்தது?", "event_id": eid}).json()
    assert a["language"] == "ta" and a["grounding"][0]["id"] == eid
    assert client.get("/api/analytics").json()["totals"]["events"] >= 3
    assert client.get("/api/reports/events.csv").text.startswith("code,")
    h = client.post("/api/hazards", json={"lat": 13.08, "lng": 80.27, "category": "pothole", "location_source": "simulated"})
    assert h.status_code == 201 and h.json()["source"] == "user_report"
    assert client.post("/api/hazards", json={"lat": 13, "lng": 80, "category": "aliens"}).status_code == 422


# ----------------------------------------------------------------------------------- map tile proxy
def test_tile_proxy_validates_and_serves_cache(client):
    from app.config import settings
    assert client.get("/api/tiles/nope/1/0/0").status_code == 404
    assert client.get("/api/tiles/osm/3/9/0").status_code == 404  # x out of range for z=3
    assert [p["key"] for p in client.get("/api/tiles/info").json()["providers"]] == ["osm", "esri"]
    cached = settings.data_dir / "tiles" / "osm" / "2" / "1" / "1.png"
    cached.parent.mkdir(parents=True, exist_ok=True)
    cached.write_bytes(b"\x89PNG\r\n\x1a\nfake")
    r = client.get("/api/tiles/osm/2/1/1")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content.startswith(b"\x89PNG")
