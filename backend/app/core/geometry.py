"""Small, dependency-free 2D geometry helpers used by the analysis engine.

All functions work in any consistent unit (image pixels or metres).
"""
from __future__ import annotations

import math
from typing import Iterable, Optional, Sequence

Point = tuple[float, float]
EPS = 1e-9


def sub(a: Point, b: Point) -> Point:
    return (a[0] - b[0], a[1] - b[1])


def add(a: Point, b: Point) -> Point:
    return (a[0] + b[0], a[1] + b[1])


def scale(a: Point, k: float) -> Point:
    return (a[0] * k, a[1] * k)


def dot(a: Point, b: Point) -> float:
    return a[0] * b[0] + a[1] * b[1]


def cross(a: Point, b: Point) -> float:
    return a[0] * b[1] - a[1] * b[0]


def norm(a: Point) -> float:
    return math.hypot(a[0], a[1])


def dist(a: Point, b: Point) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def heading_deg(v: Point) -> float:
    """Heading of a vector in degrees, 0 = +x, counter-clockwise in a y-up frame.

    In image coordinates (y down) the angle is measured clockwise on screen.
    """
    return math.degrees(math.atan2(v[1], v[0])) % 360.0


def angle_between_deg(a: Point, b: Point) -> float:
    na, nb = norm(a), norm(b)
    if na < EPS or nb < EPS:
        return 0.0
    c = max(-1.0, min(1.0, dot(a, b) / (na * nb)))
    return math.degrees(math.acos(c))


def segment_intersection(p1: Point, p2: Point, q1: Point, q2: Point) -> Optional[tuple[float, float, Point]]:
    """Intersection of segments p1-p2 and q1-q2.

    Returns (t, u, point) where point = p1 + t*(p2-p1) = q1 + u*(q2-q1), with t,u in [0,1],
    or None when the segments do not intersect (parallel/collinear segments return None).
    """
    r = sub(p2, p1)
    s = sub(q2, q1)
    denom = cross(r, s)
    if abs(denom) < EPS:
        return None
    qp = sub(q1, p1)
    t = cross(qp, s) / denom
    u = cross(qp, r) / denom
    if -EPS <= t <= 1 + EPS and -EPS <= u <= 1 + EPS:
        t = min(1.0, max(0.0, t))
        u = min(1.0, max(0.0, u))
        return t, u, add(p1, scale(r, t))
    return None


def closest_point_of_approach(pa: Point, va: Point, pb: Point, vb: Point, horizon: float) -> tuple[float, float]:
    """Constant-velocity closest point of approach within [0, horizon].

    Returns (t_cpa, d_cpa) in the input time and distance units.
    """
    p = sub(pb, pa)
    v = sub(vb, va)
    vv = dot(v, v)
    t = 0.0 if vv < EPS else -dot(p, v) / vv
    t = min(max(t, 0.0), horizon)
    return t, norm(add(p, scale(v, t)))


def point_in_polygon(p: Point, poly: Sequence[Point]) -> bool:
    """Ray-casting point-in-polygon test (boundary counts as inside for practical purposes)."""
    if len(poly) < 3:
        return False
    x, y = p
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xin = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x <= xin:
                inside = not inside
    return inside


def distance_point_segment(p: Point, a: Point, b: Point) -> float:
    ab = sub(b, a)
    L = dot(ab, ab)
    if L < EPS:
        return dist(p, a)
    t = max(0.0, min(1.0, dot(sub(p, a), ab) / L))
    return dist(p, add(a, scale(ab, t)))


def distance_point_polygon(p: Point, poly: Sequence[Point]) -> float:
    """0 when inside, otherwise the distance to the polygon boundary."""
    if len(poly) < 3:
        return math.inf
    if point_in_polygon(p, poly):
        return 0.0
    return min(distance_point_segment(p, poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly)))


def segment_enters_polygon(a: Point, b: Point, poly: Sequence[Point]) -> Optional[float]:
    """Fraction along a->b where the segment first touches the polygon, or None."""
    if len(poly) < 3:
        return None
    if point_in_polygon(a, poly):
        return 0.0
    best = None
    for i in range(len(poly)):
        hit = segment_intersection(a, b, poly[i], poly[(i + 1) % len(poly)])
        if hit is not None and (best is None or hit[0] < best):
            best = hit[0]
    return best


def polyline_crossings(path_a: Sequence[tuple[float, Point]], path_b: Sequence[tuple[float, Point]]) -> list[dict]:
    """Find where two timed polylines cross in space.

    Each path is a list of (time, point). Returns a list of dicts with the crossing point and the
    interpolated time at which each path passed through it. Used for post-encroachment time (PET).
    """
    out: list[dict] = []
    if len(path_a) < 2 or len(path_b) < 2:
        return out
    for i in range(len(path_a) - 1):
        ta0, a0 = path_a[i]
        ta1, a1 = path_a[i + 1]
        if dist(a0, a1) < EPS:
            continue
        for j in range(len(path_b) - 1):
            tb0, b0 = path_b[j]
            tb1, b1 = path_b[j + 1]
            if dist(b0, b1) < EPS:
                continue
            hit = segment_intersection(a0, a1, b0, b1)
            if hit is None:
                continue
            t, u, pt = hit
            out.append({
                "point": pt,
                "time_a": ta0 + t * (ta1 - ta0),
                "time_b": tb0 + u * (tb1 - tb0),
            })
    return out


def iou(a: Sequence[float], b: Sequence[float]) -> float:
    """IoU of two boxes (x1, y1, x2, y2)."""
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0.0


def intersection_over_area(a: Sequence[float], b: Sequence[float]) -> float:
    """Fraction of box a covered by box b."""
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    area = (a[2] - a[0]) * (a[3] - a[1])
    return inter / area if area > 0 else 0.0


def ramp(value: Optional[float], good: float, bad: float) -> Optional[float]:
    """Linear 0..1 score: 0 at `good`, 1 at `bad` (works whether bad < good or bad > good)."""
    if value is None:
        return None
    if good == bad:
        return 1.0 if value == bad else 0.0
    x = (value - good) / (bad - good)
    return max(0.0, min(1.0, x))


def mean(values: Iterable[float], default: float = 0.0) -> float:
    vals = list(values)
    return sum(vals) / len(vals) if vals else default
