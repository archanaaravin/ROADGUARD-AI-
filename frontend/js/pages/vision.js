// Screen 2 — AI Road Vision: sources, zone editor, analysis jobs, synchronised overlay player, object inspector.
import { api } from "../api.js";
import { state, setSession } from "../state.js";
import { icon, hud, esc, fmt, toast, emptyState, CAT, CAT_COLOR, STATE_LABEL, LEVEL_COLOR, dirWord, rangeFill } from "../ui.js";
import { Overlay } from "../overlay.js";

export async function render(view, { params, navigate, refreshSessions }) {
  let videos = await api.get("/api/videos");
  const sessions = await api.get("/api/sessions?limit=200");
  let videoId = params.video || sessions.find((s) => s.id === (params.session || state.sessionId))?.video_id || videos[0]?.id || null;
  let sessionId = params.session || null;
  let overlay = null, stopStream = null;
  const disposers = [];

  view.innerHTML = `
  <div class="split wide">
    <div class="stack">
      <div class="card spot reveal">
        <div class="card-head"><div class="card-title">${icon("film")} Video sources</div><span class="tiny dim">${(state.system?.allowed_extensions || []).join(" ")}</span></div>
        <label class="drop" id="drop" data-hover>
          ${icon("upload")}<div style="font-weight:600">Drop road footage here</div>
          <div class="small muted">or click to browse · up to ${state.system?.max_upload_mb || 300} MB · processed locally</div>
          <input type="file" id="file" accept="video/*,.mp4,.mov,.avi,.mkv,.webm,.m4v" hidden>
          <div class="meter hidden" id="up-meter" style="width:100%"><i></i></div>
        </label>
        <div class="row" style="margin:12px 0">
          <button class="btn sm" id="gen-syn">${icon("sparkle")} Generate synthetic scenario</button>
          <span class="tiny dim">40 s scripted scene with ground truth</span>
        </div>
        <div class="vid-list" id="vid-list"></div>
      </div>

      <div class="card spot hud reveal" id="setup-card">${hud()}
        <div class="card-head"><div class="card-title">${icon("layers")} Scene zones &amp; analysis</div><span class="tiny dim" id="zone-hint"></span></div>
        <div id="setup"></div>
      </div>
    </div>

    <div class="stack">
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${icon("vision")} Analysis playback</div><div class="row" id="sess-tabs"></div></div>
        <div id="player"></div>
      </div>
      <div class="g2">
        <div class="card spot reveal inspector"><div class="card-head"><div class="card-title">${icon("target")} Object inspector</div><span class="tiny dim">click a box</span></div><div id="inspect">${emptyState("Nothing selected", "Click any tracked box in the video.", "target")}</div></div>
        <div class="card spot reveal"><div class="card-head"><div class="card-title">${icon("track")} Tracked objects</div><span class="tiny dim" id="trk-count"></span></div><div id="trk-list" style="max-height:330px;overflow:auto"></div></div>
      </div>
    </div>
  </div>`;

  // ------------------------------------------------------------------ sources
  const renderVideos = () => {
    view.querySelector("#vid-list").innerHTML = videos.length ? videos.map((v) => `
      <div class="vid ${v.id === videoId ? "sel" : ""}" data-v="${v.id}" data-hover>
        <img src="${v.thumbnail_url}" alt="" loading="lazy">
        <div style="min-width:0"><div class="n">${esc(v.filename)}</div>
          <div class="m">${fmt.n(v.duration_s, 1)} s · ${v.width}×${v.height} · ${v.source === "synthetic" ? "SYNTHETIC" : "UPLOAD"}</div>
          <div class="row" style="gap:6px;margin-top:3px"><span class="tiny dim">${v.sessions} analyses</span>
            <button class="btn sm ghost icon" data-del="${v.id}" title="Delete video and its analyses" style="margin-left:auto;height:22px;width:22px">${icon("trash")}</button></div></div>
      </div>`).join("") : emptyState("No videos yet", "Upload footage or generate the synthetic scenario.", "film");
    view.querySelectorAll("[data-v]").forEach((n) => n.addEventListener("click", (e) => {
      if (e.target.closest("[data-del]")) return;
      videoId = n.dataset.v; sessionId = null; renderVideos(); loadVideo();
    }));
    view.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Delete this video, its analyses and events? This cannot be undone.")) return;
      try { await api.del(`/api/videos/${b.dataset.del}`); videos = videos.filter((v) => v.id !== b.dataset.del); if (videoId === b.dataset.del) videoId = videos[0]?.id || null;
        toast("Video deleted.", "ok"); await refreshSessions(); renderVideos(); loadVideo(); } catch (e) { toast(e.message, "err"); }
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
      toast(`Uploaded ${v.filename}. Draw road and crossing zones, then start the analysis.`, "ok", 6000);
      videos.unshift(v); videoId = v.id; sessionId = null; renderVideos(); loadVideo();
    } catch (e) { toast(e.message, "err", 7000); }
    meter.classList.add("hidden"); meter.firstElementChild.style.width = "0";
  }
  view.querySelector("#gen-syn").addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = `<span class="spinner"></span> Rendering scenario…`;
    try { const v = await api.post("/api/videos/synthetic", { scenario: "demo_mix" }); videos.unshift(v); videoId = v.id; sessionId = null; renderVideos(); loadVideo(); toast("Synthetic scenario ready, with zones pre-drawn.", "ok"); }
    catch (err) { toast(err.message, "err"); }
    b.disabled = false; b.innerHTML = `${icon("sparkle")} Generate synthetic scenario`;
  });

  // ------------------------------------------------------------------ setup: zones + config + start
  let zones = { road: [], crossing: [] }, mode = "road", draft = [];
  function renderSetup(video, running) {
    const box = view.querySelector("#setup");
    if (!video) { box.innerHTML = emptyState("Select a video", "Zones and analysis settings appear here.", "layers"); return; }
    zones = JSON.parse(JSON.stringify(video.zones && (video.zones.road || video.zones.crossing) ? video.zones : { road: [], crossing: [] }));
    zones.road = zones.road || []; zones.crossing = zones.crossing || [];
    draft = [];
    const syn = video.source === "synthetic";
    box.innerHTML = `
      <div class="stage-wrap" id="zone-stage"><img src="${video.thumbnail_url}" alt="First frame"><canvas class="overlay" id="zone-cv"></canvas><span class="tag">ZONE EDITOR · FIRST FRAME</span><div class="scan"></div></div>
      <div class="row" style="margin-top:10px;justify-content:space-between">
        <div class="seg" id="zone-mode"><button data-m="road" class="on">Road</button><button data-m="crossing">Crossing</button></div>
        <div class="row" style="gap:6px"><button class="btn sm" id="z-close">Close polygon</button><button class="btn sm ghost" id="z-undo">Undo</button><button class="btn sm ghost" id="z-clear">Clear</button><button class="btn sm" id="z-save">${icon("check")} Save zones</button></div>
      </div>
      <p class="tiny dim" style="margin-top:8px">Click to add points, then Close polygon. Zones give context: pedestrians who stay off the road are not paired with traffic, and movement states such as “approaching crossing” become possible. Without zones the analysis still runs, with a stated limitation.</p>
      <div style="display:grid;gap:12px;margin-top:14px">
        <div class="field"><label>Analysis rate <output id="o-fps">15 fps</output></label><input type="range" id="c-fps" min="5" max="25" step="1" value="15"></div>
        ${syn ? `<div class="notice">${icon("info")}<div>Synthetic scenario: detections come from a <b>simulated detector</b> (box noise, misses, occlusion, false positives) and go through the same tracker, risk and event logic. Results include precision/recall against ground truth.</div></div>` :
          `<div class="field"><label>Detection confidence threshold <output id="o-conf">0.30</output></label><input type="range" id="c-conf" min="0.15" max="0.7" step="0.05" value="0.30"></div>`}
        <label class="switch"><input type="checkbox" id="c-blur"> Blur pedestrians' heads in the stored preview (privacy)</label>
        <div class="row"><button class="btn primary" id="start" ${running ? "disabled" : ""}>${icon("play")} Start analysis</button>
          <span class="tiny dim">${syn ? "Simulated detector" : state.system?.yolo_installed ? "YOLO11n + ByteTrack on CPU" : "YOLO not installed: use a synthetic scenario"}</span></div>
        <div id="job" class="hidden"><div class="row" style="justify-content:space-between"><span class="small" id="job-msg">Queued</span><button class="btn sm ghost danger" id="cancel">Cancel</button></div><div class="meter" style="margin-top:8px"><i id="job-bar"></i></div></div>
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
      for (const [key, fill, stroke] of [["road", "rgba(59,130,246,.18)", "#60a5fa"], ["crossing", "rgba(245,165,36,.22)", "#f5a524"]]) {
        for (const poly of zones[key]) {
          c.beginPath(); poly.forEach(([x, y], i) => (i ? c.lineTo(x * W, y * H) : c.moveTo(x * W, y * H))); c.closePath();
          c.fillStyle = fill; c.fill(); c.strokeStyle = stroke; c.lineWidth = 2 * d; c.stroke();
        }
      }
      if (draft.length) {
        c.strokeStyle = mode === "road" ? "#93c5fd" : "#fcd34d"; c.lineWidth = 2 * d; c.setLineDash([6 * d, 5 * d]);
        c.beginPath(); draft.forEach(([x, y], i) => (i ? c.lineTo(x * W, y * H) : c.moveTo(x * W, y * H))); c.stroke(); c.setLineDash([]);
        draft.forEach(([x, y]) => { c.fillStyle = "#fff"; c.beginPath(); c.arc(x * W, y * H, 4 * d, 0, 7); c.fill(); });
      }
      view.querySelector("#zone-hint").textContent = `${zones.road.length} road · ${zones.crossing.length} crossing`;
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
      if (draft.length < 3) return toast("A zone needs at least 3 points.", "err");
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
      try { const v = await api.put(`/api/videos/${video.id}/zones`, zones); Object.assign(video, v); toast("Zones saved.", "ok"); } catch (e) { toast(e.message, "err"); }
    });
    box.querySelector("#start").addEventListener("click", async () => {
      if (draft.length >= 3) closePoly();
      const cfg = { analysis_fps: Number(fps.value), blur_heads: box.querySelector("#c-blur").checked };
      if (conf) cfg.detection_conf = Number(conf.value);
      try {
        await api.put(`/api/videos/${video.id}/zones`, zones);
        const s = await api.post("/api/sessions", { video_id: video.id, config: cfg, zones });
        toast("Analysis started.", "ok");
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
      msg.textContent = `${(d.status || "").toUpperCase()} · ${d.message || ""}${d.info ? ` · ${d.info.live_tracks} live tracks · ${d.info.events} events` : ""}`;
      bar.style.width = `${Math.round((d.progress || 0) * 100)}%`;
      if (["completed", "failed", "cancelled"].includes(d.status)) {
        view.querySelector("#zone-stage")?.classList.remove("analysing");
        if (d.status === "completed") {
          toast("Analysis complete.", "ok");
          if (!view.isConnected || !view.querySelector("#setup")) return;
          await refreshSessions(id); setSession(id, { silent: true });
          sessionId = id; videos = await api.get("/api/videos"); renderVideos(); loadVideo();
        } else { toast(`Analysis ${d.status}: ${d.message || ""}`, d.status === "failed" ? "err" : "info", 9000); view.querySelector("#start").disabled = false; }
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
    view.querySelector("#sess-tabs").innerHTML = done.slice(0, 4).map((s, i) => `<button class="chip ${s.id === sessionId ? "on" : ""}" data-s="${s.id}">Run ${done.length - i} · ${s.stats?.events ?? 0} ev</button>`).join("");
    view.querySelectorAll("[data-s]").forEach((b) => b.addEventListener("click", () => { sessionId = b.dataset.s; setSession(sessionId, { silent: true }); loadVideo(); }));
    const player = view.querySelector("#player");
    if (!video) { player.innerHTML = emptyState("No video selected", "Upload footage or generate a synthetic scenario to begin.", "vision"); return; }
    if (!sessionId) {
      player.innerHTML = `<div class="stage-wrap"><img src="${video.thumbnail_url}" alt=""><span class="tag">NOT ANALYSED YET</span></div><p class="small muted" style="margin-top:10px">Draw zones (optional) and press <b>Start analysis</b>. Results stream in live.</p>`;
      view.querySelector("#trk-list").innerHTML = ""; return;
    }
    const [sess, tracks, events] = await Promise.all([api.get(`/api/sessions/${sessionId}`), api.get(`/api/sessions/${sessionId}/tracks`), api.get(`/api/events?session_id=${sessionId}`)]);
    const fullEvents = await Promise.all(events.map((e) => api.get(`/api/events/${e.id}`)));
    player.innerHTML = `
      <div class="stage-wrap"><video id="vid" src="${sess.preview_url}" playsinline preload="auto" muted></video><canvas class="overlay" id="ov"></canvas>
        <span class="tag">${esc(sess.detector || "")} · ${fmt.n(sess.fps, 1)} FPS ANALYSED</span></div>
      <div class="controls">
        <button class="btn icon" id="pp" aria-label="Play">${icon("play")}</button>
        <div class="scrub"><input type="range" id="seek" min="0" max="${sess.duration_s}" step="0.01" value="0"><div class="marks" id="marks"></div></div>
        <span class="time" id="tm">0:00.0</span>
        <select id="rate" style="width:84px;height:32px"><option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select>
      </div>
      <div class="layers" id="layers" style="margin-top:10px">${["boxes", "ids", "trails", "velocity", "projection", "states", "zones", "events"].map((l) => `<button class="chip on" data-l="${l}">${l}</button>`).join("")}</div>
      <div class="tiny dim" style="margin-top:8px">${sess.stats?.tracks ?? tracks.length} tracks · ${events.length} events · processed ${sess.frames} frames in ${fmt.n(sess.stats?.elapsed_s, 1)} s (${fmt.n(sess.stats?.processing_fps, 1)} fps, ${fmt.n(sess.stats?.detector_ms_per_frame, 1)} ms/frame detector)</div>`;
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
    view.querySelector("#trk-count").textContent = `${tracks.length} tracks`;
    view.querySelector("#trk-list").innerHTML = `<table class="table"><thead><tr><th>ID</th><th>Class</th><th>Conf</th><th>Reliab.</th><th>Dominant state</th></tr></thead><tbody>
      ${tracks.map((t) => `<tr class="clickable" data-t="${t.track_id}"><td class="num">#${t.track_id}</td><td><span class="dot" style="background:${CAT_COLOR[t.category]}"></span> ${CAT[t.category] || t.category}</td>
        <td class="num">${fmt.pct(t.mean_conf)}</td><td class="num">${fmt.pct(t.reliability)}</td><td class="small muted">${t.dominant_state ? STATE_LABEL[t.dominant_state] : "—"}</td></tr>`).join("")}</tbody></table>`;
    view.querySelectorAll("[data-t]").forEach((r) => r.addEventListener("click", () => {
      const t = tracks.find((x) => x.track_id === Number(r.dataset.t));
      vid.currentTime = t.first_frame / sess.fps + 0.4; overlay.selected = t.track_id; inspect(t.track_id, t.first_frame);
    }));
    if (params.t) vid.currentTime = Number(params.t);

    function inspect(tid, f) {
      const box = view.querySelector("#inspect");
      if (tid === null || tid === undefined) { box.innerHTML = emptyState("Nothing selected", "Click any tracked box in the video.", "target"); return; }
      const t = tracks.find((x) => x.track_id === tid);
      const st = overlay.state(t, f);
      const idx = t.points.findIndex((p) => p[0] === f);
      const v = idx >= 0 ? overlay.velocity(t, idx) : null;
      const p = idx >= 0 ? t.points[idx] : null;
      const bh = p ? p[5] - p[3] : null;
      box.innerHTML = `
        <div class="row" style="margin-bottom:12px"><span class="badge plain" style="color:${CAT_COLOR[t.category]}">${CAT[t.category]}</span><b class="num">#${t.track_id}</b>${p && !p[7] ? `<span class="badge lv-uncertain">coasting · not detected</span>` : ""}</div>
        <dl>
          <dt>Detector confidence (this frame)</dt><dd>${p && p[7] ? fmt.pct(p[6]) : "—"}</dd>
          <dt>Mean confidence</dt><dd>${fmt.pct(t.mean_conf)}</dd>
          <dt>Tracking reliability</dt><dd>${fmt.pct(t.reliability)}</dd>
          <dt>Frames</dt><dd>${t.first_frame}–${t.last_frame} (${t.hits} seen, ${t.misses} coasted)</dd>
          <dt>Image speed</dt><dd>${v ? `${fmt.n(Math.hypot(...v), 0)} px/s` : "—"}</dd>
          <dt>Direction (image)</dt><dd>${v && Math.hypot(...v) > 5 ? dirWord(Math.atan2(v[1], v[0]) * 180 / Math.PI) : "—"}</dd>
          ${t.category === "pedestrian" ? `<dt>Movement state</dt><dd>${st ? `${STATE_LABEL[st[1]]} · ${fmt.pct(st[2])}` : "—"}</dd><dt>Speed (body-heights/s)</dt><dd>${st && st[4] !== null ? fmt.n(st[4], 2) : "—"}</dd>` : ""}
          <dt>Box height</dt><dd>${bh ? `${fmt.n(bh, 0)} px` : "—"}</dd>
        </dl>
        <p class="tiny dim" style="margin-top:10px">Speeds are image-plane values (pixels or body-heights per second), not km/h: a single uncalibrated camera cannot measure metres.</p>
        ${t.category === "pedestrian" ? `<a class="btn sm" style="margin-top:10px" href="#/pedestrians?track=${t.track_id}">Open in Pedestrian Intelligence ${icon("arrow")}</a>` : ""}`;
    }
  }

  renderVideos();
  await loadVideo();
  return () => { overlay && overlay.destroy(); stopStream && stopStream(); disposers.forEach((d) => d()); };
}
