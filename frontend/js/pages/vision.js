// Screen 02 — Road Vision: choose a video, (optionally) draw road/crossing zones, run the analysis,
// and play it back with the AI's view drawn on top. Click any box to inspect that road user.
import { api } from "../api.js";
import { state, setSession } from "../state.js";
import { icon, esc, fmt, toast, emptyState, CAT, CAT_COLOR, STATE_LABEL, LEVEL_COLOR, dirWord, rangeFill } from "../ui.js";
import { t } from "../i18n.js";
import { Overlay } from "../overlay.js";

const LAYER_LABEL = { boxes: "Boxes", ids: "IDs", trails: "Trails", velocity: "Speed arrows", projection: "Predicted path", states: "Pedestrian states", zones: "Zones", events: "Alerts" };

export async function render(view, { params, refreshSessions }) {
  let videos = await api.get("/api/videos");
  const sessions = await api.get("/api/sessions?limit=200");
  let videoId = params.video || sessions.find((s) => s.id === (params.session || state.sessionId))?.video_id || videos[0]?.id || null;
  let sessionId = params.session || null;
  let overlay = null, stopStream = null;
  const disposers = [];

  view.innerHTML = `
  <div class="split wide">
    <div class="stack">
      <div class="card reveal">
        <div class="card-head"><div class="card-title"><span class="num dim">A</span> ${t("Choose a video")}</div></div>
        <label class="drop" id="drop">
          ${icon("upload")}<div style="font-weight:600">${t("Drop road footage here")}</div>
          <div class="small muted">${t("or click to browse · up to {n} MB · stays on this computer", { n: state.system?.max_upload_mb || 300 })}</div>
          <input type="file" id="file" accept="video/*,.mp4,.mov,.avi,.mkv,.webm,.m4v" hidden>
          <div class="meter signal hidden" id="up-meter" style="width:100%"><i></i></div>
        </label>
        <div class="row" style="margin:12px 0 14px">
          <button class="btn sm" id="gen-syn">${icon("sparkle")} ${t("Generate the demo scene")}</button>
          <span class="tiny dim">${t("40-second street scene with known answers")}</span>
        </div>
        <div class="vid-list" id="vid-list"></div>
      </div>

      <div class="card reveal" id="setup-card">
        <div class="card-head"><div class="card-title"><span class="num dim">B</span> ${t("Mark the road, then analyse")}</div><span class="card-sub" id="zone-hint"></span></div>
        <div id="setup"></div>
      </div>
    </div>

    <div class="stack">
      <div class="card reveal">
        <div class="card-head"><div class="card-title"><span class="num dim">C</span> ${t("What the AI sees")}</div><div class="row" id="sess-tabs" style="gap:6px"></div></div>
        <div id="player"></div>
      </div>
      <div class="g2">
        <div class="card reveal inspector"><div class="card-head"><div class="card-title">${t("Inspect a road user")}</div><span class="card-sub">${t("click a box in the video")}</span></div><div id="inspect">${emptyState(t("Nothing selected"), t("Click any box in the video to see its details."), "target")}</div></div>
        <div class="card reveal"><div class="card-head"><div class="card-title">${t("Everyone the AI followed")}</div><span class="card-sub" id="trk-count"></span></div><div id="trk-list" style="max-height:340px;overflow:auto"></div></div>
      </div>
    </div>
  </div>`;

  // ------------------------------------------------------------------ sources
  const renderVideos = () => {
    view.querySelector("#vid-list").innerHTML = videos.length ? videos.map((v) => `
      <div class="vid ${v.id === videoId ? "sel" : ""}" data-v="${v.id}">
        <img src="${v.thumbnail_url}" alt="" loading="lazy">
        <div style="min-width:0"><div class="n">${esc(v.filename)}</div>
          <div class="m">${fmt.n(v.duration_s, 1)} s · ${v.width}×${v.height} · ${v.source === "synthetic" ? t("DEMO SCENE") : t("UPLOAD")}</div>
          <div class="row" style="gap:6px;margin-top:3px"><span class="tiny dim">${t("{n} analyses", { n: v.sessions })}</span>
            <button class="btn sm ghost icon" data-del="${v.id}" title="${t("Delete video and its analyses")}" style="margin-left:auto;height:24px;width:24px">${icon("trash")}</button></div></div>
      </div>`).join("") : emptyState(t("No videos yet"), t("Upload footage or generate the demo scene."), "film");
    view.querySelectorAll("[data-v]").forEach((n) => n.addEventListener("click", (e) => {
      if (e.target.closest("[data-del]")) return;
      videoId = n.dataset.v; sessionId = null; renderVideos(); loadVideo();
    }));
    view.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm(t("Delete this video, its analyses and events? This cannot be undone."))) return;
      try { await api.del(`/api/videos/${b.dataset.del}`); videos = videos.filter((v) => v.id !== b.dataset.del); if (videoId === b.dataset.del) videoId = videos[0]?.id || null;
        toast(t("Video deleted."), "ok"); await refreshSessions(); renderVideos(); loadVideo(); } catch (e) { toast(e.message, "err"); }
    }));
  };

  const drop = view.querySelector("#drop"), file = view.querySelector("#file");
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => e.dataTransfer.files[0] && upload(e.dataTransfer.files[0]));
  file.addEventListener("change", () => file.files[0] && upload(file.files[0]));
  async function upload(f) {
    const meter = view.querySelector("#up-meter");
    meter.classList.remove("hidden");
    try {
      const v = await api.upload("/api/videos", f, (p) => (meter.firstElementChild.style.width = `${p * 100}%`));
      toast(t("Uploaded {f}. Mark the road and crossing, then start the analysis.", { f: v.filename }), "ok", 6000);
      videos.unshift(v); videoId = v.id; sessionId = null; renderVideos(); loadVideo();
    } catch (e) { toast(e.message, "err", 7000); }
    meter.classList.add("hidden"); meter.firstElementChild.style.width = "0";
  }
  view.querySelector("#gen-syn").addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = `<span class="spinner"></span> ${t("Rendering the scene…")}`;
    try { const v = await api.post("/api/videos/synthetic", { scenario: "demo_mix" }); videos.unshift(v); videoId = v.id; sessionId = null; renderVideos(); loadVideo(); toast(t("Demo scene ready, with the road already marked."), "ok"); }
    catch (err) { toast(err.message, "err"); }
    b.disabled = false; b.innerHTML = `${icon("sparkle")} ${t("Generate the demo scene")}`;
  });

  // ------------------------------------------------------------------ setup: zones + config + start
  let zones = { road: [], crossing: [] }, mode = "road", draft = [];
  function renderSetup(video, running) {
    const box = view.querySelector("#setup");
    if (!video) { box.innerHTML = emptyState(t("Select a video"), t("Zones and analysis settings appear here."), "layers"); return; }
    zones = JSON.parse(JSON.stringify(video.zones && (video.zones.road || video.zones.crossing) ? video.zones : { road: [], crossing: [] }));
    zones.road = zones.road || []; zones.crossing = zones.crossing || [];
    draft = [];
    const syn = video.source === "synthetic";
    box.innerHTML = `
      <p class="card-help">${t("Optional: outline the road and the zebra crossing on the first frame. This lets the AI tell \"approaching the crossing\" apart from \"walking on the footpath\".")}</p>
      <div class="stage-wrap" id="zone-stage"><img src="${video.thumbnail_url}" alt=""><canvas class="overlay" id="zone-cv"></canvas><span class="tag">${t("FIRST FRAME · CLICK TO ADD POINTS")}</span><div class="scan"></div></div>
      <div class="row" style="margin-top:10px;justify-content:space-between">
        <div class="seg" id="zone-mode"><button data-m="road" class="on">${t("Road")}</button><button data-m="crossing">${t("Crossing")}</button></div>
        <div class="row" style="gap:6px"><button class="btn sm" id="z-close">${t("Close shape")}</button><button class="btn sm ghost" id="z-undo">${t("Undo")}</button><button class="btn sm ghost" id="z-clear">${t("Clear")}</button><button class="btn sm" id="z-save">${icon("check")} ${t("Save")}</button></div>
      </div>
      <div style="display:grid;gap:14px;margin-top:18px;padding-top:16px;border-top:1px solid var(--line)">
        <div class="field"><label>${t("Frames analysed per second")} <output id="o-fps">15 fps</output></label><input type="range" id="c-fps" min="5" max="25" step="1" value="15"></div>
        ${syn ? `<div class="notice">${icon("info")}<div>${t("Demo scene: a simulated detector adds realistic mistakes (wobbly boxes, misses, false alarms), then the same tracking and risk engine runs. Results are checked against the known answers.")}</div></div>` :
          `<div class="field"><label>${t("Detection confidence threshold")} <output id="o-conf">0.30</output></label><input type="range" id="c-conf" min="0.15" max="0.7" step="0.05" value="0.30"></div>`}
        <label class="switch"><input type="checkbox" id="c-blur"> ${t("Blur pedestrians' faces in the saved video (privacy)")}</label>
        <div class="row"><button class="btn primary" id="start" ${running ? "disabled" : ""}>${icon("play")} ${t("Start analysis")}</button>
          <span class="tiny dim">${syn ? t("Simulated detector") : state.system?.yolo_installed ? t("YOLO11n + ByteTrack on this computer") : t("YOLO not installed: use the demo scene")}</span></div>
        <div id="job" class="hidden"><div class="row" style="justify-content:space-between"><span class="small" id="job-msg">${t("Queued")}</span><button class="btn sm ghost danger" id="cancel">${t("Cancel")}</button></div><div class="meter signal" style="margin-top:8px"><i id="job-bar"></i></div></div>
      </div>`;
    const fps = box.querySelector("#c-fps"); rangeFill(fps);
    fps.addEventListener("input", () => (box.querySelector("#o-fps").textContent = `${fps.value} fps`));
    const conf = box.querySelector("#c-conf");
    if (conf) { rangeFill(conf); conf.addEventListener("input", () => (box.querySelector("#o-conf").textContent = Number(conf.value).toFixed(2))); }
    box.querySelector("#c-blur").checked = !!state.system?.privacy?.blur_heads_default;

    const cv = box.querySelector("#zone-cv"), img = box.querySelector("img");
    const drawZones = () => {
      const r = img.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
      cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
      const c = cv.getContext("2d"), W = cv.width, H = cv.height;
      c.clearRect(0, 0, W, H);
      for (const [key, fill, stroke] of [["road", "rgba(63,143,210,.22)", "#6fb0e6"], ["crossing", "rgba(224,86,15,.25)", "#f06a1f"]]) {
        for (const poly of zones[key]) {
          c.beginPath(); poly.forEach(([x, y], i) => (i ? c.lineTo(x * W, y * H) : c.moveTo(x * W, y * H))); c.closePath();
          c.fillStyle = fill; c.fill(); c.strokeStyle = stroke; c.lineWidth = 2 * d; c.stroke();
        }
      }
      if (draft.length) {
        c.strokeStyle = mode === "road" ? "#9cc8ef" : "#f5a67a"; c.lineWidth = 2 * d; c.setLineDash([6 * d, 5 * d]);
        c.beginPath(); draft.forEach(([x, y], i) => (i ? c.lineTo(x * W, y * H) : c.moveTo(x * W, y * H))); c.stroke(); c.setLineDash([]);
        draft.forEach(([x, y]) => { c.fillStyle = "#fff"; c.beginPath(); c.arc(x * W, y * H, 4 * d, 0, 7); c.fill(); });
      }
      view.querySelector("#zone-hint").textContent = t("{r} road · {c} crossing", { r: zones.road.length, c: zones.crossing.length });
    };
    img.complete ? drawZones() : img.addEventListener("load", drawZones);
    const ro = new ResizeObserver(drawZones); ro.observe(img); disposers.push(() => ro.disconnect());
    cv.addEventListener("click", (e) => {
      const r = cv.getBoundingClientRect();
      draft.push([+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)]);
      drawZones();
    });
    cv.addEventListener("dblclick", () => closePoly());
    const closePoly = () => {
      if (draft.length < 3) return toast(t("A zone needs at least 3 points."), "err");
      zones[mode].push(draft); draft = []; drawZones();
    };
    box.querySelector("#zone-mode").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      mode = b.dataset.m; draft = [];
      box.querySelectorAll("#zone-mode button").forEach((x) => x.classList.toggle("on", x === b)); drawZones();
    });
    box.querySelector("#z-close").addEventListener("click", closePoly);
    box.querySelector("#z-undo").addEventListener("click", () => { draft.length ? draft.pop() : zones[mode].pop(); drawZones(); });
    box.querySelector("#z-clear").addEventListener("click", () => { zones = { road: [], crossing: [] }; draft = []; drawZones(); });
    box.querySelector("#z-save").addEventListener("click", async () => {
      try { const v = await api.put(`/api/videos/${video.id}/zones`, zones); Object.assign(video, v); toast(t("Zones saved."), "ok"); } catch (e) { toast(e.message, "err"); }
    });
    box.querySelector("#start").addEventListener("click", async () => {
      if (draft.length >= 3) closePoly();
      const cfg = { analysis_fps: Number(fps.value), blur_heads: box.querySelector("#c-blur").checked };
      if (conf) cfg.detection_conf = Number(conf.value);
      try {
        await api.put(`/api/videos/${video.id}/zones`, zones);
        const s = await api.post("/api/sessions", { video_id: video.id, config: cfg, zones });
        toast(t("Analysis started."), "ok");
        watch(s.id);
      } catch (e) { toast(e.message, "err", 8000); }
    });
  }

  function watch(id) {
    const job = view.querySelector("#job"); if (!job) return;
    job.classList.remove("hidden");
    view.querySelector("#start").disabled = true;
    view.querySelector("#zone-stage")?.classList.add("analysing");
    view.querySelector("#cancel").onclick = async () => { try { await api.post(`/api/sessions/${id}/cancel`); } catch (e) { toast(e.message, "err"); } };
    stopStream && stopStream();
    stopStream = api.stream(id, async (d) => {
      const msg = view.querySelector("#job-msg"), bar = view.querySelector("#job-bar");
      if (!msg) return;
      const st = { queued: t("Queued"), running: t("Analysing"), completed: t("Done"), failed: t("Failed"), cancelled: t("Cancelled") }[d.status] || d.status;
      msg.textContent = `${st} · ${Math.round((d.progress || 0) * 100)}%${d.info ? ` · ${t("{n} road users in view", { n: d.info.live_tracks })} · ${t("{n} events", { n: d.info.events })}` : ""}`;
      bar.style.width = `${Math.round((d.progress || 0) * 100)}%`;
      if (["completed", "failed", "cancelled"].includes(d.status)) {
        view.querySelector("#zone-stage")?.classList.remove("analysing");
        if (d.status === "completed") {
          toast(t("Analysis complete."), "ok");
          if (!view.isConnected || !view.querySelector("#setup")) return;
          await refreshSessions(id); setSession(id, { silent: true });
          sessionId = id; videos = await api.get("/api/videos"); renderVideos(); loadVideo();
        } else { toast(`${st}: ${d.message || ""}`, d.status === "failed" ? "err" : "info", 9000); view.querySelector("#start").disabled = false; }
      }
    });
  }

  // ------------------------------------------------------------------ player
  async function loadVideo() {
    if (!view.querySelector("#setup")) return;  // page was replaced
    overlay && overlay.destroy(); overlay = null;
    const video = videos.find((v) => v.id === videoId);
    const all = (await api.get("/api/sessions?limit=200")).filter((s) => s.video_id === videoId);
    const running = all.find((s) => s.status === "running" || s.status === "queued");
    renderSetup(video, running);
    if (running) watch(running.id);
    const done = all.filter((s) => s.status === "completed");
    if (!sessionId || !done.find((s) => s.id === sessionId)) sessionId = done[0]?.id || null;
    view.querySelector("#sess-tabs").innerHTML = done.slice(0, 4).map((s, i) => `<button class="chip ${s.id === sessionId ? "on" : ""}" data-s="${s.id}">${t("Run {n}", { n: done.length - i })} · ${t("{n} events", { n: s.stats?.events ?? 0 })}</button>`).join("");
    view.querySelectorAll("[data-s]").forEach((b) => b.addEventListener("click", () => { sessionId = b.dataset.s; setSession(sessionId, { silent: true }); loadVideo(); }));
    const player = view.querySelector("#player");
    if (!video) { player.innerHTML = emptyState(t("No video selected"), t("Upload footage or generate the demo scene to begin."), "vision"); return; }
    if (!sessionId) {
      player.innerHTML = `<div class="stage-wrap"><img src="${video.thumbnail_url}" alt=""><span class="tag">${t("NOT ANALYSED YET")}</span></div><p class="small muted" style="margin-top:12px">${t("Press <b>Start analysis</b> on the left. Results appear live.")}</p>`;
      view.querySelector("#trk-list").innerHTML = ""; return;
    }
    const [sess, tracks, events] = await Promise.all([api.get(`/api/sessions/${sessionId}`), api.get(`/api/sessions/${sessionId}/tracks`), api.get(`/api/events?session_id=${sessionId}`)]);
    const fullEvents = await Promise.all(events.map((e) => api.get(`/api/events/${e.id}`)));
    player.innerHTML = `
      <div class="stage-wrap"><video id="vid" src="${sess.preview_url}" playsinline preload="auto" muted></video><canvas class="overlay" id="ov"></canvas></div>
      <div class="controls">
        <button class="btn icon dark" id="pp" aria-label="Play">${icon("play")}</button>
        <div class="scrub"><input type="range" id="seek" min="0" max="${sess.duration_s}" step="0.01" value="0"><div class="marks" id="marks"></div></div>
        <span class="time" id="tm">0:00.0</span>
        <select id="rate" style="width:84px;height:34px"><option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select>
      </div>
      <div class="row" style="margin-top:12px;gap:10px;align-items:flex-start"><span class="tiny dim" style="padding-top:6px">${t("Show:")}</span>
        <div class="layers" id="layers">${Object.keys(LAYER_LABEL).map((l) => `<button class="chip on" data-l="${l}">${t(LAYER_LABEL[l])}</button>`).join("")}</div></div>
      <div class="tiny dim" style="margin-top:10px">${t("{k} road users · {e} alerts · {f} frames analysed in {s} s ({fps} frames per second)", { k: sess.stats?.tracks ?? tracks.length, e: events.length, f: sess.frames, s: fmt.n(sess.stats?.elapsed_s, 1), fps: fmt.n(sess.stats?.processing_fps, 1) })} · ${esc(sess.detector || "")}</div>`;
    const vid = player.querySelector("#vid"), seek = player.querySelector("#seek");
    rangeFill(seek);
    overlay = new Overlay(vid, player.querySelector("#ov"), { session: sess, tracks, events: fullEvents.map((e) => ({ ...e, code: e.code })), onSelect: (tid, f) => inspect(tid, f) });
    player.querySelector("#marks").innerHTML = events.map((e) => `<i title="${e.code}" style="left:${(100 * e.t_start) / Math.max(0.1, sess.duration_s)}%;background:${LEVEL_COLOR[e.risk_level]}"></i>`).join("");
    const pp = player.querySelector("#pp");
    pp.onclick = () => (vid.paused ? vid.play() : vid.pause());
    vid.addEventListener("play", () => (pp.innerHTML = icon("pause")));
    vid.addEventListener("pause", () => (pp.innerHTML = icon("play")));
    vid.addEventListener("timeupdate", () => { seek.value = vid.currentTime; seek.dispatchEvent(new Event("input")); player.querySelector("#tm").textContent = `${fmt.t(vid.currentTime)} / ${fmt.t(sess.duration_s)}`; });
    seek.addEventListener("change", () => (vid.currentTime = Number(seek.value)));
    seek.addEventListener("input", (e) => { if (e.isTrusted) vid.currentTime = Number(seek.value); });
    player.querySelector("#rate").onchange = (e) => (vid.playbackRate = Number(e.target.value));
    player.querySelector("#layers").addEventListener("click", (e) => {
      const b = e.target.closest("[data-l]"); if (!b) return;
      b.classList.toggle("on"); overlay.layers[b.dataset.l] = b.classList.contains("on"); overlay.draw();
    });
    // track list
    view.querySelector("#trk-count").textContent = t("{n} road users", { n: tracks.length });
    view.querySelector("#trk-list").innerHTML = `<table class="table"><thead><tr><th>ID</th><th>${t("Type")}</th><th>${t("Detected")}</th><th>${t("Seen")}</th><th>${t("Mostly")}</th></tr></thead><tbody>
      ${tracks.map((tr) => `<tr class="clickable" data-t="${tr.track_id}"><td class="num">#${tr.track_id}</td><td><span class="dot" style="background:${CAT_COLOR[tr.category]}"></span> ${CAT[tr.category] || tr.category}</td>
        <td class="num">${fmt.pct(tr.mean_conf)}</td><td class="num">${fmt.pct(tr.reliability)}</td><td class="small muted">${tr.dominant_state ? STATE_LABEL[tr.dominant_state] : "—"}</td></tr>`).join("")}</tbody></table>`;
    view.querySelectorAll("[data-t]").forEach((r) => r.addEventListener("click", () => {
      const tr = tracks.find((x) => x.track_id === Number(r.dataset.t));
      vid.currentTime = tr.first_frame / sess.fps + 0.4; overlay.selected = tr.track_id; inspect(tr.track_id, tr.first_frame);
    }));
    if (params.t) vid.currentTime = Number(params.t);

    function inspect(tid, f) {
      const box = view.querySelector("#inspect");
      if (tid === null || tid === undefined) { box.innerHTML = emptyState(t("Nothing selected"), t("Click any box in the video to see its details."), "target"); return; }
      const tr = tracks.find((x) => x.track_id === tid);
      const st = overlay.state(tr, f);
      const idx = tr.points.findIndex((p) => p[0] === f);
      const v = idx >= 0 ? overlay.velocity(tr, idx) : null;
      const p = idx >= 0 ? tr.points[idx] : null;
      const bh = p ? p[5] - p[3] : null;
      box.innerHTML = `
        <div class="row" style="margin-bottom:14px"><span class="badge plain" style="color:#fff;background:${CAT_COLOR[tr.category]}">${CAT[tr.category]}</span><b class="num">#${tr.track_id}</b>${p && !p[7] ? `<span class="badge lv-uncertain">${t("briefly hidden · position estimated")}</span>` : ""}</div>
        <dl>
          <dt>${t("Detector confidence (this frame)")}</dt><dd>${p && p[7] ? fmt.pct(p[6]) : "—"}</dd>
          <dt>${t("Average confidence")}</dt><dd>${fmt.pct(tr.mean_conf)}</dd>
          <dt>${t("Tracking reliability")}</dt><dd>${fmt.pct(tr.reliability)}</dd>
          <dt>${t("Frames")}</dt><dd>${tr.first_frame}–${tr.last_frame} (${t("{a} seen, {b} estimated", { a: tr.hits, b: tr.misses })})</dd>
          <dt>${t("Speed on screen")}</dt><dd>${v ? `${fmt.n(Math.hypot(...v), 0)} px/s` : "—"}</dd>
          <dt>${t("Direction on screen")}</dt><dd>${v && Math.hypot(...v) > 5 ? dirWord(Math.atan2(v[1], v[0]) * 180 / Math.PI) : "—"}</dd>
          ${tr.category === "pedestrian" ? `<dt>${t("Movement")}</dt><dd>${st ? `${STATE_LABEL[st[1]]} · ${fmt.pct(st[2])}` : "—"}</dd><dt>${t("Speed (body-heights per second)")}</dt><dd>${st && st[4] !== null ? fmt.n(st[4], 2) : "—"}</dd>` : ""}
          <dt>${t("Box height")}</dt><dd>${bh ? `${fmt.n(bh, 0)} px` : "—"}</dd>
        </dl>
        <p class="tiny dim" style="margin-top:12px">${t("Speeds are measured on the screen, not in km/h: one uncalibrated camera cannot measure real metres.")}</p>
        ${tr.category === "pedestrian" ? `<a class="btn sm" style="margin-top:12px" href="#/pedestrians?track=${tr.track_id}">${t("Open in Pedestrians")} ${icon("arrow")}</a>` : ""}`;
    }
  }

  renderVideos();
  await loadVideo();
  return () => { overlay && overlay.destroy(); stopStream && stopStream(); disposers.forEach((d) => d()); };
}
