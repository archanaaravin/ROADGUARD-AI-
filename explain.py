"""Explainability engine.

Explanations are assembled ONLY from structured outputs of the risk engine and the event
record (factor values, scores, weights, confidence, reliability, limitations). No language
model is involved here. An optional LLM elsewhere may rephrase this text, but it receives
these facts and is instructed not to add any.
"""
from __future__ import annotations

from .i18n import direction_key, t


def _cat(c: str, lang: str) -> str:
    return t(f"cat_{c}", lang)


def factor_text(f: dict, lang: str, names: dict) -> str | None:
    v = f.get("value")
    key = f["key"]
    if key == "time_gap" and f.get("kind") == "no_crossing":
        return t("f_time_gap_no_crossing", lang)
    if f.get("score") is None or v is None:
        return None
    if key == "time_gap":
        kind = f.get("kind", "predicted_gap")
        if kind == "observed_pet":
            return t("f_time_gap_observed_pet", lang, v=v, first=names["first"], second=names["second"])
        return t(f"f_time_gap_{kind}", lang, v=v)
    if key == "urgency":
        return t("f_urgency", lang, v=v)
    if key == "proximity":
        return t(f"f_proximity_{f.get('unit') or 'bh'}", lang, v=v)
    if key == "context":
        return t("f_context", lang, state=t(f"st_{v}", lang))
    return None


def explain_event(ev: dict, lang: str = "en") -> dict:
    risk = ev["risk"]
    m = ev.get("metrics") or {}
    a, b = _cat(ev["cat_a"], lang), _cat(ev["cat_b"], lang)
    first = m.get("first_through")
    names = {"first": a if first == "a" else b, "second": b if first == "a" else a}
    dira = direction_key(m.get("heading_a"))
    dirb = direction_key(m.get("heading_b"))
    factors = []
    for f in sorted(risk["factors"], key=lambda f: -(f.get("contribution") or 0)):
        text = factor_text(f, lang, names)
        if text:
            factors.append({"key": f["key"], "text": text, "score": f["score"], "weight": f["weight"],
                            "contribution": f.get("contribution"), "value": f.get("value"), "unit": f.get("unit"),
                            "kind": f.get("kind")})
    evidence = [t("e_persist", lang, p=m.get("persistence_s") or 0.0, n=m.get("samples") or 0)]
    if risk.get("detection_confidence") is not None:
        evidence.append(t("e_det", lang, d=risk["detection_confidence"]))
    if risk.get("tracking_reliability") is not None:
        evidence.append(t("e_rel", lang, r=risk["tracking_reliability"]))
    evidence.append(t("e_sev", lang, s=risk["severity"], c=risk["confidence"]))
    uncertainty = [t("lim_algorithmic", lang)] + [t(f"lim_{k}", lang) for k in risk.get("limitations", [])]
    level_label = t(f"level_{risk['level']}", lang)
    if risk["level"] == "uncertain":
        level_label += f" ({t('level_' + risk['indicative_level'], lang)}?)"
    return {
        "lang": lang,
        "headline": t("headline", lang, kind=t(f"kind_{ev['kind']}", lang), a=a, b=b, level=level_label),
        "summary": t("summary", lang, t0=ev["t_start"], t1=ev["t_end"], ida=ev["track_a"], idb=ev["track_b"], a=a, b=b,
                     dira=t(dira, lang) if dira else "?", dirb=t(dirb, lang) if dirb else "?",
                     mech=t(f"mech_{ev.get('mechanism') or 'path_crossing'}", lang)),
        "kind_label": t(f"kind_{ev['kind']}", lang),
        "level_label": level_label,
        "factors": factors,
        "evidence": evidence,
        "uncertainty": uncertainty,
        "warning": t(risk["warning"], lang),
        "review": t(f"review_{ev.get('review_status') or 'unreviewed'}", lang),
        "advisory": t("advisory", lang),
        "grounding": {
            "event_id": ev.get("id"), "risk_level": risk["level"], "severity": risk["severity"],
            "confidence": risk["confidence"], "tracking_reliability": risk.get("tracking_reliability"),
            "detection_confidence": risk.get("detection_confidence"),
            "observed_pet_s": m.get("observed_pet_s"), "predicted_gap_s": m.get("predicted_gap_s"),
        },
    }


def explain_state(state: dict, lang: str = "en") -> str:
    """One sentence describing a pedestrian movement-state estimate."""
    label = t(f"st_{state['state']}", lang)
    conf = state.get("confidence") or 0.0
    parts = [f"{label} ({conf:.0%})"]
    if state["state"] == "uncertain" and state.get("reason"):
        parts.append(t(f"reason_{state['reason']}", lang))
    if state.get("in_crossing"):
        parts.append(t("st_in_crossing", lang))
    dk = direction_key(state.get("heading_deg"))
    if dk and state["state"] != "stationary":
        parts.append(t(dk, lang))
    return "; ".join(parts)
