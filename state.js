// Shared application state + a tiny event bus.
const listeners = new Map();

export const state = {
  lang: localStorage.getItem("rg.lang") || "en",
  sessionId: localStorage.getItem("rg.session") || null,
  sessions: [],
  system: null,
  selectedEventId: null,
  reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
};

export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt).delete(fn);
}

export function emit(evt, payload) {
  (listeners.get(evt) || []).forEach((fn) => { try { fn(payload); } catch (e) { console.error(e); } });
}

export function setLang(lang) {
  state.lang = lang;
  localStorage.setItem("rg.lang", lang);
  emit("lang", lang);
}

export function setSession(id, { silent = false } = {}) {
  state.sessionId = id;
  if (id) localStorage.setItem("rg.session", id); else localStorage.removeItem("rg.session");
  const picker = document.getElementById("session-picker");
  if (picker && [...picker.options].some((o) => o.value === id)) picker.value = id;
  if (!silent) emit("session", id);
}

export const currentSession = () => state.sessions.find((s) => s.id === state.sessionId) || null;
