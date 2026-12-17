// Screen 01 — Command Centre: the one-glance summary. Few numbers, a clear "start here", and the next demo steps.
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, fmt, countUp, levelBadge, kindBadge, INTERACTION, LEVEL_COLOR, LEVEL_LABEL, emptyState, toast, CAT } from "../ui.js";
import { t } from "../i18n.js";

export async function render(view, { navigate, runDemo, refreshSessions }) {
  const [an, events, sessions] = await Promise.all([
    api.get("/api/analytics"), api.get("/api/events?limit=6"), api.get("/api/sessions?limit=20"),
  ]);
  const T = an.totals;
  const running = sessions.find((s) => s.status === "running" || s.status === "queued");
  const latest = sessions.find((s) => s.status === "completed");
  const lv = ["high", "medium", "low", "uncertain"].map((k) => ({ k, label: LEVEL_LABEL[k], value: an.by_level[k] || 0, color: LEVEL_COLOR[k] }));
  const total = lv.reduce((a, x) => a + x.value, 0);

  view.innerHTML = `
  <div class="stack">
    <div class="kpis stagger" style="--n:4">
      ${kpi(t("Videos analysed"), T.completed_sessions, "", running ? t("1 analysis running now") : t("ready for a new video"))}
      ${kpi(t("Near-misses found"), T.near_misses, "red", t("paths crossed less than 1.5 s apart"))}
      ${kpi(t("Pedestrians tracked"), T.pedestrian_tracks, "", t("people on foot followed over time"))}
      ${kpi(t("Processing speed"), T.mean_processing_fps, "", t("frames per second on this computer"), "fps", 1)}
    </div>

    <div class="g3">
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${t("Latest analysis")}</div><span class="card-sub" id="cc-active-id"></span></div>
        <div id="cc-active"></div>
        <div class="row" style="margin-top:16px">
          <button class="btn primary" id="cc-demo">${icon("play")} ${t("Run the demo")}</button>
          <a class="btn" href="#/vision">${icon("upload")} ${t("Upload a video")}</a>
        </div>
      </div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${t("How serious?")}</div><span class="card-sub">${t("{n} events", { n: total })}</span></div>
        <div class="sevbar">${total ? lv.filter((x) => x.value).map((x) => `<i style="flex:${x.value};background:${x.color}" title="${esc(x.label)}: ${x.value}"></i>`).join("") : ""}</div>
        <div class="lrows">${lv.map((x) => `<div><span><i style="background:${x.color}"></i>${esc(x.label)}</span><b class="num">${x.value}</b></div>`).join("")}</div>
      </div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${t("Next in the demo")}</div><span class="card-sub">${t("3 steps")}</span></div>
        <div class="steps">
          ${step("02", "vision", t("Watch the AI track road users"), t("Boxes, IDs and paths on the video"))}
          ${step("03", "near-miss", t("Review the near-misses"), t("{n} stored · {r} reviewed by a person", { n: T.events, r: T.reviewed }))}
          ${step("04", "explain", t("See why each one was risky"), t("Plain-language reasons"))}
        </div>
      </div>
    </div>

    <div class="card reveal">
      <div class="card-head"><div class="card-title">${t("Most recent alerts")}</div><a class="btn sm ghost" href="#/near-miss">${t("See all near-misses")} ${icon("arrow")}</a></div>
      <div class="ev-list" id="cc-events">${events.length ? events.map(evItem).join("") : emptyState(t("No alerts yet"), t("Press Run the demo. Results appear here automatically in about a minute."), "nearmiss")}</div>
      <div class="disclaimer" style="margin-top:14px">${icon("info")}${t("Alerts are estimates from video, not confirmed incidents. A person can confirm or dismiss each one.")}</div>
    </div>
  </div>`;

  view.querySelectorAll("[data-count-to]").forEach((el) => countUp(el, el.dataset.countTo === "" ? null : Number(el.dataset.countTo), Number(el.dataset.dec || 0)));
  view.querySelector("#cc-demo").addEventListener("click", runDemo);
  view.querySelectorAll("[data-ev]").forEach((n) => n.addEventListener("click", () => navigate(`/near-miss?event=${n.dataset.ev}`)));

  const active = view.querySelector("#cc-active");
  let close = null;
  const showSession = (s, live) => {
    if (!s) { active.innerHTML = emptyState(t("Nothing analysed yet"), t("Run the demo to analyse a 40-second street scene."), "scan"); return; }
    const p = live ? live.progress ?? s.progress : s.progress;
    const status = live ? live.status : s.status;
    const circ = 2 * Math.PI * 48;
    const statusText = { completed: t("done"), running: t("running"), queued: t("queued"), failed: t("failed"), cancelled: t("cancelled") }[status] || status;
    active.innerHTML = `
      <div class="row" style="gap:18px;align-items:center;flex-wrap:nowrap">
        <div class="ring"><svg viewBox="0 0 108 108"><circle cx="54" cy="54" r="48" fill="none" stroke="#e4ddcd" stroke-width="7"/>
          <circle cx="54" cy="54" r="48" fill="none" stroke="#e0560f" stroke-width="7" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - (p || 0))}" style="transition:stroke-dashoffset .6s"/></svg>
          <div class="lbl"><div>${Math.round((p || 0) * 100)}%<small>${esc(statusText)}</small></div></div></div>
        <div style="min-width:0;display:grid;gap:5px">
          <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.video_name)}</div>
          ${status === "completed" ? `<div class="small muted">${t("{e} events from {k} tracked road users", { e: s.stats?.events ?? 0, k: s.stats?.tracks ?? 0 })}</div>
            <a class="btn sm" style="justify-self:start;margin-top:4px" href="#/vision?session=${s.id}">${t("Open in Road Vision")} ${icon("arrow")}</a>` : `<div class="small muted">${esc((live && live.message) || s.message || "")}</div>`}
        </div>
      </div>`;
  };
  if (running) {
    showSession(running);
    close = api.stream(running.id, async (d) => {
      showSession(running, d);
      if (d.status === "completed") { toast(t("Analysis finished."), "ok"); await refreshSessions(); render(view, { navigate, runDemo, refreshSessions }); }
      if (d.status === "failed") toast(`${t("Analysis failed:")} ${d.message}`, "err", 8000);
    });
  } else showSession(latest);

  return () => { close && close(); };
}

