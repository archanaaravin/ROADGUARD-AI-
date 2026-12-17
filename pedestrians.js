// Screen 5 — Pedestrian Intelligence: estimated movement states over time, trails, direction, confidence and uncertainty.
import { api } from "../api.js";
import { state, on } from "../state.js";
import { icon, hud, esc, fmt, emptyState, STATE_LABEL, STATE_COLOR, dirWord } from "../ui.js";

export async function render(view, { params }) {
  if (!state.sessionId) {
    view.innerHTML = `<div class="card">${emptyState("No analysis selected", "Run or select an analysis to see pedestrian movement estimates.", "walk")}</div>`;
    return;
  }
  const sess = await api.get(`/api/sessions/${state.sessionId}`);
  let peds = await api.get(`/api/sessions/${state.sessionId}/pedestrians?lang=${state.lang}`);
  let sel = Number(params.track) || peds[0]?.track_id;
  let raf = 0;
  const offLang = on("lang", async () => { peds = await api.get(`/api/sessions/${state.sessionId}/pedestrians?lang=${state.lang}`); list(); show(); });

  view.innerHTML = `
  <div class="stack">
    <div class="notice reveal">${icon("info")}<div>These are <b>estimated movement states</b> from observable motion and scene zones, <b>not intentions</b>. When history is short, tracking is unstable or movement is irregular, the state is reported as <b>uncertain</b>, and the most likely state is kept only as a hidden candidate.${(sess.zones?.road || []).length + (sess.zones?.crossing || []).length ? "" : " This analysis has no road or crossing zones, so zone-based states (approaching crossing, moving towards road) were not possible."}</div></div>
    <div class="split wide">
      <div class="card reveal"><div class="card-head"><div class="card-title">${icon("walk")} Pedestrian tracks</div><span class="tiny dim">${peds.length}</span></div><div class="ev-list" id="plist"></div></div>
      <div class="stack" id="pbody"></div>
    </div>
  </div>`;

  function list() {
    view.querySelector("#plist").innerHTML = peds.length ? peds.map((p) => `
      <div class="ev-item ${p.track_id === sel ? "sel" : ""}" data-p="${p.track_id}" style="grid-template-columns:auto 1fr auto">
        <span class="sev-bar" style="background:${STATE_COLOR[p.dominant_state] || "#334155"}"></span>
        <div><div class="row" style="gap:8px"><b class="num">#${p.track_id}</b><span class="small">${STATE_LABEL[p.dominant_state] || "—"}</span></div>
          <div class="meta">${esc(p.latest_text || "")}</div></div>
        <div style="width:60px"><div class="meter"><i style="width:${p.reliability * 100}%"></i></div><div class="tiny dim" style="text-align:right;margin-top:3px">rel ${fmt.pct(p.reliability)}</div></div>
      </div>`).join("") : emptyState("No pedestrians", "This analysis contains no pedestrian tracks.", "walk");
    view.querySelectorAll("[data-p]").forEach((n) => n.addEventListener("click", () => { sel = Number(n.dataset.p); list(); show(); }));
  }

  function show() {
    cancelAnimationFrame(raf);
    const body = view.querySelector("#pbody");
    const p = peds.find((x) => x.track_id === sel);
    if (!p) { body.innerHTML = `<div class="card">${emptyState("Select a pedestrian", "", "walk")}</div>`; return; }
    const tl = p.timeline;
    const t0 = p.points[0][1], t1 = p.points[p.points.length - 1][1];
    const span = Math.max(0.1, t1 - t0);
    const segs = tl.map((s, i) => ({ s, start: s.t, end: i + 1 < tl.length ? tl[i + 1].t : t1 }));
    const latest = p.latest || {};
    const counts = {};
    segs.forEach((g) => (counts[g.s.state] = (counts[g.s.state] || 0) + (g.end - g.start)));
    body.innerHTML = `
      <div class="card hud reveal">${hud()}
        <div class="card-head"><div class="card-title">${icon("track")} Movement trail · #${p.track_id}</div><span class="tiny dim mono">${fmt.n(t0, 1)}–${fmt.n(t1, 1)} s · ${p.hits} detections · ${p.misses} coasted</span></div>
        <div class="stage-wrap"><canvas id="pcv" style="width:100%;display:block;aspect-ratio:${sess.width}/${sess.height}"></canvas><span class="tag">TRAIL COLOURED BY ESTIMATED STATE</span></div>
      </div>
      <div class="g2">
        <div class="card spot reveal">
          <div class="card-head"><div class="card-title">${icon("gauge")} Latest confident estimate</div></div>
          <div class="row" style="gap:18px;flex-wrap:nowrap">
            <svg viewBox="0 0 120 120" style="width:120px;flex:none">${compass(latest)}</svg>
            <div style="display:grid;gap:6px">
              <div style="font-size:18px;font-weight:600;color:${STATE_COLOR[latest.state] === "#334155" ? "#94a3b8" : STATE_COLOR[latest.state]}">${STATE_LABEL[latest.state] || "—"}</div>
              <div class="small muted">${esc(p.latest_text || "")}</div>
              <div class="tiny dim mono">confidence ${fmt.pct(latest.confidence)} · speed ${fmt.n(latest.speed_bh, 2)} body-h/s</div>
              <div class="tiny dim mono">heading ${latest.heading_deg !== null && latest.heading_deg !== undefined ? dirWord(latest.heading_deg) : "—"}</div>
              <div class="tiny dim">Estimated next direction: ${latest.next_dir ? dirWord(Math.atan2(latest.next_dir[1], latest.next_dir[0]) * 180 / Math.PI) : "not estimated (insufficient confidence)"}</div>
            </div>
          </div>
        </div>
        <div class="card spot reveal">
          <div class="card-head"><div class="card-title">${icon("route")} Crossing-zone interactions</div></div>
          ${p.crossing_events.length ? `<div class="ev-list">${p.crossing_events.map((c) => `<div class="ev-item" style="grid-template-columns:auto 1fr"><span class="sev-bar" style="background:${c.type === "entered_crossing" ? "#f5a524" : "#22c55e"}"></span><div><div class="t">${c.type === "entered_crossing" ? "Entered crossing zone" : "Left crossing zone"}</div><div class="meta">t = ${fmt.n(c.t, 2)} s</div></div></div>`).join("")}</div>`
            : emptyState("No crossing-zone entries", (sess.zones?.crossing || []).length ? "This pedestrian never entered the drawn crossing zone." : "No crossing zone was drawn for this analysis.", "route")}
        </div>
      </div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${icon("layers")} State timeline</div><span class="tiny dim">uncertainty shown in grey</span></div>
        <div class="state-band">${segs.map((g) => `<i title="${STATE_LABEL[g.s.state]} · ${fmt.n(g.start, 1)}–${fmt.n(g.end, 1)} s · ${fmt.pct(g.s.confidence)}${g.s.reason ? " · " + g.s.reason.replace(/_/g, " ") : ""}" style="width:${(100 * Math.max(0.0001, g.end - g.start)) / span}%;background:${STATE_COLOR[g.s.state]}"></i>`).join("")}</div>
        <div class="row tiny dim mono" style="justify-content:space-between;margin-top:4px"><span>${fmt.n(t0, 1)} s</span><span>${fmt.n(t1, 1)} s</span></div>
        <div class="legend" style="margin-top:12px">${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([s, d]) => `<span><i style="background:${STATE_COLOR[s]}"></i>${STATE_LABEL[s]} · ${Math.round((100 * d) / span)}%</span>`).join("")}</div>
        <div class="label" style="margin-top:18px">Confidence over time (dashed line = 0.45 reporting threshold)</div>
        ${confChart(tl, t0, t1)}
      </div>`;
    drawTrail(body.querySelector("#pcv"), p, t0, t1);
  }

  function compass(s) {
    const a = s.heading_deg;
    const arrow = a === null || a === undefined || s.state === "stationary" ? `<circle cx="60" cy="60" r="6" fill="#64748b"/>` :
      `<g transform="rotate(${a} 60 60)"><line x1="60" y1="60" x2="104" y2="60" stroke="#22d3ee" stroke-width="3" stroke-linecap="round"/><path d="M104 60 l-10 -6 v12z" fill="#22d3ee"/></g>`;
    return `<circle cx="60" cy="60" r="52" fill="rgba(34,211,238,.04)" stroke="rgba(120,170,255,.25)"/><circle cx="60" cy="60" r="34" fill="none" stroke="rgba(120,170,255,.12)"/>
      ${[0, 90, 180, 270].map((d) => `<line x1="60" y1="8" x2="60" y2="16" stroke="#64748f" transform="rotate(${d} 60 60)"/>`).join("")}
      <text x="60" y="26" text-anchor="middle" fill="#64748f" font-size="8" font-family="JetBrains Mono">AWAY</text><text x="60" y="102" text-anchor="middle" fill="#64748f" font-size="8" font-family="JetBrains Mono">CAMERA</text>${arrow}`;
  }

  function confChart(tl, t0, t1) {
    if (tl.length < 2) return `<div class="small dim">Not enough samples.</div>`;
    const W = 800, H = 120, span = Math.max(0.1, t1 - t0);
    const pts = tl.map((s) => [((s.t - t0) / span) * W, H - 8 - s.confidence * (H - 16)]);
    const path = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
    const area = `${path} L${pts[pts.length - 1][0]} ${H} L${pts[0][0]} ${H} Z`;
    const thrY = H - 8 - 0.45 * (H - 16);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:120px;margin-top:6px">
      <defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22d3ee" stop-opacity=".35"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#cg)"/><path d="${path}" fill="none" stroke="#22d3ee" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <line x1="0" x2="${W}" y1="${thrY}" y2="${thrY}" stroke="#f5a524" stroke-dasharray="6 6" vector-effect="non-scaling-stroke"/></svg>`;
  }

  function drawTrail(cv, p, t0, t1) {
    const ctx = cv.getContext("2d");
    const vid = document.createElement("video");
    vid.src = sess.preview_url; vid.muted = true; vid.preload = "auto";
    let ready = false;
    vid.addEventListener("loadeddata", () => { vid.currentTime = (t0 + t1) / 2; });
    vid.addEventListener("seeked", () => (ready = true));
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const d = Math.min(2, devicePixelRatio || 1), r = cv.getBoundingClientRect();
      if (!r.width) return;
      if (cv.width !== Math.round(r.width * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
      const W = cv.width, H = cv.height, k = W / sess.width;
      ctx.fillStyle = "#050912"; ctx.fillRect(0, 0, W, H);
      if (ready) { ctx.globalAlpha = 0.5; ctx.drawImage(vid, 0, 0, W, H); ctx.globalAlpha = 1; }
      for (const [key, col] of [["road", "rgba(59,130,246,.12)"], ["crossing", "rgba(245,165,36,.16)"]]) {
        for (const poly of sess.zones?.[key] || []) { ctx.beginPath(); poly.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H))); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); }
      }
      const stateAt = (f) => { let c = null; for (const s of p.timeline) { if (s.frame <= f) c = s; else break; } return c; };
      ctx.lineWidth = 4 * d; ctx.lineCap = "round";
      for (let i = 1; i < p.points.length; i++) {
        const a = p.points[i - 1], b = p.points[i];
        const s = stateAt(b[0]);
        ctx.strokeStyle = s ? (STATE_COLOR[s.state] === "#334155" ? "#475569" : STATE_COLOR[s.state]) : "#475569";
        ctx.globalAlpha = b[7] ? 1 : 0.35;
        ctx.beginPath(); ctx.moveTo(((a[2] + a[4]) / 2) * k, a[5] * k); ctx.lineTo(((b[2] + b[4]) / 2) * k, b[5] * k); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // animated marker running along the trail
      const ph = ((performance.now() / 1000) % 4) / 4;
      const idx = Math.min(p.points.length - 1, Math.floor(ph * p.points.length));
      const q = p.points[idx];
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * d;
      ctx.strokeRect(q[2] * k, q[3] * k, (q[4] - q[2]) * k, (q[5] - q[3]) * k);
      const s = stateAt(q[0]);
      if (s?.next_dir) {
        const x = ((q[2] + q[4]) / 2) * k, y = q[5] * k;
        ctx.strokeStyle = "#22d3ee"; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s.next_dir[0] * 50 * d, y + s.next_dir[1] * 50 * d); ctx.stroke();
      }
      ctx.font = `500 ${11 * d}px "JetBrains Mono", monospace`; ctx.fillStyle = "#e2e8f0";
      ctx.fillText(`#${p.track_id} · t=${q[1].toFixed(1)}s · ${s ? STATE_LABEL[s.state] : "—"}`, q[2] * k, q[3] * k - 8 * d);
    };
    loop();
  }

  list();
  show();
  return () => { cancelAnimationFrame(raf); offLang(); };
}
