// Screen 06 — What-if simulator: change one thing about a scene, re-run a documented motion model,
// and compare the risk before and after.
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, fmt, toast, rangeFill, LEVEL_COLOR, LEVEL_LABEL, INTERACTION, CAT } from "../ui.js";
import { t } from "../i18n.js";
import { hexA } from "../overlay.js";

const SPEC_M = [
  ["vehicle_speed_kmh", "Vehicle speed", 10, 80, 1, (v) => `${Math.round(v)} km/h`],
  ["ped_speed_mps", "Pedestrian walking speed", 0.5, 3, 0.1, (v) => `${Number(v).toFixed(1)} m/s`],
  ["ped_start_delay_s", "Pedestrian starts after", 0, 4, 0.1, (v) => `${Number(v).toFixed(1)} s`],
  ["ped_heading_change_deg", "Pedestrian turns by", -180, 180, 5, (v) => `${Math.round(v)}°`],
  ["ped_turn_at_s", "…at time", 0.5, 6, 0.1, (v) => `${Number(v).toFixed(1)} s`],
  ["visibility", "Visibility", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["tracking_confidence", "Tracking confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["detection_confidence", "Detection confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
];
const ADV_M = [["reaction_time_s", "Driver reaction time", 0.5, 2.5, 0.1, (v) => `${Number(v).toFixed(1)} s`], ["decel_mps2", "Braking strength", 2, 9, 0.5, (v) => `${v} m/s²`]];
const TOGGLES_M = [["parked_van", "A van is parked at the pickup point"], ["use_crossing", "Pedestrian uses the zebra crossing"], ["extra_road_user", "Another car comes in the far lane"], ["driver_yields", "Driver gives way when they see the pedestrian"]];
const SPEC_PX = [
  ["vehicle_speed_factor", "Vehicle speed", 0.2, 2, 0.05, (v) => t("{p}% of what was seen", { p: Math.round(v * 100) })],
  ["ped_speed_factor", "Pedestrian walking speed", 0.2, 2, 0.05, (v) => t("{p}% of what was seen", { p: Math.round(v * 100) })],
  ["ped_heading_change_deg", "Pedestrian turns by", -180, 180, 5, (v) => `${Math.round(v)}°`],
  ["ped_turn_at_s", "…at time", 0.2, 5, 0.1, (v) => `${Number(v).toFixed(1)} s`],
  ["visibility", "Visibility", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["tracking_confidence", "Tracking confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["detection_confidence", "Detection confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
];
const TOGGLES_PX = [["extra_road_user", "Another vehicle follows 1.2 s behind"]];

const agentLabel = (l) => (/^#\d+ /.test(l) ? l.replace(/^(#\d+) (.+)$/, (m, id, c) => `${id} ${CAT[c.replace("-", "_")] || c}`) : t(l));

export async function render(view, { params }) {
  const presets = await api.get("/api/simulate/scenarios");
  let events = [];
  try { events = await api.get(`/api/events?limit=200${state.sessionId ? `&session_id=${state.sessionId}` : ""}`); } catch { /* optional */ }
  let source = params.event ? { event_id: Number(params.event) } : { scenario_key: presets[0].key };
  let scn = null, defaults = {}, values = {}, result = null, raf = 0, t2 = 0, playing = true, showOrig = true, timer = 0, lastTs = 0;

  view.innerHTML = `
  <div class="stack">
    <div class="card reveal"><div class="row" style="justify-content:space-between">
      <div class="row"><label class="label" style="margin:0" for="scn">${t("Scenario")}</label>
        <select id="scn" style="width:min(480px,70vw)">
          <optgroup label="${t("Ready-made street scenes")}">${presets.map((p) => `<option value="p:${p.key}">${esc(t(p.title))}</option>`).join("")}</optgroup>
          ${events.length ? `<optgroup label="${t("From alerts in your video")}">${events.map((e) => `<option value="e:${e.id}">${e.code} · ${INTERACTION[e.interaction]} · ${LEVEL_LABEL[e.risk_level]}</option>`).join("")}</optgroup>` : ""}
        </select></div>
      <div class="row"><span class="badge plain" style="color:#fff;background:var(--signal)">${t("Simulation · not real footage")}</span><button class="btn sm" id="reset">${icon("refresh")} ${t("Reset")}</button></div>
    </div><p class="small muted" id="scn-desc" style="margin-top:12px;max-width:90ch"></p></div>
    <div class="split sim">
      <div class="card reveal"><div class="card-head"><div class="card-title">${t("Change something")}</div></div><p class="card-help">${t("Move one control at a time, then read the result below.")}</p><div class="params" id="params"></div></div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${t("Top-down view")}</div>
          <label class="switch"><input type="checkbox" id="sorig" checked> ${t("Show the original run")}</label></div>
        <div class="sim-canvas-wrap"><canvas id="scv" width="1200" height="640"></canvas><span class="sim-banner">${t("SIMULATED")}</span></div>
        <div class="controls"><button class="btn icon dark" id="spp">${icon("pause")}</button>
          <div class="scrub"><input type="range" id="st" min="0" max="10" step="0.01" value="0"></div><span class="time" id="stm">0.00 s</span></div>
        <div class="legend" style="margin-top:10px"><span><i style="background:#f06a1f"></i>${t("pedestrian")}</span><span><i style="background:#6fb0e6"></i>${t("vehicle")}</span><span>┅ ${t("original (faded)")}</span><span>━ ${t("after your change")}</span><span><i style="background:#2f7d4f"></i>/<i style="background:#c9302c"></i> ${t("driver can / cannot see the pedestrian")}</span></div>
      </div>
      <div class="stack" id="results"></div>
    </div>
  </div>`;

  const sel = view.querySelector("#scn");
  sel.value = source.event_id ? `e:${source.event_id}` : `p:${source.scenario_key}`;
  sel.addEventListener("change", () => { const [k, v] = sel.value.split(":"); source = k === "e" ? { event_id: Number(v) } : { scenario_key: v }; load(); });
  view.querySelector("#reset").addEventListener("click", () => { values = { ...defaults }; buildParams(); run(); });
  view.querySelector("#spp").addEventListener("click", (e) => { playing = !playing; e.currentTarget.innerHTML = icon(playing ? "pause" : "play"); });
  const st = view.querySelector("#st"); rangeFill(st);
  st.addEventListener("input", (e) => { if (e.isTrusted) { t2 = Number(st.value); playing = false; view.querySelector("#spp").innerHTML = icon("play"); } });
  view.querySelector("#sorig").addEventListener("change", (e) => (showOrig = e.target.checked));

  async function load() {
    const q = source.event_id ? `event_id=${source.event_id}` : `scenario_key=${source.scenario_key}`;
    try {
      const d = await api.get(`/api/simulate/scenario?${q}`);
      scn = d.scenario; defaults = { ...scn.params }; values = { ...defaults };
      view.querySelector("#scn-desc").textContent = t(scn.description);
      st.max = scn.duration;
      buildParams(); run();
    } catch (e) { toast(e.message, "err"); }
  }

  function buildParams() {
    const metric = scn.units === "m";
    const spec = metric ? SPEC_M : SPEC_PX, tog = metric ? TOGGLES_M : TOGGLES_PX;
    const slider = ([k, l, min, max, step, f]) => `<div class="field"><label for="p-${k}">${t(l)} <output id="o-${k}">${f(values[k])}</output></label><input type="range" id="p-${k}" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${values[k]}"></div>`;
    view.querySelector("#params").innerHTML =
      `<div style="display:grid;gap:12px;padding-bottom:16px;border-bottom:1px solid var(--line)">${tog.map(([k, l]) => `<label class="switch"><input type="checkbox" data-t="${k}" ${values[k] ? "checked" : ""}> ${t(l)}</label>`).join("")}</div>` +
      spec.map(slider).join("") +
      (metric ? `<details class="assume"><summary>${t("Driver settings (advanced)")}</summary><div class="params" style="margin-top:12px">${ADV_M.map(slider).join("")}</div></details>` : `<div class="notice">${icon("info")}<div>${t("This scene is rebuilt from your video in screen pixels. Only timing and direction change; driver behaviour is not modelled.")}</div></div>`);
    view.querySelectorAll("#params input[type=range]").forEach((inp) => {
      rangeFill(inp);
      const all = [...spec, ...ADV_M];
      inp.addEventListener("input", () => {
        const k = inp.dataset.k, f = all.find((s) => s[0] === k)[5];
        values[k] = Number(inp.value); view.querySelector(`#o-${k}`).textContent = f(values[k]);
        clearTimeout(timer); timer = setTimeout(run, 220);
      });
    });
    view.querySelectorAll("#params [data-t]").forEach((c) => c.addEventListener("change", () => { values[c.dataset.t] = c.checked; run(); }));
  }

  async function run() {
    const changed = {};
    for (const [k, v] of Object.entries(values)) if (v !== defaults[k]) changed[k] = v;
    try {
      result = await api.post("/api/simulate", { ...source, params: changed, lang: state.lang });
      t2 = 0; playing = true; view.querySelector("#spp").innerHTML = icon("pause");
      renderResults();
    } catch (e) { toast(e.message, "err"); }
  }

  function renderResults() {
    const a = result.original.worst, b = result.modified.worst;
    const box = view.querySelector("#results");
    const row = (label, va, vb, better) => `<tr><td class="small muted">${label}</td><td class="num">${va}</td><td class="num" style="font-weight:600;color:${better === undefined ? "inherit" : better ? "var(--low)" : "var(--high)"}">${vb}</td></tr>`;
    const unit = a.separation_unit === "m" ? "m" : t("body-heights");
    const sep = (x) => (x.min_separation === null ? "—" : `${x.min_separation.toFixed(2)} ${unit}`);
    const pet = (x) => (x.pet_s === null ? t("paths never cross") : `${x.pet_s.toFixed(2)} s`);
    const yn = (v) => (v === null || v === undefined ? "—" : v ? t("yes") : t("no"));
    const sight = (x) => (x.yield?.distance_m !== undefined && x.yield?.distance_m !== null ? `${x.yield.distance_m.toFixed(1)} m` : t("not in time"));
    const changed = Object.keys(result.comparison.changed_params).length;
    box.innerHTML = `
      <div class="card reveal in">
        <div class="card-head"><div class="card-title">${t("Before and after")}</div></div>
        <div class="cmp-cards">
          <div class="cmp-card"><div class="tiny dim">${t("ORIGINAL")}</div><div class="lv" style="color:${LEVEL_COLOR[a.risk.level]}">${LEVEL_LABEL[a.risk.level]}</div><div class="tiny mono dim">${t("danger")} ${a.risk.severity.toFixed(2)}</div></div>
          <div class="cmp-arrow">${icon("arrow")}</div>
          <div class="cmp-card" style="border-color:${LEVEL_COLOR[b.risk.level]};background:#fff"><div class="tiny dim">${t("AFTER YOUR CHANGE")}</div><div class="lv" style="color:${LEVEL_COLOR[b.risk.level]}">${LEVEL_LABEL[b.risk.level]}</div><div class="tiny mono dim">${t("danger")} ${b.risk.severity.toFixed(2)}</div></div>
        </div>
        <table class="table" style="margin-top:14px"><thead><tr><th></th><th>${t("Original")}</th><th>${t("After")}</th></tr></thead><tbody>
          ${row(t("Time gap at the crossing point"), pet(a), pet(b), b.pet_s === a.pet_s ? undefined : (b.pet_s ?? 99) > (a.pet_s ?? 99))}
          ${row(t("Closest they got"), sep(a), sep(b), b.min_separation === a.min_separation ? undefined : b.min_separation > a.min_separation)}
          ${row(t("Would they collide?"), yn(a.contact), yn(b.contact), a.contact === b.contact ? undefined : !b.contact)}
          ${scn.units === "m" ? row(t("Driver first saw the pedestrian at"), sight(a), sight(b)) + row(t("Could the driver stop in time?"), yn(a.could_stop), yn(b.could_stop), a.could_stop === b.could_stop ? undefined : !!b.could_stop) + row(t("Stopping distance"), `${fmt.n(a.stopping_distance_m, 1)} m`, `${fmt.n(b.stopping_distance_m, 1)} m`) : ""}
        </tbody></table>
      </div>
      <div class="card reveal in">
        <div class="card-head"><div class="card-title">${t("Why the risk changed")}</div></div>
        ${changed ? `<ul class="change-lines">${result.comparison.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : `<div class="empty" style="padding:20px">${icon("sim")}<div class="small">${t("Move a slider or flip a switch on the left to create a changed version of this scene.")}</div></div>`}
        <details class="assume" style="margin-top:14px"><summary>${t("How the simulation works (assumptions)")}</summary><pre>${esc(result.assumptions)}</pre></details>
      </div>`;
  }

  // -------------------------------------------------------------- animated scene
  const cv = view.querySelector("#scv"), ctx = cv.getContext("2d");
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (!result) return;
    const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 0; lastTs = now;
    const dur = result.modified.scenario.duration;
    if (playing) { t2 += dt; if (t2 > dur) t2 = 0; st.value = t2; st.dispatchEvent(new Event("input")); }
    view.querySelector("#stm").textContent = `${t2.toFixed(2)} s`;
    const d = Math.min(2, devicePixelRatio || 1), r = cv.getBoundingClientRect();
    if (cv.width !== Math.round(r.width * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.width * d * (scn.units === "m" ? 0.34 : 0.56)); }
    drawScene(ctx, cv.width, cv.height, d);
  };
  raf = requestAnimationFrame(loop);

  function drawScene(c, W, H, d) {
    const S = result.modified.scenario, metric = S.units === "m";
    const [x0, y0, x1, y1] = S.bounds;
    const sx = W / (x1 - x0), sy = H / (y1 - y0), s = Math.min(sx, sy);
    const ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
    const P = metric ? (x, y) => [ox + (x - x0) * s, H - oy - (y - y0) * s] : (x, y) => [ox + (x - x0) * s, oy + (y - y0) * s];
    const FONT = (w, px) => `${w} ${px * d}px "Inter Tight", "Noto Sans Tamil", "Noto Sans Devanagari", sans-serif`;
    c.fillStyle = "#26251f"; c.fillRect(0, 0, W, H);
    const poly = (pts, fill, stroke) => { c.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5 * d; c.stroke(); } };
    if (metric) {
      poly([[x0, y0], [x1, y0], [x1, 0], [x0, 0]], "#3a3833"); poly([[x0, 9], [x1, 9], [x1, y1], [x0, y1]], "#3a3833");
      poly([[x0, 0], [x1, 0], [x1, 9], [x0, 9]], "#1d1c19");
      c.setLineDash([12 * d, 12 * d]); c.strokeStyle = "rgba(242,183,5,.8)"; c.lineWidth = 2 * d;
      let a = P(x0, 5.5), b = P(x1, 5.5); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.setLineDash([]);
      c.strokeStyle = "rgba(243,239,230,.18)"; a = P(x0, 2); b = P(x1, 2); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      for (let y = 0.25; y < 9; y += 1) poly([[-2, y], [2, y], [2, y + 0.5], [-2, y + 0.5]], "rgba(243,239,230,.6)");
      c.fillStyle = "rgba(243,239,230,.6)"; c.font = FONT(600, 12);
      const lab = P(-12, -2.6); c.fillText(t("SCHOOL GATE · FOOTPATH"), lab[0], lab[1]);
    } else {
      for (const [k, col, stroke] of [["road", "rgba(63,143,210,.14)", "rgba(111,176,230,.6)"], ["crossing", "rgba(224,86,15,.2)", "rgba(240,106,31,.7)"]]) for (const pl of S.zones?.[k] || []) poly(pl, col, stroke);
    }
    for (const r of S.parked || []) {
      poly([[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]], "#d8d2c4", "#f3efe6");
      const q = P((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2); c.fillStyle = "#17160f"; c.font = FONT(600, 11); c.textAlign = "center"; c.fillText(t("PARKED VAN"), q[0], q[1] + 4 * d); c.textAlign = "left";
    }
    const posAt = (traj, tt) => { const i = Math.min(traj.length - 1, Math.max(0, Math.round(tt / 0.05))); return traj[i]; };
    const runs = showOrig ? [[result.original, true], [result.modified, false]] : [[result.modified, false]];
    for (const [res, ghost] of runs) {
      for (const ag of res.scenario.agents) {
        const tr = res.trajectories[ag.id]; if (!tr) continue;
        const col = ag.role === "pedestrian" ? "#f06a1f" : ag.role === "extra" ? "#b99ce0" : "#6fb0e6";
        c.strokeStyle = hexA(col, ghost ? 0.35 : 0.95); c.lineWidth = (ghost ? 1.5 : 2.5) * d;
        if (ghost) c.setLineDash([6 * d, 6 * d]);
        c.beginPath(); tr.forEach((p, i) => { const q = P(p[1], p[2]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.stroke(); c.setLineDash([]);
        const p = posAt(tr, t2), q = P(p[1], p[2]);
        const rad = Math.max(4 * d, ag.radius * s);
        c.globalAlpha = ghost ? 0.35 : 1;
        c.fillStyle = hexA(col, 0.25); c.beginPath(); c.arc(q[0], q[1], rad * 1.6, 0, 7); c.fill();
        c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], rad, 0, 7); c.fill();
        if (!ghost) { c.font = FONT(600, 12); c.fillStyle = "#f3efe6"; c.fillText(`${agentLabel(ag.label)}${metric && ag.role !== "pedestrian" ? ` ${(p[3] * 3.6).toFixed(0)} km/h` : ""}`, q[0] + rad + 6 * d, q[1] - rad); }
        c.globalAlpha = 1;
      }
      const w = res.worst;
      if (w.conflict_point) {
        const q = P(w.conflict_point[0], w.conflict_point[1]), col = LEVEL_COLOR[w.risk.level] === "#a39e90" ? "#d8d2c4" : LEVEL_COLOR[w.risk.level] === "#c9302c" ? "#ff5a4e" : LEVEL_COLOR[w.risk.level];
        const ph = (performance.now() / 1000) % 1;
        c.globalAlpha = ghost ? 0.35 : 1;
        c.strokeStyle = hexA(col, 1 - ph); c.lineWidth = 2 * d; c.beginPath(); c.arc(q[0], q[1], (8 + ph * 26) * d, 0, 7); c.stroke();
        c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], 4 * d, 0, 7); c.fill(); c.globalAlpha = 1;
      }
    }
    if (metric) {
      const res = result.modified, ped = res.scenario.agents.find((a) => a.role === "pedestrian"), veh = res.scenario.agents.find((a) => a.role === "vehicle");
      const pp = posAt(res.trajectories[ped.id], t2), vp = posAt(res.trajectories[veh.id], t2);
      const blocked = (res.scenario.parked || []).some((r) => segRect([vp[1], vp[2]], [pp[1], pp[2]], r));
      const inRange = Math.hypot(pp[1] - vp[1], pp[2] - vp[2]) <= 80 * (res.params.visibility ?? 1);
      if ((pp[1] - vp[1]) * Math.cos(veh.heading_deg * Math.PI / 180) > 0) {
        const a = P(vp[1], vp[2]), b = P(pp[1], pp[2]);
        const bad = blocked || !inRange;
        c.strokeStyle = bad ? "rgba(255,90,78,.9)" : "rgba(95,190,130,.9)"; c.lineWidth = 1.5 * d; c.setLineDash([4 * d, 4 * d]);
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.setLineDash([]);
        c.font = FONT(700, 11.5); c.fillStyle = bad ? "#ff8a7a" : "#8fd3a6";
        c.fillText(blocked ? t("VIEW BLOCKED") : !inRange ? t("TOO FAR TO SEE") : t("CAN SEE THE PEDESTRIAN"), (a[0] + b[0]) / 2 + 8 * d, (a[1] + b[1]) / 2 - 8 * d);
      }
    }
    c.font = FONT(500, 11); c.fillStyle = "rgba(243,239,230,.6)";
    c.fillText(`${metric ? t("metres · seen from above") : t("screen pixels · constant speed")} · t = ${t2.toFixed(2)} s`, 12 * d, H - 12 * d);
  }

  await load();
  return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
}

function segRect(a, b, r) {
  const inside = (p) => p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.y0 && p[1] <= r.y1;
  if (inside(a) || inside(b)) return true;
  const c = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
  for (let i = 0; i < 4; i++) if (segSeg(a, b, c[i], c[(i + 1) % 4])) return true;
  return false;
}
function segSeg(p1, p2, q1, q2) {
  const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return o(p1, p2, q1) !== o(p1, p2, q2) && o(q1, q2, p1) !== o(q1, q2, p2);
}
