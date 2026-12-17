// Screen 4 — Explainable AI: visual evidence, factor contributions, separate gauges, grounded multilingual explanation.
import { api } from "../api.js";
import { state, on, setLang } from "../state.js";
import { icon, hud, esc, fmt, emptyState, levelBadge, kindBadge, ringGauge, animateGauges, CAT, CAT_COLOR, LEVEL_COLOR, INTERACTION, toast } from "../ui.js";
import { hexA } from "../overlay.js";
import { speak } from "./assistant.js";

const FACTOR_LABEL = { time_gap: "Time gap (PET)", urgency: "Urgency", proximity: "Proximity", context: "Pedestrian context" };

export async function render(view, { params }) {
  const q = state.sessionId ? `?session_id=${state.sessionId}&limit=500` : "?limit=500";
  let events = await api.get(`/api/events${q}`);
  if (!events.length) events = await api.get("/api/events?limit=500");
  if (!events.length) {
    view.innerHTML = `<div class="card">${emptyState("Nothing to explain yet", "Run an analysis (the synthetic demo takes about a minute), then every alert can be explained here.", "explain")}</div>`;
    return;
  }
  let id = Number(params.event) || events.slice().sort((a, b) => b.severity - a.severity)[0].id;
  let raf = 0;

  view.innerHTML = `
  <div class="stack">
    <div class="card reveal"><div class="row" style="justify-content:space-between">
      <div class="row"><label class="label" for="ev-sel" style="margin:0">Event</label>
        <select id="ev-sel" style="width:min(520px,70vw)">${events.map((e) => `<option value="${e.id}" ${e.id === id ? "selected" : ""}>${e.code} · ${e.kind === "potential_near_miss" ? "near miss" : "conflict"} · ${e.risk_level} · ${INTERACTION[e.interaction]} · t=${fmt.n(e.t_start, 1)}s</option>`).join("")}</select></div>
      <div class="disclaimer">${icon("info")}Every sentence below is generated from the risk engine's stored numbers. No language model invents evidence.</div>
    </div></div>
    <div id="xbody"></div>
  </div>`;
  view.querySelector("#ev-sel").addEventListener("change", (e) => { id = Number(e.target.value); show(); });
  const offLang = on("lang", () => show());

  async function show() {
    cancelAnimationFrame(raf);
    const body = view.querySelector("#xbody");
    const [e, ex] = await Promise.all([api.get(`/api/events/${id}`), api.get(`/api/events/${id}/explanation?lang=${state.lang}`)]);
    const tracks = (await api.get(`/api/sessions/${e.session_id}/tracks`)).filter((t) => t.track_id === e.track_a || t.track_id === e.track_b);
    const r = e.risk;
    body.innerHTML = `
    <div class="split">
      <div class="stack">
        <div class="card hud reveal">${hud()}
          <div class="card-head"><div class="card-title">${icon("target")} Visual explanation · peak frame t=${fmt.n(e.t_peak, 2)} s</div><div class="row">${kindBadge(e.kind)}${levelBadge(e.risk_level, e.indicative_level)}</div></div>
          <div class="stage-wrap"><canvas id="xcv" style="width:100%;display:block;aspect-ratio:${e.session.width}/${e.session.height}"></canvas><span class="tag">OBSERVED PATHS · PROJECTED 3 s · INTERACTION AREA</span></div>
          <div class="legend" style="margin-top:10px">
            <span><i style="background:${CAT_COLOR[e.cat_a]}"></i>#${e.track_a} ${CAT[e.cat_a]}</span><span><i style="background:${CAT_COLOR[e.cat_b]}"></i>#${e.track_b} ${CAT[e.cat_b]}</span>
            <span>━ observed path</span><span>┅ constant-velocity projection</span><span><i style="background:#f43f5e;border-radius:50%"></i>observed crossing point</span><span><i style="background:#f5a524;border-radius:50%"></i>predicted conflict point</span></div>
        </div>
        <div class="card spot reveal">
          <div class="card-head"><div class="card-title">${icon("chart")} Contributing factors</div><span class="tiny dim">severity = Σ score × weight (re-normalised over measured factors)</span></div>
          ${r.factors.map((f) => factorRow(f)).join("")}
          <div style="margin-top:16px"><div class="label">Severity ${fmt.n(r.severity, 2)} on the 0–1 scale</div>
            <div style="position:relative;height:16px;border-radius:8px;background:rgba(255,255,255,.05);overflow:hidden;display:flex;margin-top:6px">
              ${r.factors.filter((f) => f.contribution).map((f, i) => `<div title="${FACTOR_LABEL[f.key]}: ${f.contribution.toFixed(2)}" class="hbar-anim" style="animation-delay:${i * .1}s;width:${f.contribution * 100}%;background:${["#22d3ee", "#3b82f6", "#8b5cf6", "#f5a524"][i % 4]}"></div>`).join("")}
              <i style="position:absolute;left:40%;top:0;bottom:0;width:2px;background:#f5a524"></i><i style="position:absolute;left:70%;top:0;bottom:0;width:2px;background:#f43f5e"></i>
            </div>
            <div class="row tiny dim" style="justify-content:space-between;margin-top:4px"><span>0 · low</span><span>0.40 medium</span><span>0.70 high</span><span>1</span></div>
          </div>
        </div>
      </div>
      <div class="stack">
        <div class="card reveal">
          <div class="card-head"><div class="card-title">${icon("gauge")} Three separate numbers</div></div>
          <div class="gauges3" id="g3">
            <div class="gauge">${ringGauge(r.severity, { color: LEVEL_COLOR[r.indicative_level] })}<div class="gl">Severity</div><div class="gs">if measured right</div></div>
            <div class="gauge">${ringGauge(r.confidence, { color: "#22d3ee" })}<div class="gl">Confidence</div><div class="gs">trust in evidence</div></div>
            <div class="gauge">${ringGauge(r.tracking_reliability, { color: "#a5b4fc" })}<div class="gl">Tracking</div><div class="gs">frames actually seen</div></div>
          </div>
          <p class="tiny dim" style="margin-top:10px">Classification: <b>${esc(ex.level_label)}</b>. ${r.level === "uncertain" ? `Confidence ${fmt.n(r.confidence, 2)} is below 0.45, so the ${r.indicative_level} severity is <b>indicative only</b>.` : `Confidence ${fmt.n(r.confidence, 2)} is above the 0.45 reporting threshold.`} Detector score ${fmt.pct(r.detection_confidence)} is a raw model score, not a calibrated probability.</p>
        </div>
        <div class="card hud reveal expl">${hud()}
          <div class="card-head"><div class="card-title">${icon("explain")} Explanation</div>
            <div class="row" style="gap:6px"><div class="seg" id="xl">${["en", "ta", "hi"].map((l) => `<button data-l="${l}" class="${l === state.lang ? "on" : ""}">${{ en: "EN", ta: "தமிழ்", hi: "हिन्दी" }[l]}</button>`).join("")}</div>
            <button class="btn sm icon" id="say" title="Read aloud">${icon("speaker")}</button></div></div>
          <div style="font-weight:600;font-size:15px">${esc(ex.headline)}</div>
          <p style="margin-top:8px">${esc(ex.summary)}</p>
          <div class="label" style="margin-top:14px">Main contributing factors</div>
          <ul>${ex.factors.map((f) => `<li>${esc(f.text)}</li>`).join("")}</ul>
          <div class="label" style="margin-top:14px">Supporting computer-vision evidence</div>
          <ul>${ex.evidence.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          <div class="label" style="margin-top:14px">Uncertainty &amp; limitations</div>
          <ul>${ex.uncertainty.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          <div class="warn">${icon("nearmiss")} ${esc(ex.warning)}</div>
          <p class="tiny dim" style="margin-top:10px">${esc(ex.review)} · ${esc(ex.advisory)}</p>
        </div>
      </div>
    </div>`;
    animateGauges(body.querySelector("#g3"));
    requestAnimationFrame(() => body.querySelectorAll(".factor .bar i").forEach((i) => (i.style.width = i.dataset.w)));
    body.querySelector("#xl").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) setLang(b.dataset.l); });
    body.querySelector("#say").addEventListener("click", () => {
      const ok = speak([ex.headline, ex.summary, ...ex.factors.map((f) => f.text), ex.warning].join(". "), ex.lang);
      if (!ok) toast("No text-to-speech voice for this language on this device.", "info");
    });
    drawVisual(body.querySelector("#xcv"), e, tracks);
  }

  function factorRow(f) {
    const measured = f.score !== null && f.score !== undefined;
    let val = "not measured";
    if (f.key === "context") val = f.value ? String(f.value).replace(/_/g, " ") : "n/a";
    else if (f.kind === "no_crossing") val = "paths never crossed";
    else if (f.value !== null && f.value !== undefined) val = `${Number(f.value).toFixed(2)} ${f.unit === "bh" ? "body-h" : f.unit || ""}`;
    const kindNote = f.key === "time_gap" ? ` · ${f.kind === "observed_pet" ? "observed PET" : f.kind === "predicted_gap" ? "predicted gap" : f.kind}` : "";
    return `<div class="factor">
      <div><div style="font-weight:500">${FACTOR_LABEL[f.key]}</div><div class="tiny dim">${val}${kindNote}</div></div>
      <div><div class="bar"><i class="${(f.score || 0) > 0.66 ? "hot" : ""}" data-w="${measured ? f.score * 100 : 0}%"></i></div><div class="tiny dim" style="margin-top:3px">score ${measured ? f.score.toFixed(2) : "—"} · weight ${f.weight.toFixed(2)}</div></div>
      <div class="num" style="text-align:right">${f.contribution ? "+" + f.contribution.toFixed(2) : "—"}</div></div>`;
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
      ctx.fillStyle = "#050912"; ctx.fillRect(0, 0, W, H);
      if (frameReady) { ctx.globalAlpha = 0.55; ctx.drawImage(vid, 0, 0, W, H); ctx.globalAlpha = 1; }
      ctx.fillStyle = "rgba(5,9,18,.35)"; ctx.fillRect(0, 0, W, H);
      for (const [key, tid, cat] of [["a", e.track_a, e.cat_a], ["b", e.track_b, e.cat_b]]) {
        const tr = tracks.find((t) => t.track_id === tid); if (!tr) continue;
        const col = CAT_COLOR[cat];
        const pts = tr.points.filter((p) => p[1] >= e.t_start - 2.5 && p[1] <= e.t_end + 1.5);
        ctx.lineWidth = 3 * d; ctx.strokeStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10 * d;
        ctx.beginPath(); pts.forEach((p, i) => { const x = ((p[2] + p[4]) / 2) * k, y = p[5] * k; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); ctx.shadowBlur = 0;
        const box = e.boxes[key];
        ctx.lineWidth = 2 * d; ctx.strokeRect(box[0] * k, box[1] * k, (box[2] - box[0]) * k, (box[3] - box[1]) * k);
        const p = m["p" + key], v = m["v" + key];
        ctx.setLineDash([7 * d, 6 * d]); ctx.strokeStyle = hexA(col, 0.85);
        ctx.beginPath(); ctx.moveTo(p[0] * k, p[1] * k); ctx.lineTo((p[0] + v[0] * 3) * k, (p[1] + v[1] * 3) * k); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = `600 ${12 * d}px "JetBrains Mono", monospace`;
        const lbl = `#${tid} ${CAT[cat].toUpperCase()}`;
        ctx.fillStyle = "rgba(5,10,20,.8)"; ctx.fillRect(box[0] * k, box[1] * k - 20 * d, ctx.measureText(lbl).width + 10 * d, 18 * d);
        ctx.fillStyle = col; ctx.fillText(lbl, box[0] * k + 5 * d, box[1] * k - 6 * d);
      }
      const ph = (performance.now() / 1100) % 1;
      for (const [pt, col, txt] of [[m.predicted_conflict_point, "#f5a524", `predicted gap ${fmt.s(m.predicted_gap_s)}`], [m.observed_crossing_point, "#f43f5e", `observed PET ${fmt.s(m.observed_pet_s)}`]]) {
        if (!pt) continue;
        const x = pt[0] * k, y = pt[1] * k;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 60 * d);
        g.addColorStop(0, hexA(col, 0.35)); g.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, 60 * d, 26 * d, 0, 0, 7); ctx.fill();
        for (const p of [ph, (ph + 0.5) % 1]) { ctx.strokeStyle = hexA(col, 1 - p); ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.ellipse(x, y, (8 + p * 44) * d, (8 + p * 44) * 0.42 * d, 0, 0, 7); ctx.stroke(); }
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 4 * d, 0, 7); ctx.fill();
        ctx.font = `500 ${11 * d}px "JetBrains Mono", monospace`;
        const tw = ctx.measureText(txt).width + 12 * d;
        ctx.fillStyle = "rgba(5,10,20,.85)"; ctx.fillRect(x + 14 * d, y - 30 * d, tw, 20 * d); ctx.strokeStyle = col; ctx.strokeRect(x + 14 * d, y - 30 * d, tw, 20 * d);
        ctx.fillStyle = "#fff"; ctx.fillText(txt, x + 20 * d, y - 16 * d);
      }
    };
    loop();
  }

  await show();
  return () => { cancelAnimationFrame(raf); offLang(); };
}
