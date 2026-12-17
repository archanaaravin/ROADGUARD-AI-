"""Evaluation of the event detector against synthetic ground truth.

Only possible for synthetic scenarios, where the true post-encroachment time of every pair is
known. The numbers measure the tracking + conflict + event logic under the simulated detector's
noise model. They say nothing about YOLO accuracy on real footage.
"""
from __future__ import annotations


def evaluate(events: list[dict], tracks: list[dict], ground_truth: list[dict], pet_near_miss_s: float = 1.0) -> dict:
    gt_of = {t["track_id"]: t.get("gt_id") for t in tracks}
    gt_nm = [g for g in ground_truth if g["pet_s"] <= pet_near_miss_s]
    det_nm = [e for e in events if e["kind"] == "potential_near_miss"]

    def pair_of(e):
        return frozenset((gt_of.get(e["track_a"]), gt_of.get(e["track_b"])))

    matched_gt = set()
    tp = []
    fp = []
    for e in det_nm:
        hit = next((i for i, g in enumerate(gt_nm) if i not in matched_gt and pair_of(e) == frozenset((g["a"], g["b"]))), None)
        if hit is None:
            fp.append(e)
        else:
            matched_gt.add(hit)
            tp.append((e, gt_nm[hit]))
    fn = [g for i, g in enumerate(gt_nm) if i not in matched_gt]

    # Any stored event (conflict or near miss) for each ground-truth conflict (PET <= 3 s).
    conflict_hits = []
    for g in ground_truth:
        e = next((e for e in events if pair_of(e) == frozenset((g["a"], g["b"]))), None)
        conflict_hits.append({"gt": g, "event_kind": e["kind"] if e else None,
                              "observed_pet_s": e["metrics"]["observed_pet_s"] if e else None,
                              "risk_level": e["risk"]["level"] if e else None})

    n_tp, n_fp, n_fn = len(tp), len(fp), len(fn)
    precision = n_tp / (n_tp + n_fp) if n_tp + n_fp else None
    recall = n_tp / (n_tp + n_fn) if n_tp + n_fn else None
    f1 = 2 * precision * recall / (precision + recall) if precision and recall else None
    pet_err = [abs(e["metrics"]["observed_pet_s"] - g["pet_s"]) for e, g in tp if e["metrics"]["observed_pet_s"] is not None]
    lead = [g["t"] - e["t_start"] for e, g in tp]
    return {
        "scope": "synthetic scenario only (simulated detector noise); not a measure of real-world accuracy",
        "near_miss_definition": f"ground-truth PET <= {pet_near_miss_s} s",
        "true_positives": n_tp, "false_positives": n_fp, "false_negatives": n_fn,
        "precision": None if precision is None else round(precision, 3),
        "recall": None if recall is None else round(recall, 3),
        "f1": None if f1 is None else round(f1, 3),
        "mean_abs_pet_error_s": round(sum(pet_err) / len(pet_err), 3) if pet_err else None,
        "mean_warning_lead_time_s": round(sum(lead) / len(lead), 2) if lead else None,
        "ground_truth_conflicts": conflict_hits,
    }
