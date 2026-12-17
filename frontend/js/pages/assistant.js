// Screen 07 — Safety assistant: grounded answers in English, Tamil and Hindi, voice in/out where the browser supports it.
import { api } from "../api.js";
import { state } from "../state.js";
import { icon, esc, toast, LEVEL_LABEL, INTERACTION } from "../ui.js";
import { t, tmap } from "../i18n.js";

const LOCALE = { en: "en-IN", ta: "ta-IN", hi: "hi-IN" };
const INTENT = tmap({ why: "explains an alert", summary: "summarises alerts", pedestrian: "describes pedestrian movement", simulator: "explains a simulation", concept: "general safety information", translate: "translation", help: "what I can do" });

export function speak(text, lang) {
  if (!("speechSynthesis" in window)) return false;
  const voices = speechSynthesis.getVoices();
  const v = voices.find((x) => x.lang === LOCALE[lang]) || voices.find((x) => x.lang?.startsWith(lang));
  if (!v && lang !== "en") return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[•–#]/g, " "));
  u.lang = LOCALE[lang]; if (v) u.voice = v; u.rate = 1;
  speechSynthesis.speak(u);
  return true;
}

export async function render(view, { params }) {
  let conversation = sessionStorage.getItem("rg.conv") || null;
  let eventId = params.event ? Number(params.event) : (Number(sessionStorage.getItem("rg.ctx")) || null);
  let events = [];
  try { events = await api.get(`/api/events?limit=200${state.sessionId ? `&session_id=${state.sessionId}` : ""}`); } catch { /* none */ }

  view.innerHTML = `
  <div class="card chat reveal">
    <div class="chat-head">
      <div class="seg">${["en", "ta", "hi"].map((l) => `<button class="lang-btn ${l === state.lang ? "on" : ""}" data-lang="${l}">${{ en: "English", ta: "தமிழ்", hi: "हिन्दी" }[l]}</button>`).join("")}</div>
      <select id="ctx"><option value="">${t("About: the most serious alert")}</option>${events.map((e) => `<option value="${e.id}" ${e.id === eventId ? "selected" : ""}>${t("About:")} ${e.code} · ${LEVEL_LABEL[e.risk_level]} · ${INTERACTION[e.interaction]}</option>`).join("")}</select>
      <button class="btn sm ghost" id="new-chat" style="margin-left:auto">${icon("refresh")} ${t("New chat")}</button>
    </div>
    <div class="chat-log" id="log"></div>
    <div>
      <div class="sugg" id="sugg"></div>
      <form class="chat-input" id="form">
        <button type="button" class="btn icon mic" id="mic" title="${t("Speak your question")}">${icon("mic")}</button>
        <input type="text" id="msg" autocomplete="off" placeholder="${t("Ask why a warning was given, or anything about road safety…")}" maxlength="2000">
        <button class="btn primary" type="submit">${t("Send")} ${icon("arrow")}</button>
      </form>
      <div class="tiny dim" style="padding:0 18px 14px">${t("Answers use only the alerts, tracks and simulations stored by RoadGuard AI. It says so when it does not know.")}</div>
    </div>
  </div>`;
  const log = view.querySelector("#log");

  const add = (role, text, meta) => {
    const m = document.createElement("div");
    m.className = `msg ${role}`;
    m.textContent = text;
    if (meta) {
      const foot = document.createElement("div");
      foot.className = "foot";
      foot.innerHTML = `<span class="badge plain lv-uncertain">${esc(INTENT[meta.intent] || meta.intent)}</span>
        ${(meta.grounding || []).map((g) => g.type === "event" ? `<a class="chip" href="#/explain?event=${g.id}">${esc(g.code)}</a>` : g.type === "simulation" ? `<a class="chip" href="#/simulator">${t("simulation")} #${g.id}</a>` : g.type === "session" ? `<a class="chip" href="#/pedestrians">${t("analysis")}</a>` : `<span class="chip">${esc(g.id)}</span>`).join("")}
        <button class="btn sm ghost icon" title="${t("Read aloud")}">${icon("speaker")}</button>`;
      foot.querySelector("button").addEventListener("click", () => { if (!speak(text, meta.language)) toast(t("No voice for this language on this device. The text is still here."), "info"); });
      m.appendChild(foot);
    }
    log.appendChild(m);
    log.scrollTop = log.scrollHeight;
    return m;
  };

  async function suggestions() {
    const s = await api.get(`/api/assistant/suggestions?lang=${state.lang}`);
    view.querySelector("#sugg").innerHTML = s.map((q) => `<button class="chip" type="button">${esc(q)}</button>`).join("");
    view.querySelectorAll("#sugg .chip").forEach((c) => c.addEventListener("click", () => send(c.textContent)));
  }

  async function send(text) {
    text = text.trim(); if (!text) return;
    add("user", text);
    const typing = add("bot", "");
    typing.innerHTML = `<span class="typing"><i></i><i></i><i></i></span>`;
    try {
      const r = await api.post("/api/assistant", { message: text, lang: state.lang, event_id: eventId, session_id: null, conversation_id: conversation });
      conversation = r.conversation_id; sessionStorage.setItem("rg.conv", conversation);
      typing.remove();
      add("bot", r.reply, r);
    } catch (e) { typing.remove(); add("bot", `⚠ ${e.message}`); }
  }

  const greet = () => add("bot", t("Hello. I explain RoadGuard AI's alerts using only the data it stored. Ask in English, Tamil or Hindi."));
  if (conversation) {
    try {
      const hist = await api.get(`/api/assistant/history?conversation_id=${conversation}`);
      hist.slice(-12).forEach((m) => add(m.role === "user" ? "user" : "bot", m.text, m.role === "user" ? null : m));
    } catch { /* fresh start */ }
  }
  if (!log.children.length) greet();

  view.querySelector("#form").addEventListener("submit", (e) => { e.preventDefault(); const i = view.querySelector("#msg"); send(i.value); i.value = ""; });
  view.querySelector("#ctx").addEventListener("change", (e) => { eventId = e.target.value ? Number(e.target.value) : null; sessionStorage.setItem("rg.ctx", eventId || ""); });
  view.querySelector("#new-chat").addEventListener("click", () => { conversation = null; sessionStorage.removeItem("rg.conv"); log.innerHTML = ""; greet(); });

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = view.querySelector("#mic");
  mic.addEventListener("click", () => {
    if (!SR) return toast(t("Speech input is not supported in this browser. Try Chrome or Edge."), "info");
    const rec = new SR();
    rec.lang = LOCALE[state.lang]; rec.interimResults = false;
    mic.classList.add("rec");
    rec.onresult = (e) => send(e.results[0][0].transcript);
    rec.onerror = (e) => toast(`${t("Speech input:")} ${e.error}`, "info");
    rec.onend = () => mic.classList.remove("rec");
    rec.start();
  });

  await suggestions();
  view.querySelector("#msg").focus({ preventScroll: true });
  return () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); };
}
