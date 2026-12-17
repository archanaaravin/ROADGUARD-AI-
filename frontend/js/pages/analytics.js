// Screen 08 — Analytics: everything computed by the backend from stored analyses, plus measured accuracy.
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, fmt, barChart, donut, legendHTML, hbars, histogram, countUp, emptyState, LEVEL_COLOR, LEVEL_LABEL, KIND_LABEL, STATE_LABEL, STATE_COLOR, INTERACTION, CAT, CAT_COLOR } from "../ui.js";
import { t } from "../i18n.js";
import { observeReveals } from "../motion.js";

export async function render(view) {
  let scope = state.sessionId ? "session" : "all";
  view.innerHTML = `<div class="stack">
    <div class="card reveal"><div class="row" style="justify-content:space-between">
      <div class="seg" id="sc"><button data-s="session">${t("This analysis")}</button><button data-s="all">${t("All analyses")}</button></div>
      <div class="row"><a class="btn sm" id="csv">${icon("download")} ${t("Alerts (CSV)")}</a><a class="btn sm" id="json">${icon("download")} ${t("Full report (JSON)")}</a></div>
    </div><p class="tiny dim" style="margin-top:12px">${t("Every number here is computed from the analyses stored on this computer. No sample data and no real-world accident statistics are shown.")}</p></div>
    <div id="abody"></div></div>`;
  const sc = view.querySelector("#sc");
  sc.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; scope = b.dataset.s; load(); });

  async function load() {
    sc.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.s === scope));
    const sid = scope === "session" ? state.sessionId : null;
    const a = await api.get(`/api/analytics${sid ? `?session_id=${sid}` : ""}`);
    view.querySelector("#csv").href = `/api/reports/events.csv${sid ? `?session_id=${sid}` : ""}`;
    const js = view.querySelector("#json");
    js.href = sid ? `/api/reports/session/${sid}.json` : "#"; js.toggleAttribute("disabled", !sid);
    const T = a.totals, body = view.querySelector("#abody");
    if (!T.completed_sessions) { body.innerHTML = `<div class="card">${emptyState(t("No finished analyses yet"), t("Run the demo from the Command Centre to fill this page."), "chart")}</div>`; return; }
    const lv = ["high", "medium", "low", "uncertain"].map((k) => ({ label: LEVEL_LABEL[k], value: a.by_level[k] || 0, color: LEVEL_COLOR[k] }));
    const kinds = [{ label: KIND_LABEL.potential_near_miss, value: a.by_kind.potential_near_miss || 0, color: "#c9302c" }, { label: KIND_LABEL.potential_conflict, value: a.by_kind.potential_conflict || 0, color: "#2c5d8a" }];
    const stTotal = Object.values(a.pedestrian_state_time).reduce((x, y) => x + y, 0) || 1;
    const states = Object.entries(a.pedestrian_state_time).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ label: STATE_LABEL[k] || k, value: v, display: `${Math.round((100 * v) / stTotal)}%`, color: STATE_COLOR[k] }));
    const evals = a.per_session.filter((p) => p.evaluation);
    const ev0 = evals[0]?.evaluation;
    body.innerHTML = `
      <div class="kpis stagger" style="--n:4">
        ${k(t("Seconds of video analysed"), T.analysed_seconds, "s", 1)}${k(t("Alerts"), T.events)}${k(t("Near-misses"), T.near_misses)}${k(t("Checked by a person"), T.reviewed)}
      </div>
      ${ev0 ? `<div class="card reveal" style="margin-top:20px"><div class="card-head"><div class="card-title">${t("How accurate is it?")}</div><span class="card-sub">${t("measured on the demo scene, where the right answers are known")}</span></div>
        <div class="kpis" style="--n:4;box-shadow:none">
          ${k(t("Precision"), ev0.precision, "", 2, t("of the alerts raised, how many were real"))}${k(t("Recall"), ev0.recall, "", 2, t("of the real near-misses, how many were found"))}
          ${k(t("Time-gap error"), ev0.mean_abs_pet_error_s, "s", 2, t("average difference from the true gap"))}${k(t("Warning lead time"), ev0.mean_warning_lead_time_s, "s", 2, t("how early the warning came"))}
        </div></div>` : ""}
      <div class="g3" style="margin-top:20px">
        <div class="card reveal"><div class="card-head"><div class="card-title">${t("Risk levels")}</div></div>${barChart(lv.map((x) => ({ ...x, short: x.label })))}</div>
        <div class="card reveal"><div class="card-head"><div class="card-title">${t("Alert types")}</div></div><div class="donut-wrap">${donut(kinds, { center: t("ALERTS") })}${legendHTML(kinds)}</div></div>
        <div class="card reveal"><div class="card-head"><div class="card-title">${t("Who was involved")}</div></div>${hbars(Object.entries(a.by_interaction).map(([k2, v]) => ({ label: INTERACTION[k2] || k2, value: v, color: "#17160f" })))}</div>
      </div>
      <div class="g2" style="margin-top:20px">
        <div class="card reveal"><div class="card-head"><div class="card-title">${t("How pedestrians moved")}</div><span class="card-sub">${t("share of time")}</span></div>${states.length ? hbars(states) : emptyState(t("No pedestrian data"), "")}</div>
        <div class="card reveal"><div class="card-head"><div class="card-title">${t("Road users by type")}</div></div>${hbars(Object.entries(a.by_category).map(([k2, v]) => ({ label: CAT[k2] || k2, value: v, color: CAT_COLOR[k2] })))}</div>
      </div>
      <details class="card reveal" style="margin-top:20px"><summary class="card-title" style="cursor:pointer">${t("Technical detail: confidence charts and processing speed")}</summary>
        <div class="g3" style="margin-top:18px">
          <div><div class="label" style="margin-bottom:8px">${t("Detector confidence per road user")}</div>${histogram(a.detection_conf_hist, { color: "#e0560f", label: t("tracks") })}</div>
          <div><div class="label" style="margin-bottom:8px">${t("Tracking reliability per road user")}</div>${histogram(a.tracking_reliability_hist, { color: "#17160f", label: t("tracks") })}</div>
          <div><div class="label" style="margin-bottom:8px">${t("Confidence per alert")}</div>${histogram(a.event_confidence_hist, { color: "#d98e04", label: t("alerts") })}</div>
        </div>
        <div style="overflow:auto;margin-top:18px"><table class="table"><thead><tr><th>${t("Video")}</th><th>${t("Detector")}</th><th>${t("Frames")}</th><th>${t("Length")}</th><th>${t("Time taken")}</th><th>${t("Frames per second")}</th><th>${t("Road users")}</th><th>${t("Near-misses")}</th><th>${t("Conflicts")}</th></tr></thead><tbody>
        ${a.per_session.map((p) => `<tr><td class="small">${esc(p.video)}</td><td class="small muted">${esc(p.detector)}</td><td class="num">${p.frames}</td><td class="num">${fmt.n(p.duration_s, 1)} s</td><td class="num">${fmt.n(p.elapsed_s, 1)} s</td><td class="num">${fmt.n(p.processing_fps, 1)}</td><td class="num">${p.tracks}</td><td class="num">${p.near_misses}</td><td class="num">${p.conflicts}</td></tr>`).join("")}
        </tbody></table></div>
        ${evals.length ? `<div class="notice amber" style="margin-top:16px">${icon("info")}<div>${esc(evals[0].evaluation.scope)}. Near miss = ${esc(evals[0].evaluation.near_miss_definition)}.</div></div>
        <div style="overflow:auto;margin-top:12px"><table class="table"><thead><tr><th>${t("Analysis")}</th><th>TP</th><th>FP</th><th>FN</th><th>Precision</th><th>Recall</th><th>F1</th><th>${t("Time-gap error")}</th><th>${t("Warning lead time")}</th></tr></thead><tbody>
        ${evals.map((p) => { const e = p.evaluation; return `<tr><td class="small">${esc(p.session_id)}</td><td class="num">${e.true_positives}</td><td class="num">${e.false_positives}</td><td class="num">${e.false_negatives}</td><td class="num">${fmt.n(e.precision, 2)}</td><td class="num">${fmt.n(e.recall, 2)}</td><td class="num">${fmt.n(e.f1, 2)}</td><td class="num">${fmt.s(e.mean_abs_pet_error_s)}</td><td class="num">${fmt.s(e.mean_warning_lead_time_s)}</td></tr>`; }).join("")}
        </tbody></table></div>` : ""}
      </details>`;
    body.querySelectorAll("[data-c]").forEach((el) => countUp(el, el.dataset.c === "" ? null : Number(el.dataset.c), Number(el.dataset.d)));
    observeReveals(body);
  }
  const k = (label, v, unit = "", d = 0, sub = "") => `<div class="kpi"><div class="v"><span data-c="${v ?? ""}" data-d="${d}">0</span>${unit ? `<small>${unit}</small>` : ""}</div><div class="k">${label}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
  await load();
}
