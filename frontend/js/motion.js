// Motion: gentle reveal-on-scroll only. (The old custom cursor, particles and glow effects were removed
// so the interface stays calm and readable on a projector.)
import { state } from "./state.js";

let io = null;
export function observeReveals(root = document) {
  if (state.reducedMotion || !("IntersectionObserver" in window)) {
    root.querySelectorAll(".reveal, .stagger").forEach((n) => n.classList.add("in"));
    return;
  }
  io = io || new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }), { threshold: 0.08, rootMargin: "0px 0px -4% 0px" });
  root.querySelectorAll(".reveal:not(.in), .stagger:not(.in)").forEach((n) => io.observe(n));
}
