// Screen 03 — Near-misses: timeline, filters, event cards, evidence photo, replay, explanation and human review.
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, fmt, toast, emptyState, levelBadge, kindBadge, INTERACTION, LEVEL_COLOR, LEVEL_LABEL, CAT, REVIEW, dirWord } from "../ui.js";
import { t } from "../i18n.js";
import { Overlay } from "../overlay.js";
import { evItem } from "./command.js";

export async function render(view, { params }) {
  let scope = state.sessionId ? "session" : "all";
  let filters = { kind: "", level: "", review: "" };
  let selectedId = params.event ? Number(params.event) : null;
  let overlay = null;

  view.innerHTML = `
  <div class="stack">
    <div class="card reveal">
      <div class="row" style="justify-content:space-between">
        <div class="filters">
          <div class="seg" id="scope"><button data-s="session">${t("This analysis")}</button><button data-s="all">${t("All analyses")}</button></div>
          <select id="f-kind"><option value="">${t("All types")}</option><option value="potential_near_miss">${t("Near-misses")}</option><option value="potential_conflict">${t("Conflicts")}</option></select>
          <select id="f-level"><option value="">${t("All risk levels")}</option>${["high", "medium", "low", "uncertain"].map((l) => `<option value="${l}">${LEVEL_LABEL[l]}</option>`).join("")}</select>
          <select id="f-review"><option value="">${t("Any review status")}</option><option value="unreviewed">${t("Not reviewed")}</option><option value="confirmed">${t("Confirmed")}</option><option value="dismissed">${t("Dismissed")}</option></select>
        </div>
        <a class="btn sm" id="csv" href="/api/reports/events.csv">${icon("download")} ${t("Export CSV")}</a>
      </div>
      <div style="margin-top:16px"><div class="timeline" id="timeline"></div><div class="legend" style="margin-top:10px">
        ${["high", "medium", "low", "uncertain"].map((l) => `<span><i style="background:${LEVEL_COLOR[l]}"></i>${LEVEL_LABEL[l]}</span>`).join("")}<span>▲ ${t("near-miss")} · ● ${t("conflict")}</span><span class="dim">${t("Each mark is one alert in the video timeline. Click it to open.")}</span></div></div>
    </div>
    <div class="split">
      <div class="card reveal"><div class="card-head"><div class="card-title">${t("Alerts")}</div><span class="card-sub" id="ev-count"></span></div><div class="ev-list" id="ev-list"></div></div>
      <div class="card reveal" id="detail" style="position:sticky;top:84px">${emptyState(t("Select an alert"), t("Pick a card or a timeline mark to see the evidence, replay and explanation."), "target")}</div>
    </div>
    <details class="card reveal"><summary class="card-title" style="cursor:pointer">${t("Full history of every alert")}</summary><div id="history" style="max-height:380px;overflow:auto;margin-top:14px"></div></details>
  </div>`;

  const seg = view.querySelector("#scope");
  const setSeg = () => seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.s === scope));
  setSeg();
  seg.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; scope = b.dataset.s; setSeg(); load(); });
  ["kind", "level", "review"].forEach((k) => view.querySelector(`#f-${k}`).addEventListener("change", (e) => { filters[k] = e.target.value; load(); }));

  async function load() {
    const q = new URLSearchParams({ limit: "500" });
    if (scope === "session" && state.sessionId) q.set("session_id", state.sessionId);
    Object.entries(filters).forEach(([k, v]) => v && q.set(k, v));
    const events = await api.get(`/api/events?${q}`);
    view.querySelector("#csv").href = `/api/reports/events.csv${scope === "session" && state.sessionId ? `?session_id=${state.sessionId}` : ""}`;
    view.querySelector("#ev-count").textContent = t("{n} shown", { n: events.length });
    const list = view.querySelector("#ev-list");
    list.innerHTML = events.length ? events.map(evItem).join("") : emptyState(t("No alerts match"), t("Change the filters, or run an analysis first."), "nearmiss");
    list.querySelectorAll("[data-ev]").forEach((n) => n.addEventListener("click", () => showDetail(Number(n.dataset.ev))));
    drawTimeline(events);
    const hist = await api.get("/api/events?limit=1000");
    view.querySelector("#history").innerHTML = hist.length ? `<div class="table-scroll"><table class="table"><thead><tr><th>${t("Alert")}</th><th>${t("Video")}</th><th>${t("Type")}</th><th>${t("Road users")}</th><th>${t("Time")}</th><th>${t("Gap")}</th><th>${t("Risk")}</th><th>${t("Confidence")}</th><th>${t("Review")}</th></tr></thead><tbody>
      ${hist.map((e) => `<tr class="clickable" data-h="${e.id}"><td class="num">${e.code}</td><td class="small">${esc(e.video_name || "")}</td><td>${kindBadge(e.kind)}</td><td class="small">${CAT[e.cat_a]} #${e.track_a} · ${CAT[e.cat_b]} #${e.track_b}</td>
      <td class="num">${fmt.n(e.t_start, 1)}s</td><td class="num">${fmt.s(e.observed_pet_s)}</td><td>${levelBadge(e.risk_level, e.indicative_level)}</td><td class="num">${fmt.pct(e.confidence)}</td><td class="small muted">${REVIEW[e.review_status]}</td></tr>`).join("")}</tbody></table></div>`
      : emptyState(t("No history yet"), t("Alerts from every analysis are kept here until you delete the video."), "layers");
    view.querySelectorAll("[data-h]").forEach((r) => r.addEventListener("click", () => { showDetail(Number(r.dataset.h)); view.querySelector("#detail").scrollIntoView({ behavior: "smooth", block: "start" }); }));
    if (selectedId) showDetail(selectedId); else if (events[0]) showDetail(events[0].id);
  }

  function drawTimeline(events) {
    const tl = view.querySelector("#timeline");
    if (!events.length) { tl.innerHTML = `<div class="empty small" style="padding:30px">${t("No alerts to show on the timeline.")}</div>`; return; }
    const maxT = Math.max(10, ...events.map((e) => e.t_end + 1));
    const W = 1000, H = 96;
    const ticks = Array.from({ length: 11 }, (_, i) => (i * maxT) / 10);
    const rows = {}; let n = 0;
    [...new Set(events.map((e) => e.session_id))].forEach((s) => (rows[s] = n++));
    const rowH = (H - 28) / Math.max(1, n);
    tl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      ${ticks.map((x) => `<line x1="${(x / maxT) * W}" x2="${(x / maxT) * W}" y1="0" y2="${H - 18}" stroke="#e4ddcd"/><text x="${(x / maxT) * W + 3}" y="${H - 5}" fill="#8d887a" font-family="JetBrains Mono" font-size="10">${x.toFixed(0)}s</text>`).join("")}
      ${events.map((e) => {
        const x = (e.t_start / maxT) * W, w = Math.max(6, ((e.t_end - e.t_start) / maxT) * W), y = 6 + rows[e.session_id] * rowH + rowH / 2;
        const col = LEVEL_COLOR[e.risk_level];
        const mark = e.kind === "potential_near_miss" ? `<path d="M${x + w / 2} ${y - 9} l7 12 h-14z" fill="${col}"/>` : `<circle cx="${x + w / 2}" cy="${y}" r="5" fill="${col}"/>`;
        return `<g class="tl-ev" data-tl="${e.id}"><rect x="${x}" y="${y - 3}" width="${w}" height="6" rx="3" fill="${col}" opacity=".3"/>${mark}<title>${e.code} · ${LEVEL_LABEL[e.risk_level]} · ${e.t_start}s</title></g>`;
      }).join("")}</svg>`;
    tl.querySelectorAll("[data-tl]").forEach((g) => g.addEventListener("click", () => showDetail(Number(g.dataset.tl))));
  }

  async function showDetail(id) {
    selectedId = id;
    view.querySelectorAll("[data-ev]").forEach((n) => n.classList.toggle("sel", Number(n.dataset.ev) === id));
    const box = view.querySelector("#detail");
    let e, ex;
    try { [e, ex] = await Promise.all([api.get(`/api/events/${id}`), api.get(`/api/events/${id}/explanation?lang=${state.lang}`)]); }
    catch (err) { box.innerHTML = emptyState(t("Alert unavailable"), esc(err.message)); return; }
    const m = e.metrics;
    overlay && overlay.destroy(); overlay = null;
    box.innerHTML = `
      <div class="card-head"><div><div class="row" style="gap:8px"><b class="num">${e.code}</b>${kindBadge(e.kind)}</div>
        <div class="small muted" style="margin-top:4px">${INTERACTION[e.interaction]} · ${esc(e.video_name || "")}</div></div>${levelBadge(e.risk_level, e.indicative_level)}</div>
      <div class="seg" id="ev-tab" style="margin-bottom:12px"><button data-t="evidence" class="on">${t("Evidence photo")}</button><button data-t="replay">${t("Replay")}</button></div>
      <div id="ev-media">${e.snapshot_url ? `<div class="detail-img"><img src="${e.snapshot_url}" alt=""></div>` : emptyState(t("No photo"), "")}</div>
      <div class="expl" style="margin-top:16px">
        <div class="head">${esc(ex.headline)}</div><p style="margin-top:8px">${esc(ex.summary)}</p>
      </div>
      <div class="kv" style="margin-top:14px">
        <div><div class="k">${t("Time gap between them")}</div><div class="v">${fmt.s(m.observed_pet_s)}</div></div>
        <div><div class="k">${t("When")}</div><div class="v">${fmt.n(e.t_start, 1)}–${fmt.n(e.t_end, 1)} s</div></div>
        <div><div class="k">${CAT[e.cat_a]} #${e.track_a}</div><div class="v small">${dirWord(m.heading_a)}</div></div>
        <div><div class="k">${CAT[e.cat_b]} #${e.track_b}</div><div class="v small">${dirWord(m.heading_b)}</div></div>
        <div><div class="k">${t("How dangerous (0–1)")}</div><div class="v">${fmt.n(e.severity, 2)}</div></div>
        <div><div class="k">${t("How sure (0–1)")}</div><div class="v">${fmt.n(e.confidence, 2)}</div></div>
      </div>
      <div class="row" style="margin-top:16px">
        <span class="small muted">${t("Is this a real near-miss?")}</span>
        <button class="btn sm ${e.review_status === "confirmed" ? "active" : ""}" data-r="confirmed">${icon("check")} ${t("Confirm")}</button>
        <button class="btn sm ${e.review_status === "dismissed" ? "active" : ""}" data-r="dismissed">${icon("x")} ${t("Dismiss")}</button>
        <button class="btn sm ghost" data-r="unreviewed">${t("Reset")}</button>
      </div>
      <div class="row" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">
        <a class="btn sm dark" href="#/explain?event=${e.id}">${t("Why was it risky?")} ${icon("arrow")}</a>
        <a class="btn sm" href="#/simulator?event=${e.id}">${icon("sim")} ${t("What if…")}</a>
        <a class="btn sm ghost" href="#/assistant?event=${e.id}">${icon("chat")} ${t("Ask the assistant")}</a>
      </div>
      <div class="disclaimer" style="margin-top:12px">${icon("info")}${esc(ex.uncertainty[0])}</div>`;
    box.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", async () => {
      let note = null;
      if (b.dataset.r !== "unreviewed") note = prompt(t("Optional reviewer note:"), e.review_note || "") ?? e.review_note;
      try { await api.patch(`/api/events/${id}/review`, { status: b.dataset.r, note }); toast(t("Review saved."), "ok"); load(); } catch (err) { toast(err.message, "err"); }
    }));
    box.querySelector("#ev-tab").addEventListener("click", async (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      box.querySelectorAll("#ev-tab button").forEach((x) => x.classList.toggle("on", x === b));
      const media = box.querySelector("#ev-media");
      overlay && overlay.destroy(); overlay = null;
      if (b.dataset.t === "evidence") { media.innerHTML = e.snapshot_url ? `<div class="detail-img"><img src="${e.snapshot_url}" alt=""></div>` : ""; return; }
      media.innerHTML = `<div class="stage-wrap"><video id="rv" src="${e.session.preview_url}" muted playsinline preload="auto"></video><canvas class="overlay" id="rov"></canvas><span class="tag">${t("REPLAY")} · #${e.track_a} &amp; #${e.track_b}</span></div>
        <div class="row" style="margin-top:10px"><button class="btn sm dark" id="rp">${icon("play")} ${t("Replay")}</button><span class="tiny dim">${t("from 1.5 s before to 1 s after")}</span></div>`;
      const vid = media.querySelector("#rv");
      const tracks = (await api.get(`/api/sessions/${e.session_id}/tracks`)).filter((tr) => tr.track_id === e.track_a || tr.track_id === e.track_b);
      overlay = new Overlay(vid, media.querySelector("#rov"), { session: { ...e.session, id: e.session_id }, tracks, events: [e] });
      overlay.focus = [e.track_a, e.track_b];
      const start = Math.max(0, e.t_start - 1.5), end = e.t_end + 1.0;
      const play = () => { vid.currentTime = start; vid.play(); };
      vid.addEventListener("loadeddata", () => { vid.currentTime = start; }, { once: true });
      vid.addEventListener("timeupdate", () => { if (vid.currentTime >= end) vid.pause(); });
      media.querySelector("#rp").addEventListener("click", play);
      setTimeout(play, 300);
    });
  }

  await load();
  return () => { overlay && overlay.destroy(); };
}
