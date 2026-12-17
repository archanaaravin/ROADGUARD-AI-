// Landing experience: animated hero scene, word reveal, mouse parallax, scroll-driven storytelling.
import { icon, ringGauge, animateGauges, $ } from "./ui.js";
import { pointer, observeReveals } from "./motion.js";
import { state } from "./state.js";

let started = false;
let heroRAF = 0;
let active = false;

export function showLanding() {
  active = true;
  if (!started) { build(); started = true; }
  requestAnimationFrame(() => $("#hero").classList.add("ready"));
  if (!heroRAF) heroLoop();
}
export function hideLanding() { active = false; }

function build() {
  // Split the headline into words for the staggered reveal.
  const t = $("#hero-title");
  t.innerHTML = t.textContent.split(" ").map((w, i) => `<span class="w"><span style="transition-delay:${0.08 + i * 0.07}s">${w}</span></span>`).join("");
  buildCompare();
  buildPipeline();
  buildFeatures();
  buildHonest();
  observeReveals(document.getElementById("landing"));
  document.querySelectorAll("#landing [data-scroll]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    document.querySelector(a.getAttribute("href")).scrollIntoView({ behavior: state.reducedMotion ? "auto" : "smooth" });
  }));
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

// ------------------------------------------------------------------------------- hero canvas
const scene = { t: 0, last: performance.now(), camXs: -1.5 };
const CYCLE = 14;

