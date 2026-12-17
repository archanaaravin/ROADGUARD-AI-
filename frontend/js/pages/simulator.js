// Screen 6 — What-If Safety Simulator: documented kinematic model, before/after comparison, animated scene.
import { api } from "../api.js";
import { state, on } from "../state.js";
import { icon, hud, esc, fmt, toast, levelBadge, rangeFill, CAT_COLOR, LEVEL_COLOR } from "../ui.js";
import { hexA } from "../overlay.js";

const SPEC_M = [
  ["vehicle_speed_kmh", "Vehicle speed", 10, 80, 1, (v) => `${Math.round(v)} km/h`],
  ["ped_speed_mps", "Pedestrian speed", 0.5, 3, 0.1, (v) => `${Number(v).toFixed(1)} m/s`],
  ["ped_start_delay_s", "Pedestrian starts after", 0, 4, 0.1, (v) => `${Number(v).toFixed(1)} s`],
  ["ped_heading_change_deg", "Pedestrian changes direction by", -180, 180, 5, (v) => `${Math.round(v)}°`],
  ["ped_turn_at_s", "…at time", 0.5, 6, 0.1, (v) => `${Number(v).toFixed(1)} s`],
  ["visibility", "Visibility", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["tracking_confidence", "Tracking confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["detection_confidence", "Detection confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
];
const ADV_M = [["reaction_time_s", "Driver reaction time", 0.5, 2.5, 0.1, (v) => `${Number(v).toFixed(1)} s`], ["decel_mps2", "Braking deceleration", 2, 9, 0.5, (v) => `${v} m/s²`]];
const TOGGLES_M = [["parked_van", "Parked van at pickup point"], ["use_crossing", "Pedestrian uses the zebra crossing"], ["extra_road_user", "Another road user enters (far lane)"], ["driver_yields", "Driver yields when the pedestrian is visible"]];
const SPEC_PX = [
  ["vehicle_speed_factor", "Vehicle speed", 0.2, 2, 0.05, (v) => `${Math.round(v * 100)}% of observed`],
  ["ped_speed_factor", "Pedestrian speed", 0.2, 2, 0.05, (v) => `${Math.round(v * 100)}% of observed`],
  ["ped_heading_change_deg", "Pedestrian changes direction by", -180, 180, 5, (v) => `${Math.round(v)}°`],
  ["ped_turn_at_s", "…at time", 0.2, 5, 0.1, (v) => `${Number(v).toFixed(1)} s`],
  ["visibility", "Visibility", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["tracking_confidence", "Tracking confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ["detection_confidence", "Detection confidence", 0.1, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
];
const TOGGLES_PX = [["extra_road_user", "Another vehicle follows 1.2 s behind"]];

export async function render(view, { params }) {
  const presets = await api.get("/api/simulate/scenarios");
  let events = [];
  try { events = await api.get(`/api/events?limit=200${state.sessionId ? `&session_id=${state.sessionId}` : ""}`); } catch { /* optional */ }
  let source = params.event ? { event_id: Number(params.event) } : { scenario_key: presets[0].key };
  let scn = null, defaults = {}, values = {}, result = null, raf = 0, t = 0, playing = true, showOrig = true, timer = 0, lastTs = 0;

  view.innerHTML = `
  <div class="stack">
    <div class="card reveal"><div class="row" style="justify-content:space-between">
      <div class="row"><label class="label" style="margin:0" for="scn">Scenario</label>
        <select id="scn" style="width:min(460px,70vw)">
          <optgroup label="Preset scenarios (metres)">${presets.map((p) => `<option value="p:${p.key}">${esc(p.title)}</option>`).join("")}</optgroup>
          ${events.length ? `<optgroup label="From analysed events (image pixels)">${events.map((e) => `<option value="e:${e.id}">${e.code} · ${e.interaction.replace(/_/g, " ")} · ${e.risk_level}</option>`).join("")}</optgroup>` : ""}
        </select></div>
      <div class="row"><span class="badge plain" style="color:#fde68a;background:rgba(245,165,36,.1)">Simulated · hypothetical</span><button class="btn sm" id="reset">${icon("refresh")} Reset scenario</button></div>
    </div><p class="small muted" id="scn-desc" style="margin-top:10px"></p></div>
    <div class="split sim">
      <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("sim")} Parameters</div></div><div class="params" id="params"></div></div>
      <div class="card hud reveal">${hud()}
        <div class="sim-canvas-wrap"><canvas id="scv" width="1200" height="640"></canvas><span class="sim-banner">SIMULATED · NOT OBSERVED FOOTAGE</span></div>
        <div class="controls"><button class="btn icon" id="spp">${icon("pause")}</button>
          <div class="scrub"><input type="range" id="st" min="0" max="10" step="0.01" value="0"></div><span class="time" id="stm">0.00 s</span>
          <label class="switch"><input type="checkbox" id="sorig" checked> Show original</label></div>
        <div class="legend" style="margin-top:8px"><span><i style="background:#22d3ee"></i>pedestrian</span><span><i style="background:#f5a524"></i>vehicle</span><span>┅ original run (ghost)</span><span>━ modified run</span><span><i style="background:#22c55e"></i>/<i style="background:#f43f5e"></i> driver sight line clear / blocked</span></div>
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
  st.addEventListener("input", (e) => { if (e.isTrusted) { t = Number(st.value); playing = false; view.querySelector("#spp").innerHTML = icon("play"); } });
  view.querySelector("#sorig").addEventListener("change", (e) => (showOrig = e.target.checked));
  const offLang = on("lang", () => run());

  async function load() {
    const q = source.event_id ? `event_id=${source.event_id}` : `scenario_key=${source.scenario_key}`;
    try {
      const d = await api.get(`/api/simulate/scenario?${q}`);
      scn = d.scenario; defaults = { ...scn.params }; values = { ...defaults };
      view.querySelector("#scn-desc").textContent = scn.description;
      st.max = scn.duration;
      buildParams(); run();
    } catch (e) { toast(e.message, "err"); }
  }

  function buildParams() {
    const metric = scn.units === "m";
    const spec = metric ? SPEC_M : SPEC_PX, tog = metric ? TOGGLES_M : TOGGLES_PX;
    const slider = ([k, l, min, max, step, f]) => `<div class="field"><label for="p-${k}">${l} <output id="o-${k}">${f(values[k])}</output></label><input type="range" id="p-${k}" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${values[k]}"></div>`;
    view.querySelector("#params").innerHTML = spec.map(slider).join("") +
      `<div style="display:grid;gap:10px;margin-top:4px">${tog.map(([k, l]) => `<label class="switch"><input type="checkbox" data-t="${k}" ${values[k] ? "checked" : ""}> ${l}</label>`).join("")}</div>` +
      (metric ? `<details class="assume"><summary>Driver model (advanced)</summary><div class="params" style="margin-top:12px">${ADV_M.map(slider).join("")}</div></details>` : `<div class="notice">${icon("info")}<div>Image-pixel scenario rebuilt from the analysed event. No driver behaviour is modelled in image space; only timing and geometry change.</div></div>`);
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
      t = 0; playing = true; view.querySelector("#spp").innerHTML = icon("pause");
      renderResults();
    } catch (e) { toast(e.message, "err"); }
  }

  function renderResults() {
    const a = result.original.worst, b = result.modified.worst;
    const box = view.querySelector("#results");
    const row = (label, va, vb, better) => `<tr><td class="small muted">${label}</td><td class="num">${va}</td><td class="num" style="color:${better === undefined ? "inherit" : better ? "var(--green)" : "var(--red)"}">${vb}</td></tr>`;
    const unit = a.separation_unit === "m" ? "m" : "body-h";
    const sep = (x) => (x.min_separation === null ? "—" : `${x.min_separation.toFixed(2)} ${unit}`);
    const pet = (x) => (x.pet_s === null ? "no crossing" : `${x.pet_s.toFixed(2)} s`);
    const yn = (v) => (v === null || v === undefined ? "n/a" : v ? "yes" : "no");
    const sight = (x) => (x.yield?.distance_m !== undefined && x.yield?.distance_m !== null ? `${x.yield.distance_m.toFixed(1)} m` : "not seen in time");
    box.innerHTML = `
      <div class="card reveal in">
        <div class="card-head"><div class="card-title">${icon("gauge")} Risk comparison</div><span class="tiny dim">worst pair</span></div>
        <div class="cmp-cards">
          <div class="cmp-card"><div class="tiny dim">ORIGINAL</div><div class="lv" style="color:${LEVEL_COLOR[a.risk.level]}">${a.risk.level.toUpperCase()}</div><div class="tiny mono dim">sev ${a.risk.severity.toFixed(2)} · conf ${a.risk.confidence.toFixed(2)}</div></div>
          <div class="cmp-arrow">${icon("arrow")}</div>
          <div class="cmp-card" style="border-color:${LEVEL_COLOR[b.risk.level]}66;box-shadow:0 0 30px -12px ${LEVEL_COLOR[b.risk.level]}"><div class="tiny dim">MODIFIED</div><div class="lv" style="color:${LEVEL_COLOR[b.risk.level]}">${b.risk.level.toUpperCase()}</div><div class="tiny mono dim">sev ${b.risk.severity.toFixed(2)} · conf ${b.risk.confidence.toFixed(2)}</div></div>
        </div>
        <table class="table" style="margin-top:12px"><thead><tr><th>Measure</th><th>Original</th><th>Modified</th></tr></thead><tbody>
          ${row("Simulated PET", pet(a), pet(b), b.pet_s === a.pet_s ? undefined : (b.pet_s ?? 99) > (a.pet_s ?? 99))}
          ${row("Time to conflict point", fmt.s(a.t_conflict_s), fmt.s(b.t_conflict_s))}
          ${row("Closest separation", sep(a), sep(b), b.min_separation === a.min_separation ? undefined : b.min_separation > a.min_separation)}
          ${row("Simulated contact", yn(a.contact), yn(b.contact), a.contact === b.contact ? undefined : !b.contact)}
          ${scn.units === "m" ? row("Driver first saw pedestrian at", sight(a), sight(b)) + row("Could stop if reacting at road entry", yn(a.could_stop), yn(b.could_stop), a.could_stop === b.could_stop ? undefined : !!b.could_stop) + row("Stopping distance", `${fmt.n(a.stopping_distance_m, 1)} m`, `${fmt.n(b.stopping_distance_m, 1)} m`) : ""}
        </tbody></table>
      </div>
      <div class="card hud reveal in">${hud()}
        <div class="card-head"><div class="card-title">${icon("explain")} Why the risk changed</div></div>
        <ul class="change-lines">${result.comparison.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
        ${Object.keys(result.comparison.changed_params).length ? `<div class="tiny dim" style="margin-top:10px">Changed: ${Object.entries(result.comparison.changed_params).map(([k, v]) => `${k.replace(/_/g, " ")} ${v.from} → ${v.to}`).join(" · ")}</div>` : `<div class="tiny dim" style="margin-top:10px">Move a parameter to create a modified scenario.</div>`}
        <details class="assume" style="margin-top:12px"><summary>Model assumptions (documented)</summary><pre>${esc(result.assumptions)}</pre></details>
      </div>`;
  }

  // -------------------------------------------------------------- animated scene
  const cv = view.querySelector("#scv"), ctx = cv.getContext("2d");
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (!result) return;
    const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 0; lastTs = now;
    const dur = result.modified.scenario.duration;
    if (playing) { t += dt; if (t > dur) t = 0; st.value = t; st.dispatchEvent(new Event("input")); }
    view.querySelector("#stm").textContent = `${t.toFixed(2)} s`;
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
    c.fillStyle = "#060b16"; c.fillRect(0, 0, W, H);
    c.strokeStyle = "rgba(56,189,248,.05)"; c.lineWidth = 1;
    const g = metric ? 2 : 50;
    for (let x = Math.ceil(x0 / g) * g; x < x1; x += g) { const a = P(x, y0), b = P(x, y1); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
    for (let y = Math.ceil(y0 / g) * g; y < y1; y += g) { const a = P(x0, y), b = P(x1, y); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
    const poly = (pts, fill, stroke) => { c.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5 * d; c.stroke(); } };
    if (metric) {
      poly([[x0, y0], [x1, y0], [x1, 0], [x0, 0]], "#141c2c"); poly([[x0, 9], [x1, 9], [x1, y1], [x0, y1]], "#141c2c");
      poly([[x0, 0], [x1, 0], [x1, 9], [x0, 9]], "#0d1424");
      c.setLineDash([12 * d, 12 * d]); c.strokeStyle = "rgba(226,232,240,.45)"; c.lineWidth = 2 * d;
      let a = P(x0, 5.5), b = P(x1, 5.5); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.setLineDash([]);
      c.strokeStyle = "rgba(226,232,240,.18)"; a = P(x0, 2); b = P(x1, 2); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      for (let y = 0.25; y < 9; y += 1) poly([[-2, y], [2, y], [2, y + 0.5], [-2, y + 0.5]], "rgba(226,232,240,.5)");
      c.fillStyle = "rgba(34,211,238,.6)"; c.font = `600 ${12 * d}px "JetBrains Mono", monospace`;
      const lab = P(-12, -2.6); c.fillText("SCHOOL GATE · FOOTPATH", lab[0], lab[1]);
    } else {
      for (const [k, col] of [["road", "rgba(59,130,246,.12)"], ["crossing", "rgba(245,165,36,.18)"]]) for (const pl of S.zones?.[k] || []) poly(pl, col, col.replace(/\.1[28]\)/, ".6)"));
    }
    for (const r of S.parked || []) {
      poly([[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]], "rgba(148,163,184,.55)", "#cbd5e1");
      const q = P((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2); c.fillStyle = "#0b1220"; c.font = `600 ${11 * d}px "JetBrains Mono"`; c.textAlign = "center"; c.fillText("PARKED VAN", q[0], q[1] + 4 * d); c.textAlign = "left";
    }
    const posAt = (traj, tt) => { const i = Math.min(traj.length - 1, Math.max(0, Math.round(tt / 0.05))); return traj[i]; };
    const runs = showOrig ? [[result.original, true], [result.modified, false]] : [[result.modified, false]];
    for (const [res, ghost] of runs) {
      for (const ag of res.scenario.agents) {
        const tr = res.trajectories[ag.id]; if (!tr) continue;
        const col = ag.role === "pedestrian" ? "#22d3ee" : ag.role === "extra" ? "#a78bfa" : "#f5a524";
        c.strokeStyle = hexA(col, ghost ? 0.35 : 0.9); c.lineWidth = (ghost ? 1.5 : 2.5) * d;
        if (ghost) c.setLineDash([6 * d, 6 * d]);
        c.beginPath(); tr.forEach((p, i) => { const q = P(p[1], p[2]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.stroke(); c.setLineDash([]);
        const p = posAt(tr, t), q = P(p[1], p[2]);
        const rad = Math.max(4 * d, ag.radius * s);
        c.globalAlpha = ghost ? 0.35 : 1;
        c.fillStyle = hexA(col, 0.25); c.beginPath(); c.arc(q[0], q[1], rad * 1.6, 0, 7); c.fill();
        c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], rad, 0, 7); c.fill();
        if (!ghost) { c.font = `500 ${11 * d}px "JetBrains Mono"`; c.fillStyle = "#e2e8f0"; c.fillText(`${ag.label}${metric && ag.role !== "pedestrian" ? ` ${(p[3] * 3.6).toFixed(0)} km/h` : ""}`, q[0] + rad + 6 * d, q[1] - rad); }
        c.globalAlpha = 1;
      }
      const w = res.worst;
      if (w.conflict_point) {
        const q = P(w.conflict_point[0], w.conflict_point[1]), col = LEVEL_COLOR[w.risk.level];
        const ph = (performance.now() / 1000) % 1;
        c.globalAlpha = ghost ? 0.35 : 1;
        c.strokeStyle = hexA(col, 1 - ph); c.lineWidth = 2 * d; c.beginPath(); c.arc(q[0], q[1], (8 + ph * 26) * d, 0, 7); c.stroke();
        c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], 4 * d, 0, 7); c.fill(); c.globalAlpha = 1;
      }
    }
    // driver sight line (modified run, metric scenarios): BlindGap-style visibility check
    if (metric) {
      const res = result.modified, ped = res.scenario.agents.find((a) => a.role === "pedestrian"), veh = res.scenario.agents.find((a) => a.role === "vehicle");
      const pp = posAt(res.trajectories[ped.id], t), vp = posAt(res.trajectories[veh.id], t);
      const blocked = (res.scenario.parked || []).some((r) => segRect([vp[1], vp[2]], [pp[1], pp[2]], r));
      const inRange = Math.hypot(pp[1] - vp[1], pp[2] - vp[2]) <= 80 * (res.params.visibility ?? 1);
      if ((pp[1] - vp[1]) * Math.cos(veh.heading_deg * Math.PI / 180) > 0) {
        const a = P(vp[1], vp[2]), b = P(pp[1], pp[2]);
        c.strokeStyle = blocked || !inRange ? "rgba(244,63,94,.85)" : "rgba(34,197,94,.85)"; c.lineWidth = 1.5 * d; c.setLineDash([4 * d, 4 * d]);
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.setLineDash([]);
        c.font = `600 ${11 * d}px "JetBrains Mono"`; c.fillStyle = blocked || !inRange ? "#fda4af" : "#86efac";
        c.fillText(blocked ? "VIEW BLOCKED" : !inRange ? "BEYOND SIGHT RANGE" : "CLEAR LINE OF SIGHT", (a[0] + b[0]) / 2 + 8 * d, (a[1] + b[1]) / 2 - 8 * d);
      }
    }
    c.font = `500 ${11 * d}px "JetBrains Mono"`; c.fillStyle = "rgba(159,176,204,.7)";
    c.fillText(`${metric ? "metres · top-down" : "image pixels · constant velocity"} · t = ${t.toFixed(2)} s`, 12 * d, H - 12 * d);
  }

  await load();
  return () => { cancelAnimationFrame(raf); offLang(); clearTimeout(timer); };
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
