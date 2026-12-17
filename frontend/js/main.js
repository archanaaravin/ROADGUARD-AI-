// App bootstrap: router, shell (numbered demo-flow sidebar, page intro, session picker, language), page lifecycle.
import { api } from "./api.js";
import { state, setLang, setSession, on } from "./state.js";
import { hydrateIcons, icon, toast, $, esc, fmt } from "./ui.js";
import { t, applyI18n } from "./i18n.js";
import { observeReveals } from "./motion.js";
import { showLanding, hideLanding } from "./landing.js";

// The order is the demo order: walk through 01 → 09 when presenting.
export const NAV = [
  { key: "command", title: "Command Centre", ico: "command",
    head: "Everything the AI found, on one page.",
    what: "A one-glance summary of every video analysed: how many risky moments were found and how serious they are.",
    why: "It tells you where to start. Open the most serious moment first, then follow the numbered steps on the left." },
  { key: "vision", title: "Road Vision", ico: "vision",
    head: "Watch the AI read the road.",
    what: "Play road footage with the AI's view on top: a box and ID for every road user, their path, and where they are heading.",
    why: "It shows the system really tracks movement over time, not just objects in a single photo." },
  { key: "near-miss", title: "Near-misses", ico: "nearmiss",
    head: "The moments that almost went wrong.",
    what: "Every risky moment the AI found, on a timeline, with an evidence photo, a replay and how close it was.",
    why: "Near-misses happen far more often than crashes, so they warn us about a dangerous spot before anyone gets hurt." },
  { key: "explain", title: "Why it's risky", ico: "explain",
    head: "Every alert comes with its reasons.",
    what: "Breaks one alert into its causes: how small the time gap was, how fast they were closing in, how close they got.",
    why: "People only trust a warning they can understand. Nothing here is a black box, and it works in English, Tamil and Hindi." },
  { key: "pedestrians", title: "Pedestrians", ico: "walk",
    head: "How each pedestrian is moving.",
    what: "For every person on foot: walking straight, approaching the crossing, stopping or changing direction, with how sure the AI is.",
    why: "Pedestrians are the most vulnerable road users. When the AI is unsure, it says so instead of guessing." },
  { key: "simulator", title: "What-if simulator", ico: "sim",
    head: "Change one thing. See the risk change.",
    what: "Replay a scene and change the speed, visibility, a parked van or where the person crosses, then compare the risk before and after.",
    why: "It turns a warning into a fix: which change would actually make this road safer." },
  { key: "assistant", title: "Safety assistant", ico: "chat",
    head: "Ask about the road, in your language.",
    what: "A chat assistant that answers questions about the alerts in English, Tamil or Hindi, using only the data the system stored.",
    why: "Safety information has to reach people in the language they think in, without making things up." },
  { key: "analytics", title: "Analytics", ico: "chart",
    head: "The numbers behind the demo.",
    what: "Totals, charts and measured accuracy for all analyses, ready to export as CSV or a JSON report.",
    why: "It proves the results are measured on this computer, including how often the detector was right." },
  { key: "map", title: "Road hazard map", ico: "map",
    head: "Put the problems on the map.",
    what: "People can pin hazards such as potholes, faded crossings or blind corners on a real map, and mark each report verified or not.",
    why: "Local knowledge plus AI evidence shows a city exactly where to act first." },
];

const HOW = {
  command: ["Press Run the demo", "Open the latest analysis", "Follow steps 02 to 09"],
  vision: ["Pick a video or generate the demo scene", "Press Start analysis", "Click any box to inspect it"],
  "near-miss": ["Pick an event card", "Look at the evidence photo", "Press Replay"],
  explain: ["Choose an event", "Read the factors from top to bottom", "Switch language at the top"],
  pedestrians: ["Pick a pedestrian on the left", "Read the colour-coded trail", "Check the confidence line"],
  simulator: ["Choose a scenario", "Move one slider or switch", "Read why the risk changed"],
  assistant: ["Tap a suggested question", "Or type in any of the three languages", "Press the speaker to hear the answer"],
  analytics: ["Choose this analysis or all", "Point at the charts", "Export CSV or JSON"],
  map: ["Press Use simulated location", "Click the map to drop a pin", "Submit the report"],
};