function heroLoop() {
  const cv = document.getElementById("hero-canvas");
  const ctx = cv.getContext("2d");
  const trails = { ped: [], sc: [], car: [] };
  const frame = (now) => {
    heroRAF = requestAnimationFrame(frame);
    if (!active || document.hidden) { scene.last = now; return; }
    const dpr = Math.min(2, devicePixelRatio || 1);
    const rect = cv.getBoundingClientRect();
    if (cv.width !== Math.round(rect.width * dpr) || cv.height !== Math.round(rect.height * dpr)) {
      cv.width = Math.round(rect.width * dpr); cv.height = Math.round(rect.height * dpr);
    }
    const W = cv.width, H = cv.height;
    if (scrollY > innerHeight * 1.2) { scene.last = now; return; }
    const dt = Math.min(0.05, (now - scene.last) / 1000);
    scene.last = now;
    scene.t += state.reducedMotion ? 0 : dt;
    const t = scene.t % CYCLE;

    // Mouse parallax: camera slides with the pointer.
    const targetX = -1.5 + (pointer.x / innerWidth - 0.5) * 2.4;
    scene.camXs += (targetX - scene.camXs) * 0.05;
    const hy = H * (0.38 + (pointer.y / innerHeight - 0.5) * 0.03);
    const f = H * 1.25, camH = 2.8, cx = W * 0.7;
    const P = (x, y, z) => (z < 0.5 ? null : [cx + (x - scene.camXs) * f / z, hy + (camH - y) * f / z]);

    ctx.clearRect(0, 0, W, H);
    const sky = ctx.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, "#04070f"); sky.addColorStop(1, "#0a1630");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, hy);
    const ground = ctx.createLinearGradient(0, hy, 0, H);
    ground.addColorStop(0, "#081226"); ground.addColorStop(1, "#04070f");
    ctx.fillStyle = ground; ctx.fillRect(0, hy, W, H - hy);
    // horizon glow
    const hg = ctx.createRadialGradient(cx, hy, 0, cx, hy, W * 0.5);
    hg.addColorStop(0, "rgba(34,211,238,.18)"); hg.addColorStop(1, "rgba(34,211,238,0)");
    ctx.fillStyle = hg; ctx.fillRect(0, 0, W, H);

    // perspective grid (scrolls slowly toward the viewer)
    ctx.lineWidth = dpr;
    for (let x = -40; x <= 40; x += 2.5) {
      const a = P(x, 0, 2), b = P(x, 0, 160);
      if (!a || !b) continue;
      ctx.strokeStyle = Math.abs(x) <= 7 ? "rgba(56,189,248,.0)" : "rgba(56,189,248,.12)";
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    const off = (scene.t * 3) % 5;
    for (let z = 3 + (5 - off); z < 160; z += 5) {
      const a = P(-40, 0, z), b = P(40, 0, z);
      ctx.strokeStyle = `rgba(56,189,248,${0.10 * Math.max(0, 1 - z / 120)})`;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    // road surface + edges
    const quad = (pts, fill) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
    quad([P(-7, 0, 1.5), P(7, 0, 1.5), P(7, 0, 160), P(-7, 0, 160)], "rgba(20,32,58,.9)");
    for (const ex of [-7, 7]) {
      const a = P(ex, 0, 1.5), b = P(ex, 0, 160);
      const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      g.addColorStop(0, "rgba(34,211,238,.9)"); g.addColorStop(1, "rgba(34,211,238,0)");
      ctx.strokeStyle = g; ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    for (let z = 2; z < 140; z += 6) { // centre dashes
      const a = P(0, 0, z), b = P(0, 0, z + 3);
      ctx.strokeStyle = `rgba(226,232,240,${0.5 * Math.max(0, 1 - z / 120)})`; ctx.lineWidth = Math.max(1, 3 * dpr * 8 / z);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    for (let x = -6.5; x < 6.5; x += 1.2) quad([P(x, 0, 17), P(x + 0.6, 0, 17), P(x + 0.6, 0, 20), P(x, 0, 20)], "rgba(226,232,240,.28)");

    // agents (ground metres)
    const ped = { x: t < 2 ? -9 : Math.min(9, -9 + (t - 2) * 1.4), z: 18.5, vx: t < 2 || t > 2 + 18 / 1.4 ? 0 : 1.4, vz: 0, h: 1.7, w: 0.55 };
    const sc = { x: 3.5, z: 18.5 + 9 * (11.5 - t), vx: 0, vz: -9, h: 1.6, w: 0.8 };
    const car = { x: -3.5, z: 4 + ((t * 11) % 140), vx: 0, vz: 11, h: 1.5, w: 1.9 };
    const kid = { x: -9.2, z: 31, vx: 0, vz: 0, h: 1.2, w: 0.45 };
    const agents = [
      { id: "07", key: "ped", cls: "PEDESTRIAN", conf: 0.91, col: "34,211,238", a: ped },
      { id: "12", key: "sc", cls: "TWO-WHEELER", conf: 0.88, col: "245,165,36", a: sc },
      { id: "03", key: "car", cls: "CAR", conf: 0.93, col: "96,165,250", a: car },
      { id: "09", key: "kid", cls: "PEDESTRIAN", conf: 0.64, col: "34,211,238", a: kid },
    ].filter((g) => g.a.z > 3 && g.a.z < 150).sort((p, q) => q.a.z - p.a.z);

    // predicted conflict between pedestrian and scooter (computed live)
    let conflict = null;
    if (ped.vx > 0 && sc.z > 18.5) {
      const ta = (sc.x - ped.x) / ped.vx, tb = (sc.z - 18.5) / 9;
      if (ta > 0 && tb > 0 && Math.min(ta, tb) < 3.2) conflict = { gap: Math.abs(ta - tb), tc: Math.min(ta, tb) };
    }

    for (const g of agents) {
      const { a } = g;
      const base = P(a.x, 0, a.z), top = P(a.x, a.h, a.z);
      if (!base || !top) continue;
      const hpx = base[1] - top[1];
      const wpx = Math.max(6 * dpr, a.w * f / a.z);
      const tr = trails[g.key] || (trails[g.key] = []);
      if (!tr.length || Math.hypot(tr[tr.length - 1][0] - a.x, tr[tr.length - 1][1] - a.z) > 0.25) tr.push([a.x, a.z]);
      if (tr.length > 26) tr.shift();
      if (Math.abs(a.vx) + Math.abs(a.vz) < 0.01 && g.key === "ped" && t < 1) tr.length = 0;
      // trail
      ctx.lineWidth = 2 * dpr;
      for (let i = 1; i < tr.length; i++) {
        const p0 = P(tr[i - 1][0], 0, tr[i - 1][1]), p1 = P(tr[i][0], 0, tr[i][1]);
        if (!p0 || !p1) continue;
        ctx.strokeStyle = `rgba(${g.col},${(i / tr.length) * 0.8})`;
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      }
      // predicted path (dashed, 2.5 s)
      if (Math.abs(a.vx) + Math.abs(a.vz) > 0.01) {
        const e = P(a.x + a.vx * 2.5, 0, Math.max(1, a.z + a.vz * 2.5));
        if (e) {
          ctx.setLineDash([6 * dpr, 6 * dpr]); ctx.strokeStyle = `rgba(${g.col},.75)`; ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(e[0], e[1]); ctx.stroke(); ctx.setLineDash([]);
        }
      }
      // body glow
      const glow = ctx.createRadialGradient(base[0], base[1] - hpx / 2, 0, base[0], base[1] - hpx / 2, hpx);
      glow.addColorStop(0, `rgba(${g.col},.35)`); glow.addColorStop(1, `rgba(${g.col},0)`);
      ctx.fillStyle = glow; ctx.fillRect(base[0] - hpx, base[1] - hpx * 1.5, hpx * 2, hpx * 2);
      ctx.fillStyle = `rgba(${g.col},.85)`;
      if (g.key === "ped" || g.key === "kid") {
        ctx.beginPath(); ctx.arc(base[0], top[1] + hpx * 0.1, hpx * 0.09, 0, 7); ctx.fill();
        ctx.fillRect(base[0] - wpx * 0.25, top[1] + hpx * 0.2, wpx * 0.5, hpx * 0.42);
        ctx.fillRect(base[0] - wpx * 0.2, top[1] + hpx * 0.6, wpx * 0.14, hpx * 0.4);
        ctx.fillRect(base[0] + wpx * 0.06, top[1] + hpx * 0.6, wpx * 0.14, hpx * 0.4);
      } else {
        ctx.fillRect(base[0] - wpx / 2, base[1] - hpx * 0.75, wpx, hpx * 0.75);
        ctx.fillStyle = "rgba(255,255,255,.75)";
        ctx.fillRect(base[0] - wpx * 0.4, base[1] - hpx * 0.25, wpx * 0.18, Math.max(2, hpx * 0.06));
        ctx.fillRect(base[0] + wpx * 0.22, base[1] - hpx * 0.25, wpx * 0.18, Math.max(2, hpx * 0.06));
      }
      // tracking box with corner brackets
      const bx = base[0] - wpx / 2 - 4 * dpr, by = top[1] - 4 * dpr, bw = wpx + 8 * dpr, bh = hpx + 8 * dpr;
      const c = Math.min(bw, bh) * 0.25;
      ctx.strokeStyle = `rgba(${g.col},.95)`; ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]].forEach(([x, y, sx, sy]) => {
        ctx.moveTo(x + sx * c, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * c);
      });
      ctx.stroke();
      if (a.z < 70) {
        const fs = Math.max(9, Math.min(13, 200 / a.z)) * dpr;
        ctx.font = `500 ${fs}px "JetBrains Mono", monospace`;
        const label = `#${g.id} ${g.cls} ${g.conf.toFixed(2)}`;
        const tw = ctx.measureText(label).width + 10 * dpr;
        ctx.fillStyle = "rgba(5,10,20,.75)"; ctx.fillRect(bx, by - fs - 8 * dpr, tw, fs + 6 * dpr);
        ctx.fillStyle = `rgb(${g.col})`; ctx.fillText(label, bx + 5 * dpr, by - 6 * dpr);
      }
    }

    if (conflict) {
      const cp = P(3.5, 0, 18.5);
      const k = (performance.now() / 900) % 1;
      const hot = conflict.gap < 1.5;
      const col = hot ? "244,63,94" : "245,165,36";
      for (const ph of [k, (k + 0.5) % 1]) {
        ctx.strokeStyle = `rgba(${col},${(1 - ph) * 0.9})`; ctx.lineWidth = 2 * dpr;
        ctx.beginPath(); ctx.ellipse(cp[0], cp[1], 14 * dpr + ph * 46 * dpr, (14 * dpr + ph * 46 * dpr) * 0.35, 0, 0, 7); ctx.stroke();
      }
      ctx.font = `500 ${12 * dpr}px "JetBrains Mono", monospace`;
      const lbl = `${hot ? "POTENTIAL CONFLICT" : "MONITORING"} · arrival gap ${conflict.gap.toFixed(2)} s · in ${conflict.tc.toFixed(1)} s`;
      const tw = ctx.measureText(lbl).width + 16 * dpr;
      ctx.fillStyle = `rgba(${col},.16)`; ctx.strokeStyle = `rgba(${col},.8)`;
      ctx.fillRect(cp[0] - tw / 2, cp[1] + 22 * dpr, tw, 24 * dpr); ctx.strokeRect(cp[0] - tw / 2, cp[1] + 22 * dpr, tw, 24 * dpr);
      ctx.fillStyle = "#fff"; ctx.fillText(lbl, cp[0] - tw / 2 + 8 * dpr, cp[1] + 38 * dpr);
    }

    // scan line
    const sy = ((scene.t * 0.22) % 1) * H;
    const sg = ctx.createLinearGradient(0, sy - 60 * dpr, 0, sy);
    sg.addColorStop(0, "rgba(34,211,238,0)"); sg.addColorStop(1, "rgba(34,211,238,.08)");
    ctx.fillStyle = sg; ctx.fillRect(0, sy - 60 * dpr, W, 60 * dpr);
    ctx.fillStyle = "rgba(34,211,238,.35)"; ctx.fillRect(0, sy, W, dpr);
    // HUD frame text
    ctx.font = `500 ${11 * dpr}px "JetBrains Mono", monospace`;
    ctx.fillStyle = "rgba(159,176,204,.55)";
    ctx.fillText(`CAM-01 · ${new Date().toLocaleTimeString()} · ${(15).toFixed(1)} FPS ANALYSIS · SIMULATED VISUAL`, W - 470 * dpr, H - 24 * dpr);
  };
  heroRAF = requestAnimationFrame(frame);
}

