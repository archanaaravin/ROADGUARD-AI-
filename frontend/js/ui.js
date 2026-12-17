// UI helpers: icons, DOM builder, formatting, toasts, badges and lightweight animated SVG charts.
import { state } from "./state.js";

const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="ico">${d}</svg>`;
export const ICONS = {
  logo: `<svg viewBox="0 0 40 40" fill="none"><defs><linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#67e8f9"/><stop offset="1" stop-color="#3b82f6"/></linearGradient></defs><path d="M20 3 6 9v9.5C6 27.6 12.1 34 20 37c7.9-3 14-9.4 14-18.5V9z" fill="#0b1324" stroke="url(#lg1)" stroke-width="2"/><path d="M14 27l6-15 6 15" stroke="url(#lg1)" stroke-width="2.2" stroke-linecap="round"/><path d="M16.4 21h7.2" stroke="#22d3ee" stroke-width="2" stroke-dasharray="2 2"/><circle cx="20" cy="12" r="2" fill="#22d3ee"/></svg>`,
  command: P('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
  vision: P('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2"/>'),
  nearmiss: P('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
  explain: P('<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z"/>'),
  walk: P('<circle cx="13" cy="4" r="2"/><path d="m7 21 3-6 3 2v5M10 15l1-5 4 3 3 1M11 10 7 11l-1 4"/>'),
  sim: P('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'),
  chat: P('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>'),
  chart: P('<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6" rx="1"/><rect x="12" y="8" width="3" height="10" rx="1"/><rect x="17" y="5" width="3" height="13" rx="1"/>'),
  map: P('<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>'),
  upload: P('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>'),
  play: P('<path d="m7 4 13 8-13 8z" fill="currentColor"/>'),
  pause: P('<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>'),
  arrow: P('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  info: P('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>'),
  check: P('<path d="m5 12 5 5L20 7"/>'),
  x: P('<path d="M6 6l12 12M18 6 6 18"/>'),
  mic: P('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>'),
  speaker: P('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>'),
  download: P('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
  refresh: P('<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>'),
  layers: P('<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>'),
  target: P('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
  shield: P('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
  cpu: P('<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v4M15 1v4M9 19v4M15 19v4M1 9h4M1 15h4M19 9h4M19 15h4"/>'),
  route: P('<circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/>'),
  film: P('<rect x="2" y="3" width="20" height="18" rx="2"/><path d="M7 3v18M17 3v18M2 8h5M2 16h5M17 8h5M17 16h5"/>'),
  scan: P('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>'),
  track: P('<path d="M3 17c3-1 4-6 7-7s5 3 8 2 3-4 3-4"/><circle cx="3" cy="17" r="1.5"/><circle cx="21" cy="8" r="1.5"/>'),
  gauge: P('<path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>'),
  sparkle: P('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>'),
  trash: P('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
  menu: P('<path d="M3 6h18M3 12h18M3 18h18"/>'),
  locate: P('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>'),
  globe: P('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  brain: P('<path d="M9 3a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3h0V3zM15 3a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3V3z"/>'),
};
export const icon = (name) => ICONS[name] || "";

export function hydrateIcons(root = document) {
  root.querySelectorAll("[data-ico]").forEach((n) => { n.outerHTML = icon(n.dataset.ico); });
  root.querySelectorAll("[data-brand]").forEach((n, i) => {
    n.innerHTML = `<span class="brand-mark">${ICONS.logo.replaceAll("lg1", "lg" + i)}</span><span>ROADGUARD AI<small>SAFETY INTELLIGENCE</small></span>`;
  });
}

// --------------------------------------------------------------------- DOM
export function h(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const hud = () => '<span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>';

// --------------------------------------------------------------------- formatting
export const fmt = {
  n: (v, d = 0) => (v === null || v === undefined || Number.isNaN(v) ? "—" : Number(v).toFixed(d)),
  pct: (v) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`),
  s: (v, d = 2) => (v === null || v === undefined ? "—" : `${Number(v).toFixed(d)} s`),
  t: (v) => {
    if (v === null || v === undefined || !isFinite(v)) return "0:00.0";
    const m = Math.floor(v / 60);
    return `${m}:${(v - m * 60).toFixed(1).padStart(4, "0")}`;
  },
  date: (iso) => (iso ? new Date(iso).toLocaleString() : "—"),
  bytes: (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`),
};

export const CAT = { pedestrian: "Pedestrian", two_wheeler: "Two-wheeler", bicycle: "Bicycle", car: "Car", bus: "Bus", truck: "Truck" };
export const CAT_COLOR = { pedestrian: "#22d3ee", two_wheeler: "#f5a524", bicycle: "#fbbf24", car: "#60a5fa", bus: "#a78bfa", truck: "#c084fc" };
export const LEVEL_LABEL = { high: "High", medium: "Medium", low: "Low", uncertain: "Uncertain" };
export const LEVEL_COLOR = { high: "#f43f5e", medium: "#f5a524", low: "#22c55e", uncertain: "#a5b4fc" };
export const KIND_LABEL = { potential_near_miss: "Potential near miss", potential_conflict: "Potential conflict" };
export const STATE_LABEL = {
  walking_straight: "Walking straight", approaching_crossing: "Approaching crossing", moving_towards_road: "Moving towards road",
  stationary: "Relatively stationary", changing_direction: "Changing direction", moving_away: "Moving away", uncertain: "Uncertain",
};
export const STATE_COLOR = {
  walking_straight: "#38bdf8", approaching_crossing: "#f5a524", moving_towards_road: "#fb7185", stationary: "#64748b",
  changing_direction: "#c084fc", moving_away: "#22c55e", uncertain: "#334155",
};
export const INTERACTION = { pedestrian_two_wheeler: "Pedestrian ↔ two-wheeler", pedestrian_vehicle: "Pedestrian ↔ vehicle", two_wheeler_vehicle: "Two-wheeler ↔ vehicle" };
export const REVIEW = { unreviewed: "Not reviewed", confirmed: "Confirmed by reviewer", dismissed: "Dismissed by reviewer" };

export const levelBadge = (lv, indicative) =>
  `<span class="badge lv-${lv}" title="${lv === "uncertain" ? "Evidence confidence too low. Indicative severity: " + (indicative || "?") : "Risk level"}">${LEVEL_LABEL[lv] || lv}${lv === "uncertain" && indicative ? ` · ${indicative}?` : ""}</span>`;
export const kindBadge = (k) => `<span class="badge plain ${k === "potential_near_miss" ? "kind-nm" : "kind-pc"}">${KIND_LABEL[k] || k}</span>`;

export function dirWord(deg) {
  if (deg === null || deg === undefined) return "—";
  const words = ["→ right", "↘ right, towards camera", "↓ towards camera", "↙ left, towards camera", "← left", "↖ left, away", "↑ away from camera", "↗ right, away"];
  return words[Math.floor((((deg % 360) + 360) % 360 + 22.5) / 45) % 8];
}

// --------------------------------------------------------------------- toasts
export function toast(message, type = "info", ms = 4200) {
  const box = document.getElementById("toasts");
  const ic = type === "err" ? "x" : type === "ok" ? "check" : "info";
  const el = h(`<div class="toast ${type}"><span style="color:${type === "err" ? "var(--red)" : type === "ok" ? "var(--green)" : "var(--cyan)"}">${icon(ic)}</span><div>${esc(message)}</div></div>`);
  el.querySelector("svg").style.width = "18px";
  box.appendChild(el);
  setTimeout(() => { el.classList.add("leaving"); setTimeout(() => el.remove(), 320); }, ms);
}

export function emptyState(title, body, ic = "info") {
  return `<div class="empty">${icon(ic)}<div style="font-weight:600;color:var(--text)">${esc(title)}</div><div class="small">${body}</div></div>`;
}

// --------------------------------------------------------------------- number animation
export function countUp(el, to, decimals = 0, ms = 1100) {
  if (to === null || to === undefined || Number.isNaN(Number(to))) { el.textContent = "—"; return; }
  if (state.reducedMotion) { el.textContent = Number(to).toFixed(decimals); return; }
  const start = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - start) / ms);
    const e = 1 - Math.pow(1 - k, 4);
    el.textContent = (to * e).toFixed(decimals);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// --------------------------------------------------------------------- charts (SVG)
export function ringGauge(value, { color = "#22d3ee", label = "", size = 104, stroke = 8, text } = {}) {
  const r = (size - stroke) / 2 - 2;
  const c = 2 * Math.PI * r;
  const v = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, value));
  const id = "g" + Math.random().toString(36).slice(2, 8);
  return `<svg viewBox="0 0 ${size} ${size}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".5"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="${stroke}"/>
    <circle class="gauge-arc" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="url(#${id})" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c}" data-target="${c * (1 - v)}" transform="rotate(-90 ${size / 2} ${size / 2})"
      style="transition:stroke-dashoffset 1.3s cubic-bezier(.16,1,.3,1);filter:drop-shadow(0 0 6px ${color}80)"/>
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="#e6edf7" font-family="Space Grotesk" font-size="${size * 0.22}" font-weight="600">${text ?? (value === null || value === undefined ? "—" : Math.round(v * 100) + "%")}</text>
    ${label ? `<text x="50%" y="${size * 0.7}" text-anchor="middle" fill="#64748f" font-family="JetBrains Mono" font-size="${size * 0.085}">${label}</text>` : ""}</svg>`;
}

export function animateGauges(root) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    root.querySelectorAll(".gauge-arc").forEach((a) => a.setAttribute("stroke-dashoffset", a.dataset.target));
  }));
}

