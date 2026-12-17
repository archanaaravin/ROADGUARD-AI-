// App bootstrap: router, shell (sidebar, session picker, language), system status, page lifecycle.
import { api } from "./api.js";
import { state, setLang, setSession, on, emit } from "./state.js";
import { hydrateIcons, icon, toast, $, esc, fmt } from "./ui.js";
import { initMotion, observeReveals } from "./motion.js";
import { showLanding, hideLanding } from "./landing.js";

const NAV = [
  { key: "command", title: "Command Centre", ico: "command", group: "Overview" },
  { key: "vision", title: "AI Road Vision", ico: "vision", group: "Analyse" },
  { key: "near-miss", title: "Near-Miss Intelligence", ico: "nearmiss", group: "Analyse" },
  { key: "explain", title: "Explainable AI", ico: "explain", group: "Analyse" },
  { key: "pedestrians", title: "Pedestrian Intelligence", ico: "walk", group: "Analyse" },
  { key: "simulator", title: "What-If Simulator", ico: "sim", group: "Explore" },
  { key: "assistant", title: "AI Safety Assistant", ico: "chat", group: "Explore" },
  { key: "analytics", title: "Analytics & Reports", ico: "chart", group: "Insights" },
  { key: "map", title: "Road Intelligence", ico: "map", group: "Insights" },
];

let cleanup = null;
let renderToken = 0;

export function navigate(path) { location.hash = path; }

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query] = raw.split("?");
  return { key: path || "", params: Object.fromEntries(new URLSearchParams(query || "")) };
}

function buildShell() {
  let html = "", group = "";
  for (const n of NAV) {
    if (n.group !== group) { html += `<div class="nav-label">${n.group}</div>`; group = n.group; }
    html += `<a href="#/${n.key}" data-key="${n.key}">${icon(n.ico)}<span>${n.title}</span><span class="count" data-count="${n.key}"></span></a>`;
  }
  $("#nav").innerHTML = html;
  $("#lang-seg").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-lang]");
    if (!b) return;
    setLang(b.dataset.lang);
  });
  on("lang", syncLang);
  syncLang();
  $("#session-picker").addEventListener("change", (e) => setSession(e.target.value || null));
  $("#menu-btn").addEventListener("click", () => document.body.classList.toggle("nav-open"));
  $("#nav").addEventListener("click", () => document.body.classList.remove("nav-open"));
}

function syncLang() {
  document.querySelectorAll("#lang-seg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === state.lang));
}

export async function refreshSessions(selectId) {
  try {
    state.sessions = await api.get("/api/sessions?limit=100");
  } catch (e) { state.sessions = []; }
  const sel = $("#session-picker");
  const usable = state.sessions.filter((s) => s.status === "completed" || s.status === "running" || s.status === "queued");
  if (selectId) setSessionSilently(selectId);
  if (!state.sessionId || !usable.find((s) => s.id === state.sessionId)) {
    const first = usable.find((s) => s.status === "completed");
    setSessionSilently(first ? first.id : null);
  }
  sel.innerHTML = usable.length ? usable.map((s) => `<option value="${s.id}" ${s.id === state.sessionId ? "selected" : ""}>
    ${s.status === "completed" ? "●" : "◌"} ${esc(s.video_name || "video")} · ${s.stats?.events ?? "…"} events · ${new Date(s.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</option>`).join("")
    : `<option value="">No analyses yet</option>`;
  const nm = state.sessions.filter((s) => s.status === "completed").length;
  const c = document.querySelector('[data-count="vision"]');
  if (c) c.textContent = nm || "";
  return state.sessions;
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
      <div class="row"><span class="dot ok"></span>API online · v${esc(sys.version)}</div>
      <div class="row"><span class="dot ${sys.yolo_installed ? "ok" : "warn"}"></span>${sys.yolo_installed ? "YOLO11n + ByteTrack ready" : "YOLO not installed: synthetic only"}</div>
      <div class="row"><span class="dot ${sys.llm_rephrasing ? "ok" : ""}"></span>LLM rephrasing ${sys.llm_rephrasing ? "on (grounded)" : "off: templates"}</div>
      <div class="row"><span class="dot ok"></span>Local processing</div>`;
  } catch (e) {
    foot.innerHTML = `<div class="row"><span class="dot bad"></span>API unreachable</div><div>${esc(e.message)}</div>`;
  }
}

export async function runDemo() {
  toast("Rendering the synthetic 40-second scenario…");
  try {
    const v = await api.post("/api/videos/synthetic", { scenario: "demo_mix" });
    const s = await api.post("/api/sessions", { video_id: v.id });
    toast("Analysis started. Watch it live in AI Road Vision.", "ok");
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

async function route() {
  const { key, params } = parseHash();
  const token = ++renderToken;
  if (typeof cleanup === "function") { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  if (!key || !PAGES[key]) {
    if (key && key !== "") return navigate("/");
    $("#app").hidden = true;
    $("#landing").hidden = false;
    document.title = "ROADGUARD AI · Context-Aware Predictive Safety Intelligence";
    showLanding();
    return;
  }
  hideLanding();
  $("#landing").hidden = true;
  $("#app").hidden = false;
  window.scrollTo(0, 0);
  const nav = NAV.find((n) => n.key === key);
  $("#page-title").textContent = nav.title;
  $("#crumb").textContent = `ROADGUARD AI / ${nav.group}`;
  document.title = `${nav.title} · ROADGUARD AI`;
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.key === key));
  const view = $("#view");
  view.innerHTML = `<div class="stack"><div class="skeleton" style="height:120px"></div><div class="g3"><div class="skeleton" style="height:200px"></div><div class="skeleton" style="height:200px"></div><div class="skeleton" style="height:200px"></div></div></div>`;
  try {
    const mod = await PAGES[key]();
    if (token !== renderToken) return;
    view.innerHTML = "";
    view.classList.remove("page-enter"); void view.offsetWidth; view.classList.add("page-enter");
    cleanup = await mod.render(view, { params, navigate, refreshSessions, runDemo });
    observeReveals(view);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card"><div class="notice amber">${icon("info")}<div>This screen could not load: ${esc(e.message)}</div></div></div>`;
  }
}

async function boot() {
  hydrateIcons();
  initMotion();
  buildShell();
  document.getElementById("hero-demo").addEventListener("click", runDemo);
  addEventListener("hashchange", route);
  on("session", () => { const { key } = parseHash(); if (key && !["assistant", "map", "simulator"].includes(key)) route(); });
  on("lang", () => emit("lang-changed"));
  await Promise.all([refreshSystem(), refreshSessions()]);
  route();
  setInterval(refreshSystem, 30000);
}

boot();
export { fmt };
