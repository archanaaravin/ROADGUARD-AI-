// Screen 7 — AI Safety Assistant: grounded answers in English, Tamil and Hindi, voice in/out where supported.
import { api } from "../api.js";
import { state, on, setLang } from "../state.js";
import { icon, esc, toast } from "../ui.js";

const LOCALE = { en: "en-IN", ta: "ta-IN", hi: "hi-IN" };
const INTENT = { why: "explains an event", summary: "summarises stored events", pedestrian: "describes movement states", simulator: "explains a simulation", concept: "general safety information", translate: "translation", help: "capabilities" };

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

export async function render(view, { params, navigate }) {
  let conversation = sessionStorage.getItem("rg.conv") || null;
  let eventId = params.event ? Number(params.event) : null;
  let events = [];
  try { events = await api.get(`/api/events?limit=200${state.sessionId ? `&session_id=${state.sessionId}` : ""}`); } catch { /* none */ }

  view.innerHTML = `
  <div class="card chat reveal">
    <div class="chat-head">
      <div class="card-title">${icon("chat")} ROADGUARD Safety Assistant</div>
      <div class="seg" id="al">${["en", "ta", "hi"].map((l) => `<button data-l="${l}" class="${l === state.lang ? "on" : ""}">${{ en: "English", ta: "தமிழ்", hi: "हिन्दी" }[l]}</button>`).join("")}</div>
      <select id="ctx" style="width:300px"><option value="">Context: latest / highest-risk event</option>${events.map((e) => `<option value="${e.id}" ${e.id === eventId ? "selected" : ""}>Context: ${e.code} · ${e.risk_level} · ${e.interaction.replace(/_/g, " ")}</option>`).join("")}</select>
      <span class="tiny dim" style="margin-left:auto">Grounded in stored data · ${state.system?.llm_rephrasing ? "LLM rephrasing with numbers guard" : "template answers (no LLM configured)"}</span>
    </div>
    <div class="chat-log" id="log"></div>
    <div>
      <div class="sugg" id="sugg"></div>
      <form class="chat-input" id="form">
        <button type="button" class="btn icon mic" id="mic" title="Speak (browser speech recognition)">${icon("mic")}</button>
        <input type="text" id="msg" autocomplete="off" placeholder="Ask why a warning was generated, or anything about road safety…" maxlength="2000">
        <button class="btn primary" type="submit">Send ${icon("arrow")}</button>
      </form>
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
      foot.innerHTML = `<span class="badge plain" style="color:var(--cyan)">${esc(INTENT[meta.intent] || meta.intent)}</span>
        <span>${meta.used_llm ? "LLM-rephrased, numbers verified" : "template · grounded"}</span>
        ${(meta.grounding || []).map((g) => g.type === "event" ? `<a class="chip" href="#/explain?event=${g.id}">${esc(g.code)}</a>` : g.type === "simulation" ? `<a class="chip" href="#/simulator">simulation #${g.id}</a>` : g.type === "session" ? `<a class="chip" href="#/pedestrians">analysis ${esc(g.id)}</a>` : `<span class="chip">${esc(g.id)}</span>`).join("")}
        <button class="btn sm ghost icon" title="Read aloud">${icon("speaker")}</button>`;
      foot.querySelector("button").addEventListener("click", () => { if (!speak(text, meta.language)) toast("No speech voice for this language on this device. Text is still available.", "info"); });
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

  if (conversation) {
    try {
      const hist = await api.get(`/api/assistant/history?conversation_id=${conversation}`);
      hist.slice(-12).forEach((m) => add(m.role === "user" ? "user" : "bot", m.text, m.role === "user" ? null : m));
    } catch { /* fresh start */ }
  }
  if (!log.children.length) add("bot", {
    en: "Hello. I explain ROADGUARD AI's alerts using only the data it stored: events, tracks and simulations. Ask in English, தமிழ் or हिन्दी.",
    ta: "வணக்கம். ROADGUARD AI சேமித்த தரவை மட்டும் வைத்து எச்சரிக்கைகளை விளக்குகிறேன். ஆங்கிலம், தமிழ் அல்லது இந்தியில் கேளுங்கள்.",
    hi: "नमस्ते। मैं ROADGUARD AI की चेतावनियाँ केवल सहेजे गए डेटा से समझाता हूँ। अंग्रेज़ी, तमिल या हिंदी में पूछें।",
  }[state.lang]);

  view.querySelector("#form").addEventListener("submit", (e) => { e.preventDefault(); const i = view.querySelector("#msg"); send(i.value); i.value = ""; });
  view.querySelector("#ctx").addEventListener("change", (e) => (eventId = e.target.value ? Number(e.target.value) : null));
  view.querySelector("#al").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setLang(b.dataset.l); });
  const offLang = on("lang", () => { view.querySelectorAll("#al button").forEach((b) => b.classList.toggle("on", b.dataset.l === state.lang)); suggestions(); });

  // Voice input (Chrome/Edge expose webkitSpeechRecognition; others hide the button).
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = view.querySelector("#mic");
  if (!SR) mic.title = "Speech input is not supported in this browser";
  mic.addEventListener("click", () => {
    if (!SR) return toast("Speech input is not supported in this browser. Try Chrome or Edge.", "info");
    const rec = new SR();
    rec.lang = LOCALE[state.lang]; rec.interimResults = false;
    mic.classList.add("rec");
    rec.onresult = (e) => send(e.results[0][0].transcript);
    rec.onerror = (e) => toast(`Speech input: ${e.error}`, "info");
    rec.onend = () => mic.classList.remove("rec");
    rec.start();
  });

  await suggestions();
  view.querySelector("#msg").focus();
  return () => { offLang(); if ("speechSynthesis" in window) speechSynthesis.cancel(); };
}
