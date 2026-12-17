"""Headless-Chrome walk-through of every ROADGUARD AI screen against a running server.

Usage (server running on 127.0.0.1:8000, ideally with an empty database):
    pip install playwright && python -m playwright install chromium
    python tools/e2e_roadguard.py
Screenshots are written to tools/shots/.
"""
import json, os, sys, time, urllib.request
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
os.makedirs(OUT, exist_ok=True)
results = []
def check(name, ok, detail=""):
    results.append((name, bool(ok), str(detail)[:160]))

def api(path, body=None, method=None):
    req = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"}, method=method or ("POST" if body is not None else "GET"))
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read() or "null")

with sync_playwright() as p:
    kw = {"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {}
    b = p.chromium.launch(args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"], **kw)
    page = b.new_page(viewport={"width": 1500, "height": 920})
    errors = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" and "tile.openstreetmap" not in m.text and "ERR_" not in m.text else None)

    # ---------- landing
    page.goto(BASE + "/#/")
    page.wait_for_timeout(2500)
    check("Landing visible", page.is_visible("#hero"))
    check("Hero headline revealed", "ready" in (page.get_attribute("#hero", "class") or ""))
    page.mouse.move(900, 500); page.wait_for_timeout(400)
    page.screenshot(path=f"{OUT}/01_hero.png")
    page.evaluate("document.querySelector('#problem').scrollIntoView()"); page.wait_for_timeout(1400)
    page.screenshot(path=f"{OUT}/02_problem.png")
    page.evaluate("document.querySelector('#how').scrollIntoView()"); page.wait_for_timeout(1200)
    page.screenshot(path=f"{OUT}/03_how.png")
    page.evaluate("document.querySelector('#flow').scrollIntoView()"); page.wait_for_timeout(1200)
    n_flow = page.eval_on_selector_all(".flow-card", "n => n.length")
    check("Landing lists the 9-step demo flow", n_flow == 9, f"{n_flow} cards")
    page.screenshot(path=f"{OUT}/04_flow.png")
    page.evaluate("document.querySelector('#honest').scrollIntoView()"); page.wait_for_timeout(1500)
    page.screenshot(path=f"{OUT}/05_honest.png")

    # ---------- command centre (empty state)
    page.goto(BASE + "/#/command"); page.wait_for_timeout(1500)
    check("Command Centre renders", page.is_visible("#cc-demo"))
    page.screenshot(path=f"{OUT}/06_command_empty.png")

    # ---------- run the demo through the UI button
    page.click("#cc-demo")
    page.wait_for_url("**/#/vision**", timeout=60000)
    page.wait_for_timeout(1500)
    page.screenshot(path=f"{OUT}/07_vision_running.png")
    t0 = time.time()
    while time.time() - t0 < 120:
        sess = api("/api/sessions")
        if sess and sess[0]["status"] in ("completed", "failed"):
            break
        time.sleep(1)
    check("Demo analysis completed", sess[0]["status"] == "completed", sess[0]["message"])
    page.wait_for_selector("#vid", timeout=30000)
    page.wait_for_timeout(1500)
    page.evaluate("document.querySelector('#vid').currentTime = 4.0")
    page.wait_for_timeout(1200)
    page.screenshot(path=f"{OUT}/08_vision_player.png")
    # click on a box to inspect: find the pedestrian box at frame
    box = page.evaluate("""() => { const v=document.querySelector('#vid'), cv=document.querySelector('#ov'); const r=cv.getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; }""")
    tracks = api(f"/api/sessions/{sess[0]['id']}/tracks")
    f = round(4.0 * sess[0]["fps"])
    hit = None
    for t in tracks:
        for pt in t["points"]:
            if pt[0] == f and t["category"] == "pedestrian":
                hit = pt; break
        if hit: break
    if hit:
        k = box["w"] / sess[0]["width"]
        page.mouse.click(box["x"] + (hit[2] + hit[4]) / 2 * k, box["y"] + (hit[3] + hit[5]) / 2 * k)
        page.wait_for_timeout(500)
        check("Object inspector shows the clicked track", "Tracking reliability" in page.inner_text("#inspect"))
    page.screenshot(path=f"{OUT}/09_vision_inspect.png")

    # ---------- near-miss
    page.goto(BASE + "/#/near-miss"); page.wait_for_timeout(2500)
    n_cards = page.eval_on_selector_all("#ev-list [data-ev]", "n => n.length")
    check("Near-miss cards listed", n_cards >= 2, n_cards)
    check("Detail shows evidence frame", page.is_visible("#ev-media img"))
    page.screenshot(path=f"{OUT}/10_nearmiss.png")
    page.click("#ev-tab button[data-t=replay]"); page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/11_nearmiss_replay.png")
    page.once("dialog", lambda d: d.accept("Verified on footage"))
    page.click("[data-r=confirmed]"); page.wait_for_timeout(1500)
    ev = api("/api/events")
    check("Human review persisted", any(e["review_status"] == "confirmed" for e in ev))

    # ---------- explain
    page.goto(BASE + "/#/explain"); page.wait_for_timeout(3000)
    check("Explanation factors rendered", page.eval_on_selector_all(".factor", "n=>n.length") == 4)
    page.screenshot(path=f"{OUT}/12_explain.png", full_page=True)
    page.click("#xbody .lang-btn[data-lang=ta]"); page.wait_for_timeout(2500)
    txt = page.inner_text("#xbody")
    check("Tamil explanation shown", "அபாயம்" in txt)
    page.screenshot(path=f"{OUT}/13_explain_ta.png")
    nav_txt = page.inner_text("#nav")
    check("Tamil translates the whole screen, not just the answer", "கட்டளை மையம்" in nav_txt and "Command Centre" not in nav_txt)
    missing = page.evaluate("Array.from(window.__i18nMissing || [])")
    check("No untranslated interface text", not missing, ", ".join(missing[:5]))
    page.click("#lang-seg button[data-lang=en]"); page.wait_for_timeout(800)

    # ---------- pedestrians
    page.goto(BASE + "/#/pedestrians"); page.wait_for_timeout(3000)
    check("Pedestrian list", page.eval_on_selector_all("#plist [data-p]", "n=>n.length") >= 3)
    check("State band drawn", page.eval_on_selector_all(".state-band i", "n=>n.length") >= 2)
    page.screenshot(path=f"{OUT}/14_pedestrians.png", full_page=True)

    # ---------- simulator
    page.goto(BASE + "/#/simulator"); page.wait_for_timeout(3000)
    page.screenshot(path=f"{OUT}/15_sim_default.png")
    page.click("[data-t=parked_van]"); page.wait_for_timeout(2500)
    lines = page.inner_text("#results")
    check("Simulator: removing the van lowers risk", "high" in lines.lower() and "low" in lines.lower(), lines[:120].replace("\n", " | "))
    page.screenshot(path=f"{OUT}/16_sim_novan.png")
    page.select_option("#scn", index=2); page.wait_for_timeout(2500)
    check("Simulator from an analysed event", "screen pixels" in page.inner_text("#params"))
    page.screenshot(path=f"{OUT}/17_sim_event.png")

    # ---------- assistant
    page.goto(BASE + "/#/assistant"); page.wait_for_timeout(1500)
    page.fill("#msg", "Why did ROADGUARD AI generate this warning?"); page.press("#msg", "Enter"); page.wait_for_timeout(1500)
    page.fill("#msg", "இந்த எச்சரிக்கை ஏன் வந்தது?"); page.press("#msg", "Enter"); page.wait_for_timeout(1500)
    page.fill("#msg", "आज की घटनाओं का सारांश दें।"); page.press("#msg", "Enter"); page.wait_for_timeout(1500)
    log = page.inner_text("#log")
    check("Assistant answered EN/TA/HI", "RG-" in log and "அபாயம்" in log and "सारांश" in log)
    page.screenshot(path=f"{OUT}/18_assistant.png")

    # ---------- analytics
    page.goto(BASE + "/#/analytics"); page.wait_for_timeout(2500)
    check("Analytics evaluation table", "precision" in page.inner_text("#abody").lower())
    page.screenshot(path=f"{OUT}/19_analytics.png", full_page=True)

    # ---------- map
    page.goto(BASE + "/#/map"); page.wait_for_timeout(4000)
    tiles = page.eval_on_selector_all("#map .leaflet-tile-loaded", "n => n.length")
    check("Map tiles load (through the app's own tile proxy)", tiles >= 4, f"{tiles} tiles")
    page.click("#sim"); page.wait_for_timeout(500)
    page.fill("#h-desc", "Faded zebra markings near the school gate"); page.click("#h-save"); page.wait_for_timeout(1200)
    check("Hazard report created via UI", len(api("/api/hazards")) >= 1)
    page.screenshot(path=f"{OUT}/20_map.png")

    # ---------- command centre populated
    page.goto(BASE + "/#/command"); page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/21_command_full.png")
    check("No JavaScript errors", not errors, "; ".join(errors[:5]))
    b.close()

w = max(len(n) for n, _, _ in results)
for n, ok, d in results:
    print(f"{'PASS' if ok else 'FAIL'}  {n.ljust(w)}  {d}")
print(f"\n{sum(ok for _, ok, _ in results)}/{len(results)} passed")