export function donut(entries, { size = 150, stroke = 18, center = "" } = {}) {
  const total = entries.reduce((a, e) => a + e.value, 0);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  let off = 0;
  const arcs = total === 0 ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="${stroke}"/>` :
    entries.filter((e) => e.value > 0).map((e, i) => {
      const len = (e.value / total) * c;
      const s = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${e.color}" stroke-width="${stroke}" stroke-dasharray="${Math.max(0, len - 2)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size / 2} ${size / 2})" style="animation:barRight .9s ${i * 0.08}s both"><title>${esc(e.label)}: ${e.value}</title></circle>`;
      off += len;
      return s;
    }).join("");
  return `<svg viewBox="0 0 ${size} ${size}">${arcs}<text x="50%" y="47%" text-anchor="middle" fill="#e6edf7" font-family="Space Grotesk" font-size="28" font-weight="600">${total}</text><text x="50%" y="62%" text-anchor="middle" fill="#64748f" font-family="JetBrains Mono" font-size="10">${esc(center)}</text></svg>`;
}

export function legendHTML(entries) {
  return `<div class="legend" style="display:grid;gap:8px">${entries.map((e) => `<span><i style="background:${e.color}"></i>${esc(e.label)} <b class="num" style="margin-left:auto;color:var(--text)">${e.value}</b></span>`).join("")}</div>`;
}