function kpi(k, v, cls, sub, unit = "", dec = 0) {
  return `<div class="kpi ${cls}"><div class="v"><span data-count-to="${v ?? ""}" data-dec="${dec}">0</span>${unit ? `<small>${unit}</small>` : ""}</div><div class="k">${k}</div><div class="s">${sub}</div></div>`;
}
function step(n, key, title, sub) {
  return `<a href="#/${key}"><span class="n">${n}</span><span><span class="t">${title}</span><small>${sub}</small></span>${icon("arrow")}</a>`;
}
export function evItem(e) {
  const gap = e.observed_pet_s !== null && e.observed_pet_s !== undefined ? t("{s} s apart", { s: fmt.n(e.observed_pet_s, 2) }) : t("predicted gap {s} s", { s: fmt.n(e.predicted_gap_s, 2) });
  return `<div class="ev-item" data-ev="${e.id}">
    <span class="sev-bar ${e.risk_level}"></span>
    <div style="min-width:0"><div class="row" style="gap:8px"><span class="code">${esc(e.code)}</span>${kindBadge(e.kind)}</div>
      <div class="t" style="margin-top:3px">${CAT[e.cat_a] || ""} #${e.track_a} &amp; ${CAT[e.cat_b] || ""} #${e.track_b}</div>
      <div class="meta">${t("at {s} s", { s: fmt.n(e.t_start, 1) })} · ${gap} · ${t("confidence {p}", { p: fmt.pct(e.confidence) })} · ${esc(e.video_name || "")}</div></div>
    ${levelBadge(e.risk_level, e.indicative_level)}</div>`;
}
