// Start page: what RoadGuard AI is, how it works, and the numbered demo flow. Built here (not in
// index.html) so every word can switch between English, Tamil and Hindi.
import { icon, ringGauge, animateGauges, $ } from "./ui.js";
import { observeReveals } from "./motion.js";
import { state } from "./state.js";
import { t } from "./i18n.js";
import { NAV } from "./main.js";

let built = false;

export function showLanding(force = false) {
  if (!built || force) { build(); built = true; }
  requestAnimationFrame(() => $("#hero")?.classList.add("ready"));
}
export function hideLanding() {}

const L = (l) => `<button class="lang-btn ${state.lang === l ? "on" : ""}" data-lang="${l}">${{ en: "EN", ta: "தமிழ்", hi: "हिन्दी" }[l]}</button>`;

function build() {
  const root = $("#landing");
  root.innerHTML = `
  <header class="l-nav">
    <a class="brand" href="#/"><span class="brand-mark"><i></i></span><span class="brand-name">RoadGuard<small>AI · ${t("road safety")}</small></span></a>
    <nav>
      <a href="#how" data-scroll>${t("How it works")}</a>
      <a href="#flow" data-scroll>${t("Demo flow")}</a>
      <a href="#honest" data-scroll>${t("Honesty")}</a>
      <div class="seg">${["en", "ta", "hi"].map(L).join("")}</div>
      <a class="btn dark sm" href="#/command">${t("Open the app")}</a>
    </nav>
  </header>

  <section class="hero" id="hero">
    <div class="hero-copy">
      <div class="eyebrow">${t("Research prototype · two-wheeler & pedestrian safety")}</div>
      <h1>${t("See the risk <em>before</em> the crash.")}</h1>
      <p class="lede">${t("RoadGuard AI watches ordinary road video, follows every pedestrian and vehicle, and flags the moments where their paths came dangerously close, then explains why in plain English, Tamil or Hindi.")}</p>
      <div class="ctas">
        <a class="btn lg primary" href="#/command">${t("Open the Command Centre")} ${icon("arrow")}</a>
        <button class="btn lg" id="hero-demo">${icon("play")} ${t("Run the 40-second demo")}</button>
      </div>
      <div class="facts">
        <div><b>9</b><span>${t("screens, one story")}</span></div>
        <div><b>3</b><span>${t("languages")}</span></div>
        <div><b>0</b><span>${t("cloud services needed")}</span></div>
      </div>
    </div>
    <figure class="hero-plate">
      ${sceneSVG(true)}
      <figcaption><span class="badge lv-high">${t("High risk")}</span><span>${t("Pedestrian and scooter reached the same spot 0.6 seconds apart.")}</span></figcaption>
    </figure>
  </section>

  <section class="l-section" id="problem">
    <div class="l-head reveal"><div class="eyebrow">01 · ${t("The problem")}</div>
      <h2>${t("Spotting a person is easy. Knowing they are <em>in danger</em> is not.")}</h2>
      <p>${t("Ordinary detection draws a box around each person. It cannot tell you that a scooter will reach the same spot half a second later. RoadGuard AI reasons about movement over time.")}</p></div>
    <div class="compare">
      <figure class="reveal"><div class="plate">${sceneSVG(false)}</div><figcaption><b>${t("Detection only")}</b><span>${t("Two objects found. No idea if anyone is at risk.")}</span></figcaption></figure>
      <figure class="reveal"><div class="plate">${sceneSVG(true)}</div><figcaption><b>${t("RoadGuard AI")}</b><span>${t("Paths, timing and a clear warning with its reasons.")}</span></figcaption></figure>
    </div>
  </section>

  <section class="l-section" id="how">
    <div class="l-head reveal"><div class="eyebrow">02 · ${t("How it works")}</div><h2>${t("Four steps from video to a warning you can trust.")}</h2></div>
    <ol class="how-steps stagger">
      ${[["scan", "See", "A small AI model (YOLO11n) finds pedestrians, scooters, cars, buses and trucks in every frame."],
         ["track", "Follow", "Each road user keeps the same ID over time, so the system knows where they came from and where they are heading."],
         ["target", "Measure", "When two paths cross, it measures the time gap between them. Under about 1.5 seconds is a near-miss."],
         ["explain", "Explain", "Every warning lists its reasons, how confident the AI is, and what it could not see."]]
        .map(([ic, h, p], i) => `<li><span class="n">0${i + 1}</span>${icon(ic)}<h3>${t(h)}</h3><p>${t(p)}</p></li>`).join("")}
    </ol>
  </section>

  <section class="l-section" id="flow">
    <div class="l-head reveal"><div class="eyebrow">03 · ${t("Demo flow")}</div><h2>${t("Nine screens. Present them in order.")}</h2>
      <p>${t("Each screen opens with a short What and Why, so you always know what to say.")}</p></div>
    <div class="flow-grid stagger">
      ${NAV.map((n, i) => `<a class="flow-card" href="#/${n.key}"><span class="n">${String(i + 1).padStart(2, "0")}</span><h3>${t(n.title)}</h3><p>${t(n.what)}</p><span class="go">${t("Open")} ${icon("arrow")}</span></a>`).join("")}
    </div>
  </section>

  <section class="l-section" id="honest">
    <div class="l-head reveal"><div class="eyebrow">04 · ${t("Honest by design")}</div><h2>${t("Three numbers that are never mixed up.")}</h2>
      <p>${t("A situation that looks dangerous but was measured with weak evidence is shown as <b>uncertain</b>, not as a confident prediction.")}</p></div>
    <div class="honest">
      <div class="gauges" id="honest-gauges">
        ${[[0.82, "#c9302c", "Severity", "How dangerous, if measured right"], [0.41, "#d98e04", "Confidence", "How much we trust the evidence"], [0.58, "#17160f", "Tracking", "How much of the time we actually saw them"]]
          .map(([v, c, l, s]) => `<div class="g">${ringGauge(v, { color: c, size: 110 })}<h4>${t(l)}</h4><p>${t(s)}</p></div>`).join("")}
        <p class="tiny dim" style="grid-column:1/-1">${t("Example: with confidence below 0.45, this alert would be shown as Uncertain.")}</p>
      </div>
      <ul class="limits stagger">
        ${[["One camera", "cannot measure exact metres, so the system relies on time gaps instead of distances."],
           ["Hidden people", "can be missed. When that happens, confidence drops automatically."],
           ["Intent", "cannot be known. The AI describes movement, never what someone is thinking."],
           ["Near-miss labels", "are made by an algorithm. A person can confirm or dismiss each one."]]
          .map(([b, p]) => `<li><b>${t(b)}</b> ${t(p)}</li>`).join("")}
      </ul>
    </div>
  </section>

  <section class="l-cta reveal">
    <h2>${t("Ready? Start with the Command Centre.")}</h2>
    <a class="btn lg primary" href="#/command">${t("Open the app")} ${icon("arrow")}</a>
  </section>
  <footer class="l-foot">
    <span>${t("RoadGuard AI is a research prototype for driver assistance. It is not an autonomous system and does not guarantee accident prevention.")}</span>
    <span>Map © OpenStreetMap contributors · Detection: Ultralytics YOLO11n (AGPL-3.0)</span>
  </footer>`;

  root.querySelectorAll("[data-scroll]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    document.querySelector(a.getAttribute("href")).scrollIntoView({ behavior: state.reducedMotion ? "auto" : "smooth" });
  }));
  root.querySelector("#hero-demo").addEventListener("click", async () => (await import("./main.js")).runDemo());
  observeReveals(root);
  const io = new IntersectionObserver((en) => en.forEach((e) => { if (e.isIntersecting) { animateGauges(e.target); io.disconnect(); } }), { threshold: 0.3 });
  io.observe($("#honest-gauges"));
}