// ------------------------------------------------------------------------------- problem compare
function sceneSVG(withReasoning) {
  const reasoning = withReasoning ? `
    <path class="draw-path" pathLength="1" d="M60 312 C 120 300, 170 292, 228 282" stroke="#22d3ee" stroke-width="3" fill="none"/>
    <path class="draw-path" pathLength="1" d="M228 282 L 330 266" stroke="#22d3ee" stroke-width="2" stroke-dasharray=".02 .02" fill="none" opacity=".9"/>
    <path class="draw-path" pathLength="1" d="M560 210 C 480 232, 430 248, 390 258" stroke="#f5a524" stroke-width="3" fill="none"/>
    <path class="draw-path" pathLength="1" d="M390 258 L 320 274" stroke="#f5a524" stroke-width="2" stroke-dasharray=".02 .02" fill="none"/>
    <g class="cmp-ring" opacity="0"><circle cx="326" cy="268" r="14" fill="none" stroke="#f43f5e" stroke-width="2"/><circle cx="326" cy="268" r="28" fill="none" stroke="#f43f5e" stroke-width="1" opacity=".5"/>
    <rect x="262" y="300" width="132" height="26" rx="6" fill="rgba(244,63,94,.15)" stroke="#f43f5e"/><text x="328" y="318" fill="#fff" font-family="JetBrains Mono" font-size="12" text-anchor="middle">PET 0.6 s · HIGH</text></g>` : "";
  return `<svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice">
    <defs><linearGradient id="rd${withReasoning}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1529"/><stop offset="1" stop-color="#060b16"/></linearGradient></defs>
    <rect width="640" height="400" fill="url(#rd${withReasoning})"/>
    <polygon points="0,330 640,170 640,250 0,400" fill="#111c33"/>
    <polygon points="0,250 640,120 640,170 0,330" fill="#0d1628" opacity=".9"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<polygon points="${300 + i * 9},${270 - i * 9 + 40} ${318 + i * 9},${266 - i * 9 + 40} ${344 + i * 9},${330 - i * 9} ${326 + i * 9},${334 - i * 9}" fill="rgba(226,232,240,.13)"/>`).join("")}
    <rect x="206" y="232" width="30" height="64" fill="none" stroke="#22d3ee" stroke-width="2"/><text x="206" y="226" fill="#22d3ee" font-family="JetBrains Mono" font-size="11">person 0.91</text>
    <rect x="216" y="244" width="10" height="44" rx="4" fill="#22d3ee" opacity=".7"/>
    <rect x="372" y="218" width="58" height="52" fill="none" stroke="#f5a524" stroke-width="2"/><text x="372" y="212" fill="#f5a524" font-family="JetBrains Mono" font-size="11">motorcycle 0.88</text>
    <rect x="380" y="236" width="42" height="26" rx="6" fill="#f5a524" opacity=".7"/>
    ${reasoning}</svg>`;
}
function buildCompare() {
  $("#cmp-left").innerHTML = sceneSVG(false);
  $("#cmp-right").innerHTML = sceneSVG(true);
}

// ------------------------------------------------------------------------------- pipeline
const STEPS = [
  ["film", "Video", "Uploads, recorded footage or synthetic scenes", "Ingestion", "Videos are validated (type, size), sampled at ~15 FPS and transcoded to a browser-playable preview. Processing stays on your machine."],
  ["scan", "Detection", "YOLO11n, COCO classes", "Object detection", "A lightweight YOLO11n model finds pedestrians, two-wheelers, cars, buses and trucks. Riders sitting on a two-wheeler are not counted as pedestrians."],
  ["track", "Tracking", "ByteTrack IDs, track-loss handling", "Multi-object tracking", "ByteTrack keeps a stable ID per road user. When the detector misses someone, the track coasts for up to 1 s instead of disappearing."],
  ["route", "Movement", "Foot point, least-squares velocity", "Movement estimation", "Ground-contact points and a least-squares velocity fit give smoothed direction and speed, in pixels/s and body-heights/s, never fake metres."],
  ["walk", "Movement state", "Zones + velocity + uncertainty", "Pedestrian movement state", "Observable movement is labelled (approaching crossing, stationary, changing direction...) with a confidence and an explicit “uncertain” output."],
  ["target", "Conflict", "Projected crossing, CPA, PET", "Conflict analysis", "Paths are projected 3 s ahead. A pair is a candidate only if paths cross with a small arrival gap, or users close in; afterwards the observed PET is measured."],
  ["gauge", "Risk", "Severity · confidence · reliability", "Risk assessment", "A documented weighted model scores severity, while detection confidence and tracking reliability are kept separate. Weak evidence becomes “uncertain”."],
  ["brain", "Explanation", "Grounded, EN · தமிழ் · हिन्दी", "Explainable alert", "Every alert is explained from the engine's actual numbers: factors, evidence frames, confidence and limitations, in three languages."],
];
function buildPipeline() {
  const track = $("#pipe-track");
  STEPS.forEach(([ic, t, d], i) => {
    track.insertAdjacentHTML("beforeend", `<div class="pipe-node" data-i="${i}"><div class="orb">${icon(ic)}</div><h4>${t}</h4><p>${d}</p></div>`);
  });
}

function onScroll() {
  const y = scrollY;
  $("#l-nav").classList.toggle("scrolled", y > 30);
  const cue = $("#scroll-cue");
  if (cue) cue.style.opacity = Math.max(0, 1 - y / 200);
  const hc = $("#hero-content");
  if (hc && !state.reducedMotion) {
    const k = Math.min(1, y / innerHeight);
    hc.style.transform = `translateY(${k * -80}px)`;
    hc.style.opacity = 1 - k * 1.1;
    $("#hero-canvas").style.transform = `scale(${1 + k * 0.08})`;
    document.querySelectorAll("#hero-chips .hud-chip").forEach((c) => {
      const d = Number(c.dataset.depth || 10);
      c.style.transform = `translate(${(pointer.x / innerWidth - 0.5) * -d}px, ${(pointer.y / innerHeight - 0.5) * -d - k * d * 4}px)`;
    });
  }
  // compare: draw reasoning paths as the section scrolls through
  const cmp = $("#compare");
  if (cmp) {
    const r = cmp.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight - r.top) / (innerHeight * 0.9)));
    cmp.querySelectorAll(".draw-path").forEach((path, i) => path.style.strokeDashoffset = String(Math.max(0, 1 - Math.max(0, p * 1.6 - i * 0.12))));
    const ring = cmp.querySelector(".cmp-ring");
    if (ring) ring.setAttribute("opacity", p > 0.85 ? "1" : "0");
  }
  // pipeline: sticky progress
  const sec = $("#pipeline");
  if (sec) {
    const r = sec.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, -r.top / (r.height - innerHeight)));
    $("#pipe-fill").style.setProperty("--p", p.toFixed(3));
    const idx = Math.min(STEPS.length - 1, Math.floor(p * STEPS.length * 0.999));
    document.querySelectorAll(".pipe-node").forEach((n, i) => n.classList.toggle("on", i <= idx));
    const st = STEPS[idx];
    if ($("#pipe-k").textContent !== `${String(idx + 1).padStart(2, "0")} · ${st[3]}`) {
      $("#pipe-k").textContent = `${String(idx + 1).padStart(2, "0")} · ${st[3]}`;
      $("#pipe-p").textContent = st[4];
    }
  }
}
addEventListener("mousemove", () => { if (active) onScroll(); }, { passive: true });

// ------------------------------------------------------------------------------- features + honesty
function buildFeatures() {
  const F = [
    ["nearmiss", "Near-miss detection", "CRITICAL", "Detects, tracks and measures interactions. Only persistent, converging paths with a small time gap become events; observed PET decides “potential near miss”.", "#/near-miss"],
    ["explain", "Explainable AI", "CRITICAL", "Every alert lists its contributing factors, evidence frame, detection confidence, tracking reliability and limitations, all generated from the risk engine itself.", "#/explain"],
    ["walk", "Pedestrian movement states", "HIGH", "Movement history plus road and crossing zones give estimated states with confidence, and an honest “uncertain” when evidence is thin.", "#/pedestrians"],
    ["sim", "What-If Safety Simulator", "HIGH", "Change speed, visibility, parked vans, direction or crossing use. A documented kinematic model recomputes PET and risk and explains the change.", "#/simulator"],
    ["chat", "Multilingual safety assistant", "HIGH", "Ask in English, தமிழ் or हिन्दी. Answers come from stored events and tracks, and it says so when data is missing. An optional LLM only rephrases, with a numbers guard.", "#/assistant"],
  ];
  $("#feature-grid").innerHTML = F.map(([ic, t, pr, d, href]) => `
    <a class="card spot tilt feature" href="${href}">
      <div class="row"><div class="fi">${icon(ic)}</div><span class="prio">PRIORITY · ${pr}</span></div>
      <h3>${t}</h3><p>${d}</p><span class="go">Open module ${icon("arrow")}</span></a>`).join("");
}

function buildHonest() {
  $("#honest-gauges").innerHTML = [
    [0.82, "#f43f5e", "Severity", "How dangerous, if measured right"],
    [0.41, "#f5a524", "Confidence", "Detector · tracking · persistence"],
    [0.58, "#a5b4fc", "Tracking reliability", "Share of frames actually seen"],
  ].map(([v, c, l, s]) => `<div class="card gauge-card reveal">${ringGauge(v, { color: c, size: 110 })}<h4>${l}</h4><p>${s}</p></div>`).join("") +
    `<div class="tiny dim" style="grid-column:1/-1">Illustration. With confidence below 0.45 this example would be shown as <b>Uncertain</b>, not as a high-risk prediction.</div>`;
  const io = new IntersectionObserver((en) => en.forEach((e) => { if (e.isIntersecting) { animateGauges(e.target); io.disconnect(); } }), { threshold: 0.4 });
  io.observe($("#honest-gauges"));
  const L = [
    ["Monocular video", "cannot measure metres without calibration. Distances are image-plane approximations; time-based measures (PET) are used first."],
    ["Occluded users", "may be missed. Tracks coast for 1 s and reliability drops, which lowers confidence."],
    ["Intent", "cannot be known. Pedestrian outputs are estimated movement states, never intentions."],
    ["Projections", "assume constant velocity for a few seconds; real people slow down and turn."],
    ["Near-miss labels", "are algorithmic. A human reviewer can confirm or dismiss each event."],
    ["What-if results", "are hypothetical outputs of a documented kinematic model, not traffic physics."],
  ];
  $("#limits").innerHTML = L.map(([b, t], i) => `<div class="limit"><span class="n">0${i + 1}</span><span><b>${b}</b> ${t}</span></div>`).join("");
}
