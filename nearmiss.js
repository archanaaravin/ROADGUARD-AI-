// Screen 3 — Near-Miss Intelligence: timeline, filters, event cards, evidence, replay, explanation, human review, history.
import { api } from "../api.js";
import { state, on } from "../state.js";
import { icon, hud, esc, fmt, toast, emptyState, levelBadge, kindBadge, INTERACTION, LEVEL_COLOR, CAT, REVIEW, dirWord } from "../ui.js";
import { Overlay } from "../overlay.js";
import { evItem } from "./command.js";

export async function render(view, { params, navigate }) {
  let scope = state.sessionId ? "session" : "all";
  let filters = { kind: "", level: "", review: "" };
  let selectedId = params.event ? Number(params.event) : null;
  let overlay = null;
  const offLang = on("lang", () => selectedId && showDetail(selectedId));

  view.innerHTML = `
  <div class="stack">
    <div class="card reveal">
      <div class="row" style="justify-content:space-between">
        <div class="row">
          <div class="seg" id="scope"><button data-s="session">Active analysis</button><button data-s="all">All analyses</button></div>
          <select id="f-kind" style="width:200px"><option value="">All event types</option><option value="potential_near_miss">Potential near misses</option><option value="potential_conflict">Potential conflicts</option></select>
          <select id="f-level" style="width:160px"><option value="">All risk levels</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="uncertain">Uncertain</option></select>
          <select id="f-review" style="width:170px"><option value="">Any review status</option><option value="unreviewed">Not reviewed</option><option value="confirmed">Confirmed</option><option value="dismissed">Dismissed</option></select>
        </div>
        <a class="btn sm" id="csv" href="/api/reports/events.csv">${icon("download")} Export CSV</a>
      </div>
      <div style="margin-top:14px"><div class="timeline" id="timeline"></div><div class="legend" style="margin-top:8px">
        ${["high", "medium", "low", "uncertain"].map((l) => `<span><i style="background:${LEVEL_COLOR[l]}"></i>${l}</span>`).join("")}<span>▲ potential near miss · ● potential conflict</span></div></div>
    </div>
    <div class="split">
      <div class="card reveal"><div class="card-head"><div class="card-title">${icon("nearmiss")} Event cards</div><span class="tiny dim" id="ev-count"></span></div><div class="ev-list" id="ev-list"></div></div>
      <div class="card hud reveal" id="detail" style="position:sticky;top:84px">${hud()}${emptyState("Select an event", "Pick a card or a timeline marker to see evidence, replay and explanation.", "target")}</div>
    </div>
    <div class="card reveal"><div class="card-head"><div class="card-title">${icon("layers")} Historical event records</div><span class="tiny dim">all analyses</span></div><div id="history" style="max-height:380px;overflow:auto"></div></div>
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
    view.querySelector("#ev-count").textContent = `${events.length} shown`;
    const list = view.querySelector("#ev-list");
    list.innerHTML = events.length ? events.map(evItem).join("") : emptyState("No events match", "Change the filters, or run an analysis first.", "nearmiss");
    list.querySelectorAll("[data-ev]").forEach((n) => n.addEventListener("click", () => showDetail(Number(n.dataset.ev))));
    drawTimeline(events);
    const hist = await api.get("/api/events?limit=1000");
    view.querySelector("#history").innerHTML = hist.length ? `<table class="table"><thead><tr><th>Event</th><th>Video</th><th>Type</th><th>Objects</th><th>t</th><th>PET</th><th>Risk</th><th>Conf.</th><th>Review</th></tr></thead><tbody>
      ${hist.map((e) => `<tr class="clickable" data-h="${e.id}"><td class="num">${e.code}</td><td class="small">${esc(e.video_name || "")}</td><td>${kindBadge(e.kind)}</td><td class="small">#${e.track_a} ${CAT[e.cat_a]} · #${e.track_b} ${CAT[e.cat_b]}</td>
      <td class="num">${fmt.n(e.t_start, 1)}s</td><td class="num">${fmt.s(e.observed_pet_s)}</td><td>${levelBadge(e.risk_level, e.indicative_level)}</td><td class="num">${fmt.pct(e.confidence)}</td><td class="small muted">${REVIEW[e.review_status]}</td></tr>`).join("")}</tbody></table>`
      : emptyState("No history yet", "Events from every analysis are kept here until you delete the video.", "layers");
    view.querySelectorAll("[data-h]").forEach((r) => r.addEventListener("click", () => { showDetail(Number(r.dataset.h)); view.querySelector("#detail").scrollIntoView({ behavior: "smooth", block: "start" }); }));
    if (selectedId) showDetail(selectedId); else if (events[0]) showDetail(events[0].id);
  }

  function drawTimeline(events) {
    const tl = view.querySelector("#timeline");
    if (!events.length) { tl.innerHTML = `<div class="empty small" style="padding:30px">No events to plot.</div>`; return; }
    const maxT = Math.max(10, ...events.map((e) => e.t_end + 1));
    const W = 1000, H = 96;
    const ticks = Array.from({ length: 11 }, (_, i) => (i * maxT) / 10);
    const rows = {}; let n = 0;
    const sessionsInView = [...new Set(events.map((e) => e.session_id))];
    sessionsInView.forEach((s) => (rows[s] = n++));
    const rowH = (H - 28) / Math.max(1, n);
    tl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      ${ticks.map((t) => `<line x1="${(t / maxT) * W}" x2="${(t / maxT) * W}" y1="0" y2="${H - 18}" stroke="rgba(255,255,255,.05)"/><text x="${(t / maxT) * W + 3}" y="${H - 5}" fill="#64748f" font-family="JetBrains Mono" font-size="10">${t.toFixed(0)}s</text>`).join("")}
      ${events.map((e) => {
        const x = (e.t_start / maxT) * W, w = Math.max(6, ((e.t_end - e.t_start) / maxT) * W), y = 6 + rows[e.session_id] * rowH + rowH / 2;
        const col = LEVEL_COLOR[e.risk_level];
        const mark = e.kind === "potential_near_miss" ? `<path d="M${x + w / 2} ${y - 9} l7 12 h-14z" fill="${col}"/>` : `<circle cx="${x + w / 2}" cy="${y}" r="5" fill="${col}"/>`;
        return `<g class="tl-ev" data-tl="${e.id}"><rect x="${x}" y="${y - 3}" width="${w}" height="6" rx="3" fill="${col}" opacity=".35"/>${mark}<title>${e.code} · ${e.kind} · ${e.risk_level} · t=${e.t_start}s</title></g>`;
      }).join("")}</svg>`;
    tl.querySelectorAll("[data-tl]").forEach((g) => g.addEventListener("click", () => showDetail(Number(g.dataset.tl))));
  }

  async function showDetail(id) {
    selectedId = id;
    view.querySelectorAll("[data-ev]").forEach((n) => n.classList.toggle("sel", Number(n.dataset.ev) === id));
    const box = view.querySelector("#detail");
    let e, ex;
    try { [e, ex] = await Promise.all([api.get(`/api/events/${id}`), api.get(`/api/events/${id}/explanation?lang=${state.lang}`)]); }
    catch (err) { box.innerHTML = hud() + emptyState("Event unavailable", esc(err.message)); return; }
    const m = e.metrics;
    overlay && overlay.destroy(); overlay = null;
    box.innerHTML = `${hud()}
      <div class="card-head"><div><div class="row" style="gap:8px"><b class="num">${e.code}</b>${kindBadge(e.kind)}</div>
        <div class="small muted" style="margin-top:4px">${INTERACTION[e.interaction]} · ${e.mechanism.replace("_", " ")} · ${esc(e.video_name || "")}</div></div>${levelBadge(e.risk_level, e.indicative_level)}</div>
      <div class="seg" id="ev-tab" style="margin-bottom:10px"><button data-t="evidence" class="on">Evidence frame</button><button data-t="replay">Replay</button></div>
      <div id="ev-media">${e.snapshot_url ? `<div class="detail-img"><img src="${e.snapshot_url}" alt="Annotated evidence frame"></div>` : emptyState("No snapshot", "")}</div>
      <div class="kv" style="margin-top:12px">
        <div><div class="k">Timestamp</div><div class="v">${fmt.n(e.t_start, 2)}–${fmt.n(e.t_end, 2)} s</div></div>
        <div><div class="k">Observed PET</div><div class="v">${fmt.s(m.observed_pet_s)}</div></div>
        <div><div class="k">#${e.track_a} ${CAT[e.cat_a]}</div><div class="v small">${dirWord(m.heading_a)}</div></div>
        <div><div class="k">#${e.track_b} ${CAT[e.cat_b]}</div><div class="v small">${dirWord(m.heading_b)}</div></div>
        <div><div class="k">Detection confidence</div><div class="v">${fmt.pct(e.detection_confidence)}</div></div>
        <div><div class="k">Tracking reliability</div><div class="v">${fmt.pct(e.tracking_reliability)}</div></div>
        <div><div class="k">Severity</div><div class="v">${fmt.n(e.severity, 2)}</div></div>
        <div><div class="k">Evidence confidence</div><div class="v">${fmt.n(e.confidence, 2)}</div></div>
      </div>
      <div class="expl" style="margin-top:14px">
        <div style="font-weight:600">${esc(ex.headline)}</div><p style="margin-top:6px">${esc(ex.summary)}</p>
        <ul>${ex.factors.map((f) => `<li>${esc(f.text)}</li>`).join("")}</ul>
        <div class="warn">${esc(ex.warning)}</div>
      </div>
      <div class="row" style="margin-top:14px">
        <button class="btn sm ${e.review_status === "confirmed" ? "active" : ""}" data-r="confirmed">${icon("check")} Confirm</button>
        <button class="btn sm ${e.review_status === "dismissed" ? "active" : ""}" data-r="dismissed">${icon("x")} Dismiss</button>
        <button class="btn sm ghost" data-r="unreviewed">Reset</button>
        <span class="tiny dim">${REVIEW[e.review_status]}</span>
      </div>
      <div class="row" style="margin-top:10px">
        <a class="btn sm" href="#/explain?event=${e.id}">${icon("explain")} Full explanation</a>
        <a class="btn sm" href="#/simulator?event=${e.id}">${icon("sim")} What-if from this event</a>
        <a class="btn sm ghost" href="#/assistant?event=${e.id}">${icon("chat")} Ask the assistant</a>
      </div>
      <div class="disclaimer" style="margin-top:12px">${icon("info")}${esc(ex.uncertainty[0])}</div>`;
    box.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", async () => {
      let note = null;
      if (b.dataset.r !== "unreviewed") note = prompt("Optional reviewer note:", e.review_note || "") ?? e.review_note;
      try { await api.patch(`/api/events/${id}/review`, { status: b.dataset.r, note }); toast("Review saved.", "ok"); load(); } catch (err) { toast(err.message, "err"); }
    }));
    box.querySelector("#ev-tab").addEventListener("click", async (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      box.querySelectorAll("#ev-tab button").forEach((x) => x.classList.toggle("on", x === b));
      const media = box.querySelector("#ev-media");
      overlay && overlay.destroy(); overlay = null;
      if (b.dataset.t === "evidence") { media.innerHTML = e.snapshot_url ? `<div class="detail-img"><img src="${e.snapshot_url}" alt=""></div>` : ""; return; }
      media.innerHTML = `<div class="stage-wrap"><video id="rv" src="${e.session.preview_url}" muted playsinline preload="auto"></video><canvas class="overlay" id="rov"></canvas><span class="tag">REPLAY · FOCUS #${e.track_a} &amp; #${e.track_b}</span></div>
        <div class="row" style="margin-top:8px"><button class="btn sm" id="rp">${icon("play")} Replay event</button><span class="tiny dim">from 1.5 s before to 1 s after</span></div>`;
      const vid = media.querySelector("#rv");
      const tracks = (await api.get(`/api/sessions/${e.session_id}/tracks`)).filter((t) => t.track_id === e.track_a || t.track_id === e.track_b);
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
  return () => { overlay && overlay.destroy(); offLang(); };
}