let cleanup = null;
let renderToken = 0;

export function navigate(path) { location.hash = path; }

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query] = raw.split("?");
  return { key: path || "", params: Object.fromEntries(new URLSearchParams(query || "")) };
}

function buildNav() {
  const { key } = parseHash();
  $("#nav").innerHTML = `<div class="nav-label">${t("Demo flow")}</div>` + NAV.map((n, i) =>
    `<a href="#/${n.key}" data-key="${n.key}" class="${n.key === key ? "on" : ""}"><span class="n">${String(i + 1).padStart(2, "0")}</span><span>${t(n.title)}</span><span class="count" data-count="${n.key}"></span></a>`).join("");
  updateCount();
}
function updateCount() {
  const nm = state.sessions.filter((s) => s.status === "completed").length;
  const c = document.querySelector('[data-count="vision"]');
  if (c) c.textContent = nm || "";
}

function buildShell() {
  buildNav();
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-lang].lang-btn");
    if (b && b.dataset.lang !== state.lang) setLang(b.dataset.lang);
  });
  syncLang();
  $("#session-picker").addEventListener("change", (e) => setSession(e.target.value || null));
  $("#menu-btn").addEventListener("click", () => document.body.classList.toggle("nav-open"));
  $("#nav").addEventListener("click", () => document.body.classList.remove("nav-open"));
  addEventListener("scroll", () => document.body.classList.toggle("scrolled", scrollY > 8), { passive: true });
}

function syncLang() {
  document.querySelectorAll("button.lang-btn").forEach((b) => b.classList.toggle("on", b.dataset.lang === state.lang));
  applyI18n();
}

export async function refreshSessions(selectId) {
  try {
    state.sessions = await api.get("/api/sessions?limit=100");
  } catch (e) { state.sessions = []; }
  const usable = state.sessions.filter((s) => s.status === "completed" || s.status === "running" || s.status === "queued");
  if (selectId) setSessionSilently(selectId);
  if (!state.sessionId || !usable.find((s) => s.id === state.sessionId)) {
    const first = usable.find((s) => s.status === "completed");
    setSessionSilently(first ? first.id : null);
  }
  renderPicker();
  return state.sessions;
}
function renderPicker() {
  const usable = state.sessions.filter((s) => s.status === "completed" || s.status === "running" || s.status === "queued");
  $("#session-picker").innerHTML = usable.length ? usable.map((s) => `<option value="${s.id}" ${s.id === state.sessionId ? "selected" : ""}>
    ${s.status === "completed" ? "●" : "◌"} ${esc(s.video_name || "video")} · ${t("{n} events", { n: s.stats?.events ?? "…" })} · ${new Date(s.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</option>`).join("")
    : `<option value="">${t("No analyses yet")}</option>`;
  updateCount();
}
function setSessionSilently(id) {
  state.sessionId = id;
  if (id) localStorage.setItem("rg.session", id); else localStorage.removeItem("rg.session");
}

async function refreshSystem() {
  const foot = $("#side-foot");
  try {
    const sys = await api.get("/api/system");
    state.system = sys;
    foot.innerHTML = `
      <div class="row"><span class="dot ok"></span>${t("Engine online")} · v${esc(sys.version)}</div>
      <div class="row"><span class="dot ${sys.yolo_installed ? "ok" : "warn"}"></span>${sys.yolo_installed ? t("YOLO11n detector ready") : t("Demo mode: synthetic scenes only")}</div>
      <div class="row"><span class="dot ok"></span>${t("Runs on this computer")}</div>`;
  } catch (e) {
    foot.innerHTML = `<div class="row"><span class="dot bad"></span>${t("Server not reachable")}</div><div>${esc(e.message)}</div>`;
  }
}

export async function runDemo() {
  toast(t("Rendering the 40-second demo scene…"));
  try {
    const v = await api.post("/api/videos/synthetic", { scenario: "demo_mix" });
    const s = await api.post("/api/sessions", { video_id: v.id });
    toast(t("Analysis started. Watch it live in Road Vision."), "ok");
    await refreshSessions();
    navigate(`/vision?video=${v.id}&session=${s.id}`);
  } catch (e) { toast(e.message, "err"); }
}

