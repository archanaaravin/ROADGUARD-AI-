// Screen 1 — Command Centre: live system status, KPIs from the backend, active analysis, recent events.
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, hud, esc, fmt, countUp, donut, legendHTML, levelBadge, kindBadge, INTERACTION, LEVEL_COLOR, emptyState, toast, CAT } from "../ui.js";

export async function render(view, { navigate, runDemo, refreshSessions }) {
  const [an, events, sessions] = await Promise.all([
    api.get("/api/analytics"), api.get("/api/events?limit=8"), api.get("/api/sessions?limit=20"),
  ]);
  const sys = state.system || {};
  const T = an.totals;
  const running = sessions.find((s) => s.status === "running" || s.status === "queued");
  const latest = sessions.find((s) => s.status === "completed");

  view.innerHTML = `
  <div class="stack">
    <div class="card hud banner reveal">${hud()}<canvas id="cc-wave"></canvas>
      <div>
        <div class="eyebrow">Command Centre · live</div>
        <h2>${T.completed_sessions ? `${T.completed_sessions} ${T.completed_sessions === 1 ? "analysis" : "analyses"} · <span class="grad-text">${T.events} ${T.events === 1 ? "event" : "events"}</span> under review` : `Ready when you are. <span class="grad-text">Analyse your first scene.</span>`}</h2>
        <div class="status-chips">
          <span class="chip"><span class="dot ok"></span>API online</span>
          <span class="chip"><span class="dot ${sys.yolo_installed ? "ok" : "warn"}"></span>${sys.yolo_installed ? "YOLO11n + ByteTrack" : "YOLO not installed"}</span>
          <span class="chip"><span class="dot ${sys.ffmpeg ? "ok" : "bad"}"></span>H.264 preview encoder</span>
          <span class="chip"><span class="dot ${sys.llm_rephrasing ? "ok" : ""}"></span>Assistant: ${sys.llm_rephrasing ? "LLM-rephrased (grounded)" : "grounded templates"}</span>
          <span class="chip"><span class="dot ${running ? "live" : ""}"></span>${running ? "Analysis running" : "Worker idle"}</span>
        </div>
      </div>
      <div class="row">
        <button class="btn lg primary magnetic" id="cc-demo">${icon("play")} Run synthetic demo</button>
        <a class="btn lg magnetic" href="#/vision">${icon("upload")} Upload footage</a>
      </div>
    </div>

    <div class="g6 stagger">
      ${kpi("Analyses", T.completed_sessions, "", "film")}
      ${kpi("Potential near misses", T.near_misses, "red", "nearmiss")}
      ${kpi("Potential conflicts", T.conflicts, "amber", "target")}
      ${kpi("High-risk events", T.high_risk, "red", "gauge")}
      ${kpi("Pedestrian tracks", T.pedestrian_tracks, "", "walk")}
      ${kpi("Mean processing", T.mean_processing_fps, "", "cpu", "fps", 1)}
    </div>

    <div class="g3">
      <div class="card spot hud reveal">${hud()}
        <div class="card-head"><div class="card-title">${icon("scan")} Active analysis</div><span class="dim tiny mono" id="cc-active-id"></span></div>
        <div id="cc-active"></div>
      </div>
      <div class="card spot reveal">
        <div class="card-head"><div class="card-title">${icon("gauge")} Risk distribution</div><span class="dim tiny">all stored events</span></div>
        <div class="donut-wrap">${donut(levels(an.by_level), { center: "EVENTS" })}${legendHTML(levels(an.by_level))}</div>
        <div style="display:grid;gap:8px;margin-top:14px">
          <div class="row" style="justify-content:space-between">${kindBadge("potential_near_miss")}<b class="num">${an.by_kind.potential_near_miss || 0}</b></div>
          <div class="row" style="justify-content:space-between">${kindBadge("potential_conflict")}<b class="num">${an.by_kind.potential_conflict || 0}</b></div></div>
      </div>
      <div class="card spot reveal">
        <div class="card-head"><div class="card-title">${icon("sparkle")} Quick navigation</div></div>
        <div style="display:grid;gap:8px">
          ${quick("near-miss", "nearmiss", "Review near-miss events", `${T.events} stored · ${T.reviewed} reviewed`)}
          ${quick("explain", "explain", "Why was it risky?", "Factor-level explanations")}
          ${quick("simulator", "sim", "What-if simulator", "Change speed, visibility, parking")}
          ${quick("assistant", "chat", "Ask in EN · தமிழ் · हिन्दी", "Grounded assistant")}
          ${quick("map", "map", "Road hazard map", `${T.hazard_reports ?? 0} user reports`)}
        </div>
      </div>
    </div>

    <div class="card reveal">
      <div class="card-head"><div class="card-title">${icon("nearmiss")} Recent alerts</div><a class="btn sm ghost" href="#/near-miss">Open Near-Miss Intelligence ${icon("arrow")}</a></div>
      <div class="ev-list" id="cc-events">${events.length ? events.map(evItem).join("") : emptyState("No events yet", "Run the synthetic demo or upload footage, then results appear here automatically.", "nearmiss")}</div>
      <div class="disclaimer" style="margin-top:12px">${icon("info")}Events are algorithmic estimates from video, not confirmed incidents. A person can confirm or dismiss each one.</div>
    </div>
  </div>`;

  view.querySelectorAll("[data-count-to]").forEach((el) => countUp(el, el.dataset.countTo === "" ? null : Number(el.dataset.countTo), Number(el.dataset.dec || 0)));
  view.querySelector("#cc-demo").addEventListener("click", runDemo);
  view.querySelectorAll("[data-ev]").forEach((n) => n.addEventListener("click", () => navigate(`/near-miss?event=${n.dataset.ev}`)));
  const stopWave = wave(view.querySelector("#cc-wave"));

  const active = view.querySelector("#cc-active");
  let close = null;
  const showSession = (s, live) => {
    view.querySelector("#cc-active-id").textContent = s ? s.id : "";
    if (!s) { active.innerHTML = emptyState("No analysis yet", "Start one from AI Road Vision.", "scan"); return; }
    const p = live ? live.progress ?? s.progress : s.progress;
    const status = live ? live.status : s.status;
    const circ = 2 * Math.PI * 52;
    active.innerHTML = `
      <div class="row" style="gap:18px;align-items:center;flex-wrap:nowrap">
        <div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="8"/>
          <circle cx="60" cy="60" r="52" fill="none" stroke="#22d3ee" stroke-width="8" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - (p || 0))}" style="transition:stroke-dashoffset .6s;filter:drop-shadow(0 0 6px #22d3ee)"/></svg>
          <div class="lbl"><div>${Math.round((p || 0) * 100)}%<small>${esc(status === "completed" ? "done" : status).toUpperCase()}</small></div></div></div>
        <div style="min-width:0;display:grid;gap:6px">
          <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.video_name)}</div>
          <div class="small muted">${esc((live && live.message) || s.message || "")}</div>
          <div class="tiny dim mono">${esc(s.detector || (s.mode === "simulated" ? "Simulated detector + IoU tracker" : "YOLO11n + ByteTrack"))}</div>
          ${status === "completed" ? `<div class="tiny mono dim">${s.frames} frames · ${fmt.n(s.stats?.processing_fps, 1)} fps · ${s.stats?.tracks} tracks</div>
            <div class="row"><a class="btn sm primary" href="#/vision?session=${s.id}">Open in Road Vision</a></div>` : ""}
        </div>
      </div>`;
  };
  if (running) {
    showSession(running);
    close = api.stream(running.id, async (d) => {
      showSession(running, d);
      if (d.status === "completed") { toast("Analysis finished.", "ok"); await refreshSessions(); render(view, { navigate, runDemo, refreshSessions }); }
      if (d.status === "failed") toast(`Analysis failed: ${d.message}`, "err", 8000);
    });
  } else showSession(latest);

  return () => { close && close(); stopWave(); };
}

