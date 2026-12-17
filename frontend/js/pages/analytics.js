// Screen 8 — Analytics & Reports: everything computed by the backend from stored rows.
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, fmt, barChart, donut, legendHTML, hbars, histogram, countUp, emptyState, LEVEL_COLOR, STATE_LABEL, STATE_COLOR, INTERACTION, CAT, CAT_COLOR } from "../ui.js";

export async function render(view) {
  let scope = state.sessionId ? "session" : "all";
  view.innerHTML = `<div class="stack">
    <div class="card reveal"><div class="row" style="justify-content:space-between">
      <div class="seg" id="sc"><button data-s="session">Active analysis</button><button data-s="all">All analyses</button></div>
      <div class="row"><a class="btn sm" id="csv">${icon("download")} Events CSV</a><a class="btn sm" id="json">${icon("download")} Session report (JSON)</a></div>
    </div><p class="tiny dim" style="margin-top:10px">All figures are computed from this installation's stored analyses. No sample data and no real-world accident statistics are shown.</p></div>
    <div id="abody"></div></div>`;
  const sc = view.querySelector("#sc");
  sc.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; scope = b.dataset.s; load(); });

  async function load() {
    sc.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.s === scope));
    const sid = scope === "session" ? state.sessionId : null;
    const a = await api.get(`/api/analytics${sid ? `?session_id=${sid}` : ""}`);
    view.querySelector("#csv").href = `/api/reports/events.csv${sid ? `?session_id=${sid}` : ""}`;
    const js = view.querySelector("#json");
    js.href = sid ? `/api/reports/session/${sid}.json` : "#"; js.toggleAttribute("disabled", !sid); js.style.opacity = sid ? 1 : 0.4;
    const T = a.totals, body = view.querySelector("#abody");
    if (!T.completed_sessions) { body.innerHTML = `<div class="card">${emptyState("No completed analyses", "Run an analysis to populate analytics.", "chart")}</div>`; return; }
    const lv = ["high", "medium", "low", "uncertain"].map((k) => ({ label: k, value: a.by_level[k] || 0, color: LEVEL_COLOR[k] }));
    const kinds = [{ label: "Potential near miss", value: a.by_kind.potential_near_miss || 0, color: "#f43f5e" }, { label: "Potential conflict", value: a.by_kind.potential_conflict || 0, color: "#3b82f6" }];
    const stTotal = Object.values(a.pedestrian_state_time).reduce((x, y) => x + y, 0) || 1;
    const states = Object.entries(a.pedestrian_state_time).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ label: STATE_LABEL[k] || k, value: v, display: `${Math.round((100 * v) / stTotal)}%`, color: STATE_COLOR[k] === "#334155" ? "#475569" : STATE_COLOR[k] }));
    const evals = a.per_session.filter((p) => p.evaluation);
    body.innerHTML = `
      <div class="g6 stagger">
        ${k("Analysed time", T.analysed_seconds, "s", 1)}${k("Events", T.events)}${k("Potential near misses", T.near_misses)}
        ${k("Reviewed by a person", T.reviewed)}${k("Tracks", T.tracks)}${k("Mean processing", T.mean_processing_fps, "fps", 1)}
      </div>
      <div class="g3" style="margin-top:16px">
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("gauge")} Risk levels</div></div>${barChart(lv.map((x) => ({ ...x, short: x.label })))}</div>
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("nearmiss")} Event types</div></div><div class="donut-wrap">${donut(kinds, { center: "EVENTS" })}${legendHTML(kinds)}</div></div>
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("route")} Interaction types</div></div>${hbars(Object.entries(a.by_interaction).map(([k2, v]) => ({ label: INTERACTION[k2] || k2, value: v })))}</div>
      </div>
      <div class="g2" style="margin-top:16px">
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("walk")} Pedestrian movement-state time share</div><span class="tiny dim">estimated, not intent</span></div>${states.length ? hbars(states) : emptyState("No pedestrian states", "")}</div>
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("track")} Tracked road users by class</div></div>${hbars(Object.entries(a.by_category).map(([k2, v]) => ({ label: CAT[k2] || k2, value: v, color: CAT_COLOR[k2] })))}</div>
      </div>
      <div class="g3" style="margin-top:16px">
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("scan")} Detection confidence</div><span class="tiny dim">per track, mean</span></div>${histogram(a.detection_conf_hist, { color: "#22d3ee", label: "tracks" })}</div>
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("track")} Tracking reliability</div><span class="tiny dim">per track</span></div>${histogram(a.tracking_reliability_hist, { color: "#a5b4fc", label: "tracks" })}</div>
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("gauge")} Event evidence confidence</div></div>${histogram(a.event_confidence_hist, { color: "#f5a524", label: "events" })}</div>
      </div>
      <div class="card reveal" style="margin-top:16px"><div class="card-head"><div class="card-title">${icon("cpu")} Processing performance (measured on this computer)</div></div>
        <div style="overflow:auto"><table class="table"><thead><tr><th>Video</th><th>Detector</th><th>Frames</th><th>Duration</th><th>Wall time</th><th>Processing FPS</th><th>Detector ms/frame</th><th>Tracks</th><th>Near misses</th><th>Conflicts</th></tr></thead><tbody>
        ${a.per_session.map((p) => `<tr><td class="small">${esc(p.video)}</td><td class="small muted">${esc(p.detector)}</td><td class="num">${p.frames}</td><td class="num">${fmt.n(p.duration_s, 1)} s</td><td class="num">${fmt.n(p.elapsed_s, 1)} s</td><td class="num">${fmt.n(p.processing_fps, 1)}</td><td class="num">${fmt.n(p.ms_per_frame, 1)}</td><td class="num">${p.tracks}</td><td class="num">${p.near_misses}</td><td class="num">${p.conflicts}</td></tr>`).join("")}
        </tbody></table></div></div>
      ${evals.length ? `<div class="card reveal" style="margin-top:16px"><div class="card-head"><div class="card-title">${icon("target")} Event-detector evaluation on synthetic ground truth</div></div>
        <div class="notice amber">${icon("info")}<div>${esc(evals[0].evaluation.scope)}. Near miss = ${esc(evals[0].evaluation.near_miss_definition)}.</div></div>
        <div style="overflow:auto;margin-top:12px"><table class="table"><thead><tr><th>Analysis</th><th>TP</th><th>FP</th><th>FN</th><th>Precision</th><th>Recall</th><th>F1</th><th>Mean |PET error|</th><th>Mean warning lead time</th></tr></thead><tbody>
        ${evals.map((p) => { const e = p.evaluation; return `<tr><td class="small">${esc(p.session_id)}</td><td class="num">${e.true_positives}</td><td class="num">${e.false_positives}</td><td class="num">${e.false_negatives}</td><td class="num">${fmt.n(e.precision, 2)}</td><td class="num">${fmt.n(e.recall, 2)}</td><td class="num">${fmt.n(e.f1, 2)}</td><td class="num">${fmt.s(e.mean_abs_pet_error_s)}</td><td class="num">${fmt.s(e.mean_warning_lead_time_s)}</td></tr>`; }).join("")}
        </tbody></table></div></div>` : ""}`;
    body.querySelectorAll("[data-c]").forEach((el) => countUp(el, el.dataset.c === "" ? null : Number(el.dataset.c), Number(el.dataset.d)));
    const { observeReveals } = await import("../motion.js");
    observeReveals(body);
  }
  const k = (label, v, unit = "", d = 0) => `<div class="card kpi spot"><div class="k">${label}</div><div class="v"><span data-c="${v ?? ""}" data-d="${d}">0</span>${unit ? `<small>${unit}</small>` : ""}</div></div>`;
  await load();
}
