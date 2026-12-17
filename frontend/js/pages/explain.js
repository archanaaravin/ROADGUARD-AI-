// Screen 04 — Why it's risky: the alert broken into its reasons, the three separate numbers,
// and the plain-language explanation (generated from the risk engine's numbers, in EN / TA / HI).
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, fmt, emptyState, levelBadge, kindBadge, ringGauge, animateGauges, CAT, CAT_COLOR, LEVEL_COLOR, LEVEL_LABEL, INTERACTION, STATE_LABEL, toast } from "../ui.js";
import { t, tmap } from "../i18n.js";
import { hexA } from "../overlay.js";
import { speak } from "./assistant.js";

const FACTOR_LABEL = tmap({ time_gap: "Time gap", urgency: "Urgency", proximity: "How close", context: "Where it happened" });
const FACTOR_HELP = tmap({ time_gap: "Seconds between one leaving the spot and the other arriving", urgency: "How fast they were closing in", proximity: "Smallest distance on screen", context: "On the road or at a crossing" });

export async function render(view, { params }) {
  const q = state.sessionId ? `?session_id=${state.sessionId}&limit=500` : "?limit=500";
  let events = await api.get(`/api/events${q}`);
  if (!events.length) events = await api.get("/api/events?limit=500");
  if (!events.length) {
    view.innerHTML = `<div class="card">${emptyState(t("Nothing to explain yet"), t("Run the demo from the Command Centre (about a minute). Then every alert can be explained here."), "explain")}</div>`;
    return;
  }
  let id = Number(params.event) || events.slice().sort((a, b) => b.severity - a.severity)[0].id;
  let raf = 0;

  view.innerHTML = `
  <div class="stack">
    <div class="card reveal"><div class="row" style="justify-content:space-between">
      <div class="row"><label class="label" for="ev-sel" style="margin:0">${t("Alert")}</label>
        <select id="ev-sel" style="width:min(520px,70vw)">${events.map((e) => `<option value="${e.id}" ${e.id === id ? "selected" : ""}>${e.code} · ${LEVEL_LABEL[e.risk_level]} · ${INTERACTION[e.interaction]} · ${fmt.n(e.t_start, 1)} s</option>`).join("")}</select></div>
      <div class="disclaimer" style="max-width:440px">${icon("info")}${t("Every sentence below is built from the numbers the risk engine stored. No AI chatbot invents evidence.")}</div>
    </div></div>
    <div id="xbody"></div>
  </div>`;
  view.querySelector("#ev-sel").addEventListener("change", (e) => { id = Number(e.target.value); show(); });

  async function show() {
    cancelAnimationFrame(raf);
    const body = view.querySelector("#xbody");
    const [e, ex] = await Promise.all([api.get(`/api/events/${id}`), api.get(`/api/events/${id}/explanation?lang=${state.lang}`)]);
    const tracks = (await api.get(`/api/sessions/${e.session_id}/tracks`)).filter((tr) => tr.track_id === e.track_a || tr.track_id === e.track_b);
    const r = e.risk;
    body.innerHTML = `
    <div class="split">
      <div class="stack">
        <div class="card reveal expl">
          <div class="card-head"><div class="row">${kindBadge(e.kind)}${levelBadge(e.risk_level, e.indicative_level)}</div>
            <div class="row" style="gap:6px"><div class="seg">${["en", "ta", "hi"].map((l) => `<button class="lang-btn ${l === state.lang ? "on" : ""}" data-lang="${l}">${{ en: "EN", ta: "தமிழ்", hi: "हिन्दी" }[l]}</button>`).join("")}</div>
            <button class="btn sm icon" id="say" title="${t("Read aloud")}">${icon("speaker")}</button></div></div>
          <div class="head">${esc(ex.headline)}</div>
          <p style="margin-top:10px">${esc(ex.summary)}</p>
          <div class="sec">${t("Main reasons")}</div>
          <ul>${ex.factors.map((f) => `<li>${esc(f.text)}</li>`).join("")}</ul>
          <div class="warn">${icon("nearmiss")}<span>${esc(ex.warning)}</span></div>
          <details style="margin-top:16px"><summary class="small" style="cursor:pointer;font-weight:600">${t("Evidence and limitations")}</summary>
            <div class="sec">${t("What the camera evidence shows")}</div>
            <ul>${ex.evidence.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
            <div class="sec">${t("What the AI could not be sure about")}</div>
            <ul>${ex.uncertainty.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
            <p class="tiny dim" style="margin-top:12px">${esc(ex.review)} · ${esc(ex.advisory)}</p>
          </details>
        </div>
        <div class="card reveal">
          <div class="card-head"><div class="card-title">${t("The moment itself")}</div><span class="card-sub">${t("peak at {s} s", { s: fmt.n(e.t_peak, 2) })}</span></div>
          <div class="stage-wrap"><canvas id="xcv" style="width:100%;display:block;aspect-ratio:${e.session.width}/${e.session.height}"></canvas></div>
          <div class="legend" style="margin-top:12px">
            <span><i style="background:${CAT_COLOR[e.cat_a]}"></i>${CAT[e.cat_a]} #${e.track_a}</span><span><i style="background:${CAT_COLOR[e.cat_b]}"></i>${CAT[e.cat_b]} #${e.track_b}</span>
            <span>━ ${t("path so far")}</span><span>┅ ${t("predicted next 3 s")}</span><span><i style="background:#c9302c;border-radius:50%"></i>${t("where paths actually crossed")}</span><span><i style="background:#d98e04;border-radius:50%"></i>${t("where they were heading to meet")}</span></div>
        </div>
      </div>
      <div class="stack">
        <div class="card reveal">
          <div class="card-head"><div class="card-title">${t("What made it risky")}</div></div>
          <p class="card-help">${t("Each reason gets a score from 0 to 1. Longer bars mean more danger. Together they add up to the overall danger score.")}</p>
          ${r.factors.map((f) => factorRow(f)).join("")}
          <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)"><div class="label">${t("Overall danger score")} <b class="num" style="color:var(--ink)">${fmt.n(r.severity, 2)}</b></div>
            <div style="position:relative;height:14px;border-radius:8px;background:var(--line);overflow:hidden;margin-top:8px">
              <div class="hbar-anim" style="height:100%;width:${r.severity * 100}%;background:${LEVEL_COLOR[r.indicative_level]}"></div>
              <i style="position:absolute;left:40%;top:0;bottom:0;width:2px;background:var(--paper)"></i><i style="position:absolute;left:70%;top:0;bottom:0;width:2px;background:var(--paper)"></i>
            </div>
            <div class="row tiny dim" style="justify-content:space-between;margin-top:5px"><span>0 · ${LEVEL_LABEL.low}</span><span>0.40 · ${LEVEL_LABEL.medium}</span><span>0.70 · ${LEVEL_LABEL.high}</span><span>1</span></div>
          </div>
        </div>
        <div class="card reveal">
          <div class="card-head"><div class="card-title">${t("Three separate numbers")}</div></div>
          <div class="gauges3" id="g3">
            <div class="gauge">${ringGauge(r.severity, { color: LEVEL_COLOR[r.indicative_level] })}<div class="gl">${t("Danger")}</div><div class="gs">${t("if measured right")}</div></div>
            <div class="gauge">${ringGauge(r.confidence, { color: "#e0560f" })}<div class="gl">${t("Confidence")}</div><div class="gs">${t("trust in the evidence")}</div></div>
            <div class="gauge">${ringGauge(r.tracking_reliability, { color: "#17160f" })}<div class="gl">${t("Tracking")}</div><div class="gs">${t("time actually seen")}</div></div>
          </div>
          <p class="small muted" style="margin-top:14px">${r.level === "uncertain" ? t("Confidence is {c}, below 0.45, so this is shown as Uncertain rather than as a confident warning.", { c: fmt.n(r.confidence, 2) }) : t("Confidence is {c}, above the 0.45 needed to report it with a risk level.", { c: fmt.n(r.confidence, 2) })}</p>
        </div>
      </div>
    </div>`;
    animateGauges(body.querySelector("#g3"));
    requestAnimationFrame(() => body.querySelectorAll(".factor .bar i").forEach((i) => (i.style.width = i.dataset.w)));
    body.querySelector("#say").addEventListener("click", () => {
      const ok = speak([ex.headline, ex.summary, ...ex.factors.map((f) => f.text), ex.warning].join(". "), ex.lang);
      if (!ok) toast(t("No text-to-speech voice for this language on this device."), "info");
    });
    drawVisual(body.querySelector("#xcv"), e, tracks);
  }

  function factorRow(f) {
    const measured = f.score !== null && f.score !== undefined;
    let val = t("not measured");
    if (f.key === "context") val = f.value ? (STATE_LABEL[f.value] || String(f.value).replace(/_/g, " ")) : "—";
    else if (f.kind === "no_crossing") val = t("paths never crossed");
    else if (f.value !== null && f.value !== undefined) val = `${Number(f.value).toFixed(2)} ${f.unit === "bh" ? t("body-heights") : f.unit || ""}`;
    return `<div class="factor">
      <div><div style="font-weight:600">${FACTOR_LABEL[f.key]}</div><div class="tiny dim">${FACTOR_HELP[f.key]}</div></div>
      <div><div class="bar"><i class="${(f.score || 0) > 0.66 ? "hot" : ""}" data-w="${measured ? f.score * 100 : 0}%"></i></div><div class="tiny dim" style="margin-top:4px">${val}</div></div>
      <div class="num" style="text-align:right">${measured ? f.score.toFixed(2) : "—"}</div></div>`;
  }

  function drawVisual(cv, e, tracks) {
    const ctx = cv.getContext("2d");
    const vid = document.createElement("video");
    vid.src = e.session.preview_url; vid.muted = true; vid.preload = "auto"; vid.crossOrigin = "anonymous";
    let frameReady = false;
    vid.addEventListener("loadeddata", () => { vid.currentTime = Math.max(0, e.t_peak); });
    vid.addEventListener("seeked", () => { frameReady = true; });
    const m = e.metrics;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const d = Math.min(2, devicePixelRatio || 1), rect = cv.getBoundingClientRect();
      if (!rect.width) return;
      if (cv.width !== Math.round(rect.width * d)) { cv.width = Math.round(rect.width * d); cv.height = Math.round(rect.height * d); }
      const W = cv.width, H = cv.height, k = W / e.session.width;
      ctx.fillStyle = "#1d1c19"; ctx.fillRect(0, 0, W, H);
      if (frameReady) { ctx.globalAlpha = 0.6; ctx.drawImage(vid, 0, 0, W, H); ctx.globalAlpha = 1; }
      ctx.fillStyle = "rgba(29,28,25,.3)"; ctx.fillRect(0, 0, W, H);
      for (const [key, tid, cat] of [["a", e.track_a, e.cat_a], ["b", e.track_b, e.cat_b]]) {
        const tr = tracks.find((x) => x.track_id === tid); if (!tr) continue;
        const col = CAT_COLOR[cat];
        const pts = tr.points.filter((p) => p[1] >= e.t_start - 2.5 && p[1] <= e.t_end + 1.5);
        ctx.lineWidth = 3 * d; ctx.strokeStyle = col;
        ctx.beginPath(); pts.forEach((p, i) => { const x = ((p[2] + p[4]) / 2) * k, y = p[5] * k; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
        const box = e.boxes[key];
        ctx.lineWidth = 2 * d; ctx.strokeRect(box[0] * k, box[1] * k, (box[2] - box[0]) * k, (box[3] - box[1]) * k);
        const p = m["p" + key], v = m["v" + key];
        ctx.setLineDash([7 * d, 6 * d]); ctx.strokeStyle = hexA(col, 0.9);
        ctx.beginPath(); ctx.moveTo(p[0] * k, p[1] * k); ctx.lineTo((p[0] + v[0] * 3) * k, (p[1] + v[1] * 3) * k); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = `600 ${12 * d}px "JetBrains Mono", "Noto Sans Tamil", "Noto Sans Devanagari", monospace`;
        const lbl = `#${tid} ${CAT[cat]}`;
        ctx.fillStyle = col; ctx.fillRect(box[0] * k, box[1] * k - 20 * d, ctx.measureText(lbl).width + 10 * d, 18 * d);
        ctx.fillStyle = "#fff"; ctx.fillText(lbl, box[0] * k + 5 * d, box[1] * k - 6 * d);
      }
      const ph = (performance.now() / 1100) % 1;
      for (const [pt, col, txt] of [[m.predicted_conflict_point, "#d98e04", `${t("predicted gap")} ${fmt.s(m.predicted_gap_s)}`], [m.observed_crossing_point, "#e0453a", `${t("actual gap")} ${fmt.s(m.observed_pet_s)}`]]) {
        if (!pt) continue;
        const x = pt[0] * k, y = pt[1] * k;
        for (const p of [ph, (ph + 0.5) % 1]) { ctx.strokeStyle = hexA(col, 1 - p); ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.ellipse(x, y, (8 + p * 44) * d, (8 + p * 44) * 0.42 * d, 0, 0, 7); ctx.stroke(); }
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 5 * d, 0, 7); ctx.fill();
        ctx.font = `500 ${11.5 * d}px "Inter Tight", "Noto Sans Tamil", "Noto Sans Devanagari", sans-serif`;
        const tw = ctx.measureText(txt).width + 14 * d;
        ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x + 14 * d, y - 32 * d, tw, 22 * d, 11 * d) : ctx.rect(x + 14 * d, y - 32 * d, tw, 22 * d); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillText(txt, x + 21 * d, y - 17 * d);
      }
    };
    loop();
  }

  await show();
  return () => { cancelAnimationFrame(raf); };
}
