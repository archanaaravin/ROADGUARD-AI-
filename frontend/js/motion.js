// Motion system: custom cursor, magnetic buttons, spotlight + tilt cards, scroll reveal,
// scroll progress and an ambient particle field that reacts to the mouse.
// Everything degrades gracefully: touch devices and prefers-reduced-motion get static UI.
import { state } from "./state.js";

const fine = window.matchMedia("(pointer: fine)").matches;
const mouse = { x: innerWidth / 2, y: innerHeight / 2, active: false };
export const pointer = mouse;

// ------------------------------------------------------------------ cursor
function initCursor() {
  if (!fine || state.reducedMotion) {
    document.getElementById("cursor-dot").remove();
    document.getElementById("cursor-ring").remove();
    return;
  }
  document.body.classList.add("has-cursor");
  const dot = document.getElementById("cursor-dot");
  const ring = document.getElementById("cursor-ring");
  let rx = mouse.x, ry = mouse.y;
  const interactive = "a, button, select, input, textarea, label, .ev-item, .vid, .chip, .tl-ev, [data-hover], canvas.overlay, .feature";
  addEventListener("mousemove", (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true;
    dot.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    document.body.classList.toggle("cursor-hover", !!e.target.closest?.(interactive));
  }, { passive: true });
  addEventListener("mousedown", () => document.body.classList.add("cursor-down"));
  addEventListener("mouseup", () => document.body.classList.remove("cursor-down"));
  document.addEventListener("mouseleave", () => document.body.classList.add("cursor-hidden"));
  document.addEventListener("mouseenter", () => document.body.classList.remove("cursor-hidden"));
  const loop = () => {
    rx += (mouse.x - rx) * 0.18;
    ry += (mouse.y - ry) * 0.18;
    ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    requestAnimationFrame(loop);
  };
  loop();
}

// ------------------------------------------------------------------ ambient light follows the mouse
function initAmbient() {
  let tx = 0, ty = 0, raf = 0;
  addEventListener("mousemove", (e) => {
    tx = e.clientX; ty = e.clientY;
    if (!raf) raf = requestAnimationFrame(() => {
      document.documentElement.style.setProperty("--mx", tx + "px");
      document.documentElement.style.setProperty("--my", ty + "px");
      raf = 0;
    });
  }, { passive: true });
}

// ------------------------------------------------------------------ magnetic, spotlight, tilt (delegated)
function initHoverEffects() {
  if (!fine) return;
  document.addEventListener("mousemove", (e) => {
    const card = e.target.closest?.(".card.spot");
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--sx", `${e.clientX - r.left}px`);
      card.style.setProperty("--sy", `${e.clientY - r.top}px`);
    }
    if (state.reducedMotion) return;
    const mag = e.target.closest?.(".magnetic");
    document.querySelectorAll(".magnetic.pulled").forEach((m) => {
      if (m !== mag) { m.style.transform = ""; m.classList.remove("pulled"); }
    });
    if (mag) {
      const r = mag.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      mag.style.transform = `translate(${dx * 0.22}px, ${dy * 0.3}px)`;
      mag.classList.add("pulled");
    }
    const tilt = e.target.closest?.(".tilt");
    document.querySelectorAll(".tilt.tilted").forEach((t) => { if (t !== tilt) { t.style.transform = ""; t.classList.remove("tilted"); } });
    if (tilt) {
      const r = tilt.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      tilt.style.transform = `perspective(900px) rotateX(${-py * 7}deg) rotateY(${px * 9}deg) translateZ(0)`;
      tilt.classList.add("tilted");
    }
  }, { passive: true });
}

// ------------------------------------------------------------------ reveal on scroll
let io;
export function observeReveals(root = document) {
  if (!io) {
    io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
  }
  root.querySelectorAll(".reveal:not(.in), .stagger:not(.in)").forEach((n) => io.observe(n));
}

// ------------------------------------------------------------------ scroll progress
function initScrollProgress() {
  const bar = document.getElementById("scroll-progress");
  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
  };
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  update();
}

// ------------------------------------------------------------------ ambient particle field
function initField() {
  const cv = document.getElementById("bg-field");
  const ctx = cv.getContext("2d");
  let W, H, dpr, pts = [];
  const resize = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = cv.width = innerWidth * dpr; H = cv.height = innerHeight * dpr;
    cv.style.width = innerWidth + "px"; cv.style.height = innerHeight + "px";
    const n = Math.round(Math.min(90, (innerWidth * innerHeight) / 18000));
    pts = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.18 * dpr, vy: (Math.random() - 0.5) * 0.18 * dpr }));
  };
  resize();
  addEventListener("resize", resize);
  if (state.reducedMotion) return;
  const R = 140;
  let visible = true;
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; });
  const loop = () => {
    requestAnimationFrame(loop);
    if (!visible) return;
    ctx.clearRect(0, 0, W, H);
    const mx = mouse.x * dpr, my = mouse.y * dpr;
    for (const p of pts) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > W) p.vx *= -1;
      if (p.y < 0 || p.y > H) p.vy *= -1;
      const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy);
      if (d < R * dpr && d > 0.1) { p.x += (dx / d) * 0.6; p.y += (dy / d) * 0.6; }
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const dm = Math.hypot(a.x - mx, a.y - my);
      const near = Math.max(0, 1 - dm / (260 * dpr));
      ctx.fillStyle = `rgba(103,232,249,${0.18 + near * 0.6})`;
      ctx.fillRect(a.x - dpr, a.y - dpr, 2 * dpr, 2 * dpr);
      for (let j = i + 1; j < pts.length; j++) {
        const b = pts[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 120 * dpr) {
          const alpha = (1 - d / (120 * dpr)) * (0.05 + near * 0.25);
          ctx.strokeStyle = `rgba(56,189,248,${alpha})`;
          ctx.lineWidth = dpr * 0.7;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
  };
  loop();
}

export function initMotion() {
  initCursor();
  initAmbient();
  initHoverEffects();
  initScrollProgress();
  initField();
  observeReveals();
}
