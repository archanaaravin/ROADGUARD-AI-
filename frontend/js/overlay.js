// Video overlay renderer: draws analysis results on top of the preview video, frame-synchronised.
import { CAT_COLOR, STATE_LABEL, STATE_COLOR, LEVEL_COLOR } from "./ui.js";

export class Overlay {
  constructor(video, canvas, { session, tracks = [], events = [], onSelect, layers } = {}) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.session = session;
    this.events = events;
    this.onSelect = onSelect;
    this.selected = null;
    this.focus = null; // array of track ids to emphasise
    this.layers = Object.assign({ boxes: true, ids: true, trails: true, velocity: true, projection: true, states: true, zones: true, events: true }, layers || {});
    this.setTracks(tracks);
    this._loop = this._loop.bind(this);
    this.alive = true;
    const redraw = () => this.draw();
    ["seeked", "loadeddata", "pause", "timeupdate"].forEach((e) => video.addEventListener(e, redraw));
    video.addEventListener("play", () => requestAnimationFrame(this._loop));
    this._ro = new ResizeObserver(redraw);
    this._ro.observe(video);
    canvas.addEventListener("click", (e) => this._click(e));
  }

  destroy() { this.alive = false; this._ro.disconnect(); }

  setTracks(tracks) {
    this.tracks = new Map();
    this.byFrame = new Map();
    for (const t of tracks) {
      this.tracks.set(t.track_id, t);
      (t.points || []).forEach((p, i) => {
        if (!this.byFrame.has(p[0])) this.byFrame.set(p[0], []);
        this.byFrame.get(p[0]).push([t.track_id, i]);
      });
    }
    this.draw();
  }

  get fps() { return this.session?.fps || 15; }
  frameAt(time) { return Math.round(time * this.fps); }

  _loop() {
    if (!this.alive) return;
    this.draw();
    if (!this.video.paused && !this.video.ended) requestAnimationFrame(this._loop);
  }

  _fit() {
    const r = this.video.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.k = w / (this.session?.width || 1);
    this.dpr = dpr;
  }

  state(track, frame) {
    const st = track.states || [];
    let cur = null;
    for (const s of st) { if (s[0] <= frame) cur = s; else break; }
    return cur;
  }

  velocity(track, idx) {
    const pts = track.points;
    const p = pts[idx];
    let j = idx;
    while (j > 0 && p[1] - pts[j - 1][1] <= 0.6) j--;
    if (j === idx) return null;
    const q = pts[j];
    const dt = p[1] - q[1];
    if (dt <= 0) return null;
    return [((p[2] + p[4]) / 2 - (q[2] + q[4]) / 2) / dt, (p[5] - q[5]) / dt];
  }

  draw() {
    if (!this.session) return;
    this._fit();
    const { ctx, k, dpr } = this;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    const f = this.frameAt(this.video.currentTime || 0);
    const t = f / this.fps;

    if (this.layers.zones && this.session.zones) {
      const zw = this.session.width * k, zh = this.session.height * k;
      for (const [key, fill, stroke] of [["road", "rgba(59,130,246,.10)", "rgba(96,165,250,.55)"], ["crossing", "rgba(245,165,36,.12)", "rgba(245,165,36,.8)"]]) {
        for (const poly of this.session.zones[key] || []) {
          ctx.beginPath();
          poly.forEach(([x, y], i) => (i ? ctx.lineTo(x * zw, y * zh) : ctx.moveTo(x * zw, y * zh)));
          ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
          ctx.setLineDash([6 * dpr, 5 * dpr]); ctx.strokeStyle = stroke; ctx.lineWidth = 1.2 * dpr; ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }

    // events active now
    if (this.layers.events) {
      for (const ev of this.events) {
        if (f < ev.frame_start - 3 || f > ev.frame_end + Math.round(this.fps * 1.2)) continue;
        if (this.focus && !(this.focus.includes(ev.track_a) && this.focus.includes(ev.track_b))) continue;
        const cp = ev.metrics?.observed_crossing_point || ev.metrics?.predicted_conflict_point;
        if (!cp) continue;
        const x = cp[0] * k, y = cp[1] * k;
        const ph = (performance.now() / 900) % 1;
        const col = LEVEL_COLOR[ev.risk_level] || "#f43f5e";
        for (const p of [ph, (ph + 0.5) % 1]) {
          ctx.strokeStyle = hexA(col, 1 - p); ctx.lineWidth = 2 * dpr;
          ctx.beginPath(); ctx.ellipse(x, y, (10 + p * 36) * dpr, (10 + p * 36) * dpr * 0.45, 0, 0, 7); ctx.stroke();
        }
        label(ctx, `${ev.code || "EVENT"} · ${ev.kind === "potential_near_miss" ? "POTENTIAL NEAR MISS" : "POTENTIAL CONFLICT"}`, x + 16 * dpr, y + 26 * dpr, col, dpr, 11);
      }
    }

    const here = this.byFrame.get(f) || [];
    for (const [tid, idx] of here) {
      const tr = this.tracks.get(tid);
      const p = tr.points[idx];
      const dim = this.focus && !this.focus.includes(tid);
      const col = CAT_COLOR[tr.category] || "#e2e8f0";
      ctx.globalAlpha = dim ? 0.22 : 1;
      const x1 = p[2] * k, y1 = p[3] * k, x2 = p[4] * k, y2 = p[5] * k;
      const footX = (x1 + x2) / 2, footY = y2;
      const sel = this.selected === tid;

      if (this.layers.trails) {
        ctx.lineWidth = (sel ? 3 : 2) * dpr;
        let j = idx;
        const pts = [];
        while (j >= 0 && p[1] - tr.points[j][1] <= 2.5) { const q = tr.points[j]; pts.push([((q[2] + q[4]) / 2) * k, q[5] * k]); j--; }
        for (let i = pts.length - 1; i > 0; i--) {
          ctx.strokeStyle = hexA(col, 0.85 * (1 - i / pts.length));
          ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i - 1][0], pts[i - 1][1]); ctx.stroke();
        }
      }
      const v = this.velocity(tr, idx);
      if (v && (this.layers.velocity || this.layers.projection)) {
        const speed = Math.hypot(v[0], v[1]);
        if (speed * k > 6 * dpr) {
          if (this.layers.projection) {
            ctx.setLineDash([5 * dpr, 6 * dpr]); ctx.strokeStyle = hexA(col, 0.7); ctx.lineWidth = 1.5 * dpr;
            ctx.beginPath(); ctx.moveTo(footX, footY); ctx.lineTo(footX + v[0] * 2.0 * k, footY + v[1] * 2.0 * k); ctx.stroke(); ctx.setLineDash([]);
          }
          if (this.layers.velocity) arrow(ctx, footX, footY, footX + v[0] * 0.5 * k, footY + v[1] * 0.5 * k, col, 2.2 * dpr);
        }
      }
      if (this.layers.boxes) {
        ctx.strokeStyle = col; ctx.lineWidth = (sel ? 3 : 1.8) * dpr;
        if (!p[7]) ctx.setLineDash([5 * dpr, 4 * dpr]);
        if (sel) { ctx.shadowColor = col; ctx.shadowBlur = 16 * dpr; }
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
        ctx.setLineDash([]); ctx.shadowBlur = 0;
        const c = Math.min(10 * dpr, (x2 - x1) / 3);
        ctx.lineWidth = 3 * dpr;
        ctx.beginPath();
        [[x1, y1, 1, 1], [x2, y1, -1, 1], [x1, y2, 1, -1], [x2, y2, -1, -1]].forEach(([x, y, sx, sy]) => { ctx.moveTo(x + sx * c, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * c); });
        ctx.stroke();
      }
      if (this.layers.ids) {
        const name = { pedestrian: "PED", two_wheeler: "2W", bicycle: "CYC", car: "CAR", bus: "BUS", truck: "TRK" }[tr.category] || tr.category;
        label(ctx, `#${tid} ${name}${p[7] ? " " + p[6].toFixed(2) : " · lost"}`, x1, y1 - 4 * dpr, col, dpr, 11, true);
      }
      if (this.layers.states && tr.category === "pedestrian") {
        const s = this.state(tr, f);
        if (s) {
          const txt = `${STATE_LABEL[s[1]] || s[1]} ${Math.round((s[2] || 0) * 100)}%`;
          label(ctx, txt, x1, y2 + 16 * dpr, STATE_COLOR[s[1]], dpr, 10.5);
          if (s[5] && this.layers.projection) arrow(ctx, footX, footY, footX + s[5][0] * 34 * dpr, footY + s[5][1] * 34 * dpr, "#ffffff", 1.6 * dpr);
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.font = `500 ${10.5 * dpr}px "JetBrains Mono", "Noto Sans Tamil", "Noto Sans Devanagari", monospace`;
    const info = `FRAME ${f} · t=${t.toFixed(2)}s · ${here.length} tracked`;
    const iw = ctx.measureText(info).width + 12 * dpr;
    ctx.fillStyle = "rgba(23,22,15,.72)"; ctx.fillRect(W - iw - 8 * dpr, 8 * dpr, iw, 20 * dpr);
    ctx.fillStyle = "rgba(226,232,240,.85)";
    ctx.fillText(info, W - iw - 2 * dpr, 22 * dpr);
  }

  _click(e) {
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * (this.canvas.width / r.width) / this.k;
    const y = (e.clientY - r.top) * (this.canvas.height / r.height) / this.k;
    const f = this.frameAt(this.video.currentTime || 0);
    let hit = null, best = Infinity;
    for (const [tid, idx] of this.byFrame.get(f) || []) {
      const p = this.tracks.get(tid).points[idx];
      if (x >= p[2] && x <= p[4] && y >= p[3] && y <= p[5]) {
        const area = (p[4] - p[2]) * (p[5] - p[3]);
        if (area < best) { best = area; hit = tid; }
      }
    }
    this.selected = hit;
    this.draw();
    this.onSelect && this.onSelect(hit, f);
  }
}

function hexA(hex, a) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}
function arrow(ctx, x0, y0, x1, y1, col, w) {
  const a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 2) return;
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  const s = Math.min(10, L * 0.4) * (w / 2);
  ctx.beginPath(); ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - s * Math.cos(a - 0.45), y1 - s * Math.sin(a - 0.45));
  ctx.lineTo(x1 - s * Math.cos(a + 0.45), y1 - s * Math.sin(a + 0.45));
  ctx.closePath(); ctx.fill();
}
function label(ctx, text, x, y, col, dpr, size = 11, filled = false) {
  ctx.font = `500 ${size * dpr}px "JetBrains Mono", "Noto Sans Tamil", "Noto Sans Devanagari", monospace`;
  const w = ctx.measureText(text).width + 8 * dpr, h = (size + 6) * dpr;
  ctx.fillStyle = filled ? hexA(col, 0.9) : "rgba(5,10,20,.78)";
  ctx.fillRect(x, y - h + 3 * dpr, w, h);
  ctx.fillStyle = filled ? "#04101a" : col;
  ctx.fillText(text, x + 4 * dpr, y - 2 * dpr);
}
export { hexA };