// Illustrated street scene (pure SVG, no external assets). withReasoning adds paths, timing and the alert.
function sceneSVG(withReasoning) {
  const id = withReasoning ? "a" : "b";
  const reasoning = withReasoning ? `
    <path d="M70 318 C 130 304, 176 294, 232 284" stroke="#f06a1f" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M232 284 L 324 268" stroke="#f06a1f" stroke-width="2.5" stroke-dasharray="6 6" fill="none"/>
    <path d="M580 206 C 500 228, 444 246, 398 258" stroke="#6fb0e6" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M398 258 L 330 272" stroke="#6fb0e6" stroke-width="2.5" stroke-dasharray="6 6" fill="none"/>
    <circle cx="327" cy="270" r="13" fill="none" stroke="#ff5a4e" stroke-width="2.5"/><circle cx="327" cy="270" r="28" fill="none" stroke="#ff5a4e" stroke-width="1.2" opacity=".55"/>
    <g transform="translate(262 300)"><rect width="132" height="28" rx="14" fill="#c9302c"/><text x="66" y="19" fill="#fff" font-family="JetBrains Mono" font-size="12.5" text-anchor="middle">PET 0.6 s · HIGH</text></g>` : "";
  return `<svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Street scene">
    <defs><linearGradient id="sky${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2925"/><stop offset="1" stop-color="#1a1916"/></linearGradient></defs>
    <rect width="640" height="400" fill="url(#sky${id})"/>
    <polygon points="0,250 640,120 640,170 0,330" fill="#2f2e2a"/>
    <polygon points="0,330 640,170 640,250 0,400" fill="#3a3934"/>
    <line x1="0" y1="365" x2="640" y2="210" stroke="#f2b705" stroke-width="3" stroke-dasharray="26 22" opacity=".85"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<polygon points="${300 + i * 9},${310 - i * 9} ${318 + i * 9},${306 - i * 9} ${344 + i * 9},${330 - i * 9} ${326 + i * 9},${334 - i * 9}" fill="rgba(243,239,230,.55)"/>`).join("")}
    <rect x="206" y="232" width="30" height="64" fill="none" stroke="#f06a1f" stroke-width="2"/><rect x="206" y="218" width="76" height="14" fill="#f06a1f"/><text x="210" y="229" fill="#fff" font-family="JetBrains Mono" font-size="10">PERSON 0.91</text>
    <circle cx="221" cy="246" r="6" fill="#e9e4d8"/><rect x="215" y="254" width="12" height="34" rx="5" fill="#e9e4d8"/>
    <rect x="372" y="218" width="58" height="52" fill="none" stroke="#6fb0e6" stroke-width="2"/><rect x="372" y="204" width="98" height="14" fill="#3f8fd2"/><text x="376" y="215" fill="#fff" font-family="JetBrains Mono" font-size="10">SCOOTER 0.88</text>
    <rect x="382" y="238" width="40" height="22" rx="7" fill="#e9e4d8"/><circle cx="389" cy="262" r="6" fill="#111"/><circle cx="415" cy="262" r="6" fill="#111"/>
    ${reasoning}</svg>`;
}