const PAGES = {
  command: () => import("./pages/command.js"), vision: () => import("./pages/vision.js"),
  "near-miss": () => import("./pages/nearmiss.js"), explain: () => import("./pages/explain.js"),
  pedestrians: () => import("./pages/pedestrians.js"), simulator: () => import("./pages/simulator.js"),
  assistant: () => import("./pages/assistant.js"), analytics: () => import("./pages/analytics.js"), map: () => import("./pages/map.js"),
};

function renderIntro(key) {
  const i = NAV.findIndex((n) => n.key === key), n = NAV[i];
  $("#intro").innerHTML = `
    <div><div class="eyebrow">${String(i + 1).padStart(2, "0")} · ${t(n.title)}</div><h1>${t(n.head)}</h1></div>
    <div class="why"><div><b>${t("What")}</b><span>${t(n.what)}</span></div><div><b>${t("Why")}</b><span>${t(n.why)}</span></div></div>
    <div class="how"><span class="lbl">${t("Demo it:")}</span>${HOW[key].map((s, k) => `<span class="step"><i>${k + 1}</i>${t(s)}</span>`).join("")}</div>`;
  const prev = NAV[i - 1], next = NAV[i + 1];
  $("#pager").innerHTML = `${prev ? `<a href="#/${prev.key}"><small>← ${t("Previous")}</small><b>${String(i).padStart(2, "0")} · ${t(prev.title)}</b></a>` : ""}
    ${next ? `<a class="next" href="#/${next.key}"><small>${t("Next")} →</small><b>${String(i + 2).padStart(2, "0")} · ${t(next.title)}</b></a>` : `<a class="next" href="#/"><small>${t("Finish")} →</small><b>${t("Back to the start page")}</b></a>`}`;
}

async function route() {
  const { key, params } = parseHash();
  const token = ++renderToken;
  if (typeof cleanup === "function") { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  if (!key || !PAGES[key]) {
    if (key && key !== "") return navigate("/");
    $("#app").hidden = true;
    $("#landing").hidden = false;
    document.title = `ROADGUARD AI · ${t("Road safety intelligence")}`;
    showLanding();
    return;
  }
  hideLanding();
  $("#landing").hidden = true;
  $("#app").hidden = false;
  const nav = NAV.find((n) => n.key === key);
  document.title = `${t(nav.title)} · ROADGUARD AI`;
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.key === key));
  renderIntro(key);
  const view = $("#view");
  view.innerHTML = `<div class="stack"><div class="skeleton" style="height:110px"></div><div class="g3"><div class="skeleton" style="height:220px"></div><div class="skeleton" style="height:220px"></div><div class="skeleton" style="height:220px"></div></div></div>`;
  try {
    const mod = await PAGES[key]();
    if (token !== renderToken) return;
    view.innerHTML = "";
    view.classList.remove("page-enter"); void view.offsetWidth; view.classList.add("page-enter");
    cleanup = await mod.render(view, { params, navigate, refreshSessions, runDemo });
    observeReveals(view);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card"><div class="notice amber">${icon("info")}<div>${t("This screen could not load:")} ${esc(e.message)}</div></div></div>`;
  }
}

// Switching language re-renders the whole interface, so every screen changes, not only the assistant.
function onLanguage() {
  syncLang();
  buildNav();
  renderPicker();
  refreshSystem();
  const { key } = parseHash();
  if (key && PAGES[key]) {
    const y = scrollY;
    route().then(() => window.scrollTo(0, y));
  } else showLanding(true);
}

let lastKey = null;
addEventListener("hashchange", () => { const { key } = parseHash(); if (key !== lastKey) window.scrollTo(0, 0); lastKey = key; });

async function boot() {
  hydrateIcons();
  buildShell();
  addEventListener("hashchange", route);
  on("session", () => { const { key } = parseHash(); if (key && !["assistant", "map", "simulator"].includes(key)) route(); });
  on("lang", onLanguage);
  await Promise.all([refreshSystem(), refreshSessions()]);
  lastKey = parseHash().key;
  route();
  setInterval(refreshSystem, 30000);
}

boot();
export { fmt };
