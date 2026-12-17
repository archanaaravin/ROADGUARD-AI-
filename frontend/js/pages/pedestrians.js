// Screen 05 — Pedestrians: how each person on foot is moving, over time, with confidence and honest "uncertain".
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, fmt, emptyState, STATE_LABEL, STATE_COLOR, dirWord } from "../ui.js";
import { t, tmap } from "../i18n.js";

const REASON = tmap({ tracking_lost: "tracking lost", insufficient_history: "too little history", unstable_tracking: "unstable tracking", low_confidence: "low confidence", irregular_movement: "irregular movement" });
const UNC = "#cbc3b0";

export async function render(view, { params }) {
  if (!state.sessionId) {
    view.innerHTML = `<div class="card">${emptyState(t("No analysis selected"), t("Run the demo or pick an analysis at the top to see pedestrian movement."), "walk")}</div>`;
    return;
  }
  const sess = await api.get(`/api/sessions/${state.sessionId}`);
  const peds = await api.get(`/api/sessions/${state.sessionId}/pedestrians?lang=${state.lang}`);
  let sel = Number(params.track) || peds[0]?.track_id;
  let raf = 0;
  const hasZones = (sess.zones?.road || []).length + (sess.zones?.crossing || []).length > 0;

  view.innerHTML = `
  <div class="stack">
    <div class="notice reveal">${icon("info")}<div>${t("These are <b>movement estimates</b> from what the camera can see, <b>not intentions</b>. When the evidence is weak, the state is shown as <b>uncertain</b> (grey) instead of a guess.")}${hasZones ? "" : " " + t("This analysis has no road or crossing marked, so \"approaching the crossing\" could not be detected.")}</div></div>
    <div class="split wide">
      <div class="card reveal"><div class="card-head"><div class="card-title">${t("People on foot")}</div><span class="card-sub">${peds.length}</span></div><div class="ev-list" id="plist"></div></div>
      <div class="stack" id="pbody"></div>
    </div>
  </div>`;

  function list() {
    view.querySelector("#plist").innerHTML = peds.length ? peds.map((p) => `
      <div class="ev-item ${p.track_id === sel ? "sel" : ""}" data-p="${p.track_id}" style="grid-template-columns:auto 1fr auto">
        <span class="sev-bar" style="background:${STATE_COLOR[p.dominant_state] || UNC}"></span>
        <div><div class="row" style="gap:8px"><b class="num">#${p.track_id}</b><span class="small" style="font-weight:600">${STATE_LABEL[p.dominant_state] || "—"}</span></div>
          <div class="meta">${esc(p.latest_text || "")}</div></div>
        <div style="width:64px"><div class="meter"><i style="width:${p.reliability * 100}%"></i></div><div class="tiny dim" style="text-align:right;margin-top:4px">${t("seen {p}", { p: fmt.pct(p.reliability) })}</div></div>
      </div>`).join("") : emptyState(t("No pedestrians"), t("This analysis has no people on foot."), "walk");
    view.querySelectorAll("[data-p]").forEach((n) => n.addEventListener("click", () => { sel = Number(n.dataset.p); list(); show(); }));
  }

  function show() {
    cancelAnimationFrame(raf);
    const body = view.querySelector("#pbody");
    const p = peds.find((x) => x.track_id === sel);
    if (!p) { body.innerHTML = `<div class="card">${emptyState(t("Select a pedestrian"), "", "walk")}</div>`; return; }
    const tl = p.timeline;
    const t0 = p.points[0][1], t1 = p.points[p.points.length - 1][1];
    const span = Math.max(0.1, t1 - t0);
    const segs = tl.map((s, i) => ({ s, start: s.t, end: i + 1 < tl.length ? tl[i + 1].t : t1 }));
    const latest = p.latest || {};
    const counts = {};
    segs.forEach((g) => (counts[g.s.state] = (counts[g.s.state] || 0) + (g.end - g.start)));
    const latestCol = latest.state === "uncertain" ? "var(--ink-3)" : STATE_COLOR[latest.state];
    body.innerHTML = `
      <div class="g2">
        <div class="card reveal">
          <div class="card-head"><div class="card-title">${t("Right now")}</div><span class="card-sub">#${p.track_id}</span></div>
          <div class="row" style="gap:18px;flex-wrap:nowrap;align-items:flex-start">
            <svg viewBox="0 0 120 120" style="width:112px;flex:none">${compass(latest)}</svg>
            <div style="display:grid;gap:6px">
              <div class="serif" style="font-size:24px;line-height:1.15;color:${latestCol}">${STATE_LABEL[latest.state] || "—"}</div>
              <div class="small muted">${esc(p.latest_text || "")}</div>
              <div class="tiny dim">${t("confidence {c} · heading {h}", { c: fmt.pct(latest.confidence), h: latest.heading_deg !== null && latest.heading_deg !== undefined ? dirWord(latest.heading_deg) : "—" })}</div>
              <div class="tiny dim">${t("Likely next direction:")} ${latest.next_dir ? dirWord(Math.atan2(latest.next_dir[1], latest.next_dir[0]) * 180 / Math.PI) : t("not estimated (not confident enough)")}</div>
            </div>
          </div>
        </div>
        <div class="card reveal">
          <div class="card-head"><div class="card-title">${t("Zebra crossing")}</div></div>
          ${p.crossing_events.length ? `<div class="ev-list">${p.crossing_events.map((c) => `<div class="ev-item" style="grid-template-columns:auto 1fr;cursor:default"><span class="sev-bar" style="background:${c.type === "entered_crossing" ? "#d98e04" : "#2f7d4f"}"></span><div><div class="t">${c.type === "entered_crossing" ? t("Stepped onto the crossing") : t("Left the crossing")}</div><div class="meta">${t("at {s} s", { s: fmt.n(c.t, 2) })}</div></div></div>`).join("")}</div>`
            : emptyState(t("Did not use the crossing"), (sess.zones?.crossing || []).length ? t("This person never entered the marked crossing.") : t("No crossing was marked for this analysis."), "route")}
        </div>
      </div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${t("Their path, coloured by movement")}</div><span class="card-sub">${fmt.n(t0, 1)}–${fmt.n(t1, 1)} s</span></div>
        <div class="stage-wrap"><canvas id="pcv" style="width:100%;display:block;aspect-ratio:${sess.width}/${sess.height}"></canvas></div>
        <div class="legend" style="margin-top:12px">${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([s, d]) => `<span><i style="background:${STATE_COLOR[s]}"></i>${STATE_LABEL[s]} · ${Math.round((100 * d) / span)}%</span>`).join("")}</div>
      </div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${t("Movement over time")}</div><span class="card-sub">${t("grey = uncertain")}</span></div>
        <div class="state-band">${segs.map((g) => `<i title="${STATE_LABEL[g.s.state]} · ${fmt.n(g.start, 1)}–${fmt.n(g.end, 1)} s · ${fmt.pct(g.s.confidence)}${g.s.reason ? " · " + (REASON[g.s.reason] || g.s.reason) : ""}" style="width:${(100 * Math.max(0.0001, g.end - g.start)) / span}%;background:${STATE_COLOR[g.s.state]}"></i>`).join("")}</div>
        <div class="row tiny dim mono" style="justify-content:space-between;margin-top:5px"><span>${fmt.n(t0, 1)} s</span><span>${fmt.n(t1, 1)} s</span></div>
        <div class="label" style="margin-top:20px">${t("How sure the AI was (dashed line = 0.45, the minimum to name a state)")}</div>
        ${confChart(tl, t0, t1)}
      </div>`;
    drawTrail(body.querySelector("#pcv"), p, t0, t1);
  }

  function compass(s) {
    const a = s.heading_deg;
    const arrow = a === null || a === undefined || s.state === "stationary" ? `<circle cx="60" cy="60" r="6" fill="#8d887a"/>` :
      `<g transform="rotate(${a} 60 60)"><line x1="60" y1="60" x2="102" y2="60" stroke="#e0560f" stroke-width="3.5" stroke-linecap="round"/><path d="M104 60 l-11 -7 v14z" fill="#e0560f"/></g>`;
    return `<circle cx="60" cy="60" r="54" fill="#f6f2e9" stroke="#ddd6c6"/><circle cx="60" cy="60" r="34" fill="none" stroke="#e4ddcd"/>
      ${[0, 90, 180, 270].map((d) => `<line x1="60" y1="7" x2="60" y2="15" stroke="#8d887a" transform="rotate(${d} 60 60)"/>`).join("")}
      <text x="60" y="27" text-anchor="middle" fill="#8d887a" font-size="8" font-family="Inter Tight, Noto Sans Tamil, Noto Sans Devanagari">${t("AWAY")}</text><text x="60" y="100" text-anchor="middle" fill="#8d887a" font-size="8" font-family="Inter Tight, Noto Sans Tamil, Noto Sans Devanagari">${t("CAMERA")}</text>${arrow}`;
  }

  function confChart(tl, t0, t1) {
    if (tl.length < 2) return `<div class="small dim">${t("Not enough samples.")}</div>`;
    const W = 800, H = 120, span = Math.max(0.1, t1 - t0);
    const pts = tl.map((s) => [((s.t - t0) / span) * W, H - 8 - s.confidence * (H - 16)]);
    const path = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
    const area = `${path} L${pts[pts.length - 1][0]} ${H} L${pts[0][0]} ${H} Z`;
    const thrY = H - 8 - 0.45 * (H - 16);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:120px;margin-top:8px">
      <path d="${area}" fill="rgba(23,22,15,.06)"/><path d="${path}" fill="none" stroke="#17160f" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <line x1="0" x2="${W}" y1="${thrY}" y2="${thrY}" stroke="#e0560f" stroke-dasharray="6 6" vector-effect="non-scaling-stroke"/></svg>`;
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
      ctx.fillStyle = "#1d1c19"; ctx.fillRect(0, 0, W, H);
      if (ready) { ctx.globalAlpha = 0.55; ctx.drawImage(vid, 0, 0, W, H); ctx.globalAlpha = 1; }
      for (const [key, col] of [["road", "rgba(63,143,210,.14)"], ["crossing", "rgba(224,86,15,.2)"]]) {
        for (const poly of sess.zones?.[key] || []) { ctx.beginPath(); poly.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H))); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); }
      }
      const stateAt = (f) => { let c = null; for (const s of p.timeline) { if (s.frame <= f) c = s; else break; } return c; };
      ctx.lineWidth = 5 * d; ctx.lineCap = "round";
      for (let i = 1; i < p.points.length; i++) {
        const a = p.points[i - 1], b = p.points[i];
        const s = stateAt(b[0]);
        ctx.strokeStyle = s ? STATE_COLOR[s.state] : UNC;
        ctx.globalAlpha = b[7] ? 1 : 0.4;
        ctx.beginPath(); ctx.moveTo(((a[2] + a[4]) / 2) * k, a[5] * k); ctx.lineTo(((b[2] + b[4]) / 2) * k, b[5] * k); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const ph = ((performance.now() / 1000) % 4) / 4;
      const idx = Math.min(p.points.length - 1, Math.floor(ph * p.points.length));
      const q = p.points[idx];
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * d;
      ctx.strokeRect(q[2] * k, q[3] * k, (q[4] - q[2]) * k, (q[5] - q[3]) * k);
      const s = stateAt(q[0]);
      if (s?.next_dir) {
        const x = ((q[2] + q[4]) / 2) * k, y = q[5] * k;
        ctx.strokeStyle = "#f06a1f"; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s.next_dir[0] * 50 * d, y + s.next_dir[1] * 50 * d); ctx.stroke();
      }
      ctx.font = `500 ${12 * d}px "Inter Tight", "Noto Sans Tamil", "Noto Sans Devanagari", sans-serif`; ctx.fillStyle = "#f3efe6";
      ctx.fillText(`#${p.track_id} · ${q[1].toFixed(1)} s · ${s ? STATE_LABEL[s.state] : "—"}`, q[2] * k, q[3] * k - 8 * d);
    };
    loop();
  }

  list();
  show();
  return () => { cancelAnimationFrame(raf); };
}