const levels = (by) => ["high", "medium", "low", "uncertain"].map((k) => ({ label: { high: "High", medium: "Medium", low: "Low", uncertain: "Uncertain" }[k], value: by[k] || 0, color: LEVEL_COLOR[k] }));

function kpi(k, v, cls, ic, unit = "", dec = 0) {
  return `<div class="card kpi spot ${cls}"><div class="k">${k}</div><div class="v"><span data-count-to="${v ?? ""}" data-dec="${dec}">0</span>${unit ? `<small>${unit}</small>` : ""}</div><span class="spark">${icon(ic)}</span></div>`;
}
function quick(key, ic, t, s) {
  return `<a class="ev-item" href="#/${key}" style="grid-template-columns:auto 1fr auto"><span style="color:var(--cyan)">${icon(ic)}</span><span><div class="t">${t}</div><div class="meta">${s}</div></span>${icon("arrow")}</a>`;
}
export function evItem(e) {
  return `<div class="ev-item" data-ev="${e.id}" data-hover>
    <span class="sev-bar ${e.risk_level}"></span>
    <div style="min-width:0"><div class="row" style="gap:8px"><span class="code">${esc(e.code)}</span>${kindBadge(e.kind)}</div>
      <div class="t">${INTERACTION[e.interaction] || e.interaction} · #${e.track_a} ${CAT[e.cat_a] || ""} &amp; #${e.track_b} ${CAT[e.cat_b] || ""}</div>
      <div class="meta">t=${fmt.n(e.t_start, 1)} s · ${e.observed_pet_s !== null && e.observed_pet_s !== undefined ? `observed PET ${fmt.s(e.observed_pet_s)}` : `predicted gap ${fmt.s(e.predicted_gap_s)}`} · conf ${fmt.pct(e.confidence)} · ${esc(e.video_name || "")}</div></div>
    ${levelBadge(e.risk_level, e.indicative_level)}</div>`;
}

function wave(cv) {
  if (!cv || state.reducedMotion) return () => {};
  const ctx = cv.getContext("2d");
  let raf = 0, t = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(r.width * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    t += 0.012;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8 * d) {
        const y = H * 0.62 + Math.sin(x / (140 * d) + t * (1 + k * 0.3) + k) * H * 0.09 * (1 - k * 0.18) + Math.sin(x / (53 * d) - t * 1.7) * H * 0.02;
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.strokeStyle = `rgba(${k % 2 ? "59,130,246" : "34,211,238"},${0.28 - k * 0.05})`;
      ctx.lineWidth = d * 1.2;
      ctx.stroke();
    }
  };
  loop();
  return () => cancelAnimationFrame(raf);
}
