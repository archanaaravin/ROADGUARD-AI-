// Interface translation. Every visible English string is written as t("English text") and looked up
// in DICT (i18n-dict.js) as [Tamil, Hindi]. Missing entries fall back to English and are listed in
// window.__i18nMissing so they are easy to find. {name} placeholders are filled from the vars object.
import { state } from "./state.js";
import { DICT } from "./i18n-dict.js";

const missing = new Set();
window.__i18nMissing = missing;

export function t(s, vars) {
  let out = s;
  if (state.lang !== "en") {
    const row = DICT[s];
    if (row) out = row[state.lang === "ta" ? 0 : 1] || s;
    else missing.add(s);
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
  return out;
}

// Static markup: <span data-i18n>English</span> is translated in place (original kept for switching back).
export function applyI18n(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((el) => {
    if (el.dataset.src === undefined) el.dataset.src = el.innerHTML.trim();
    el.innerHTML = t(el.dataset.src);
  });
  root.querySelectorAll("[data-i18n-title]").forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  document.documentElement.lang = state.lang;
}

// Wraps a { key: "English" } map so that reading map[key] returns the current-language text.
export function tmap(obj) {
  return new Proxy(obj, { get: (o, k) => (typeof o[k] === "string" ? t(o[k]) : o[k]) });
}