export function barChart(entries, { height = 180, color = "#22d3ee", yLabel = "" } = {}) {
  const W = 420, H = height, pad = { l: 30, r: 8, t: 14, b: 28 };
  const max = Math.max(1, ...entries.map((e) => e.value));
  const bw = (W - pad.l - pad.r) / Math.max(1, entries.length);
  const bars = entries.map((e, i) => {
    const bh = ((H - pad.t - pad.b) * e.value) / max;
    const x = pad.l + i * bw + bw * 0.18;
    const y = H - pad.b - bh;
    return `<g><rect class="bar-anim" style="animation-delay:${i * 0.05}s" x="${x}" y="${y}" width="${bw * 0.64}" height="${Math.max(0, bh)}" rx="4" fill="${e.color || color}" opacity=".9"><title>${esc(e.label)}: ${e.value}</title></rect>
      <text class="val" x="${x + bw * 0.32}" y="${y - 4}" text-anchor="middle">${e.value}</text>
      <text x="${x + bw * 0.32}" y="${H - 10}" text-anchor="middle">${esc(e.short || e.label)}</text></g>`;
  }).join("");
  const grid = [0.25, 0.5, 0.75, 1].map((k) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b - (H - pad.t - pad.b) * k}" y2="${H - pad.b - (H - pad.t - pad.b) * k}" stroke="rgba(255,255,255,.05)"/>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${bars}<text x="4" y="12">${esc(yLabel)}</text></svg>`;
}

export function hbars(entries, { color = "#22d3ee", unit = "" } = {}) {
  const max = Math.max(1, ...entries.map((e) => e.value));
  return `<div style="display:grid;gap:10px">${entries.map((e, i) => `
    <div style="display:grid;grid-template-columns:150px 1fr 60px;gap:10px;align-items:center;font-size:13px">
      <span class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(e.label)}</span>
      <div style="height:10px;border-radius:6px;background:rgba(255,255,255,.06);overflow:hidden"><div class="hbar-anim" style="animation-delay:${i * 0.05}s;height:100%;width:${(100 * e.value) / max}%;border-radius:6px;background:${e.color || color}"></div></div>
      <span class="num small" style="text-align:right">${e.display ?? e.value}${unit}</span></div>`).join("")}</div>`;
}

export function histogram(bins, { color = "#22d3ee", label = "" } = {}) {
  return barChart(bins.map((v, i) => ({ label: `${(i / bins.length).toFixed(1)}–${((i + 1) / bins.length).toFixed(1)}`, short: (i / bins.length).toFixed(1), value: v, color })), { height: 160, yLabel: label });
}

export function rangeFill(input) {
  const set = () => {
    const p = ((input.value - input.min) / (input.max - input.min)) * 100;
    input.style.setProperty("--p", `${p}%`);
  };
  input.addEventListener("input", set);
  set();
}
