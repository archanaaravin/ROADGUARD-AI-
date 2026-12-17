"""Synthetic road-scene generator with ground truth (for demos, tests and honest evaluation).

What it is
  A scripted street scene in metres, rendered through a pinhole camera into an ordinary video.
  Every road user follows waypoints on the ground plane, so the true post-encroachment time
  (PET) of every pair is known exactly. A *simulated detector* converts the true boxes into
  noisy detections (box jitter, confidence noise, missed detections, occlusion dropouts and
  occasional false positives), which then go through the same tracker and analysis as real footage.

What it is NOT
  It is not real footage and it does not validate YOLO. Metrics computed on it measure the
  tracking + conflict + event logic only, under the noise model below. Every rendered frame
  carries a "SYNTHETIC" watermark so it can never be mistaken for real video.
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Optional

import cv2
import numpy as np

from .geometry import intersection_over_area, polyline_crossings

W, H = 1280, 720
FPS = 25


# ---------------------------------------------------------------------------------- camera
@dataclass
class Camera:
    f: float = 820.0
    cx: float = 640.0
    cy: float = 300.0
    height: float = 6.0
    pitch_deg: float = 18.0

    def project(self, X: float, Y: float, Z: float) -> Optional[tuple[float, float]]:
        th = math.radians(self.pitch_deg)
        y = Y - self.height
        zc = -y * math.sin(th) + Z * math.cos(th)
        yc = y * math.cos(th) + Z * math.sin(th)
        if zc <= 0.1:
            return None
        return (self.cx + self.f * X / zc, self.cy - self.f * yc / zc)


CAM = Camera()

# Ground layout (metres): road along X, depth Z away from the camera.
NEAR_WALK = (7.0, 10.0)
ROAD = (10.0, 17.0)
FAR_WALK = (17.0, 20.0)
NEAR_LANE, FAR_LANE = 11.75, 15.25
CROSS_X = (-1.5, 1.5)

DIMS = {  # length (along heading), width, height in metres
    "pedestrian": (0.45, 0.45, 1.7),
    "child": (0.4, 0.4, 1.3),
    "two_wheeler": (1.9, 0.7, 1.65),
    "car": (4.3, 1.8, 1.5),
    "bus": (10.5, 2.5, 3.1),
}
COLORS = {"pedestrian": (60, 170, 240), "child": (200, 90, 220), "two_wheeler": (40, 140, 255),
          "car": (70, 70, 210), "bus": (40, 180, 230)}


@dataclass
class Actor:
    gid: str
    kind: str                       # pedestrian | child | two_wheeler | car | bus
    waypoints: list                 # [(t, X, Z)]
    t_in: float
    t_out: float
    color: tuple = (200, 200, 200)

    @property
    def category(self) -> str:
        return "pedestrian" if self.kind in ("pedestrian", "child") else self.kind

    def pos(self, t: float) -> tuple[float, float]:
        wp = self.waypoints
        if t <= wp[0][0]:
            return wp[0][1], wp[0][2]
        for (t0, x0, z0), (t1, x1, z1) in zip(wp, wp[1:]):
            if t0 <= t <= t1:
                k = 0 if t1 == t0 else (t - t0) / (t1 - t0)
                return x0 + k * (x1 - x0), z0 + k * (z1 - z0)
        return wp[-1][1], wp[-1][2]

    def heading(self, t: float) -> float:
        x0, z0 = self.pos(t - 0.05)
        x1, z1 = self.pos(t + 0.05)
        if abs(x1 - x0) + abs(z1 - z0) < 1e-6:
            # Stationary: keep the heading of the first moving segment.
            for (ta, xa, za), (tb, xb, zb) in zip(self.waypoints, self.waypoints[1:]):
                if abs(xb - xa) + abs(zb - za) > 1e-6:
                    return math.atan2(zb - za, xb - xa)
            return 0.0
        return math.atan2(z1 - z0, x1 - x0)

    def present(self, t: float) -> bool:
        return self.t_in <= t <= self.t_out

    def corners(self, t: float) -> list[tuple[float, float, float]]:
        L, Wd, Ht = DIMS[self.kind]
        x, z = self.pos(t)
        a = self.heading(t)
        ca, sa = math.cos(a), math.sin(a)
        out = []
        for dl, dw in ((L / 2, Wd / 2), (L / 2, -Wd / 2), (-L / 2, -Wd / 2), (-L / 2, Wd / 2)):
            gx = x + dl * ca - dw * sa
            gz = z + dl * sa + dw * ca
            out.append((gx, 0.0, gz))
        return out + [(c[0], Ht, c[2]) for c in out]

    def box(self, t: float) -> Optional[tuple[float, float, float, float]]:
        pts = [CAM.project(*c) for c in self.corners(t)]
        if any(p is None for p in pts):
            return None
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        return (min(xs), min(ys), max(xs), max(ys))


def _straight(t0, x0, z0, heading_x, heading_z, speed, t1):
    """Waypoints for constant-speed motion from (x0, z0) starting at t0 until t1."""
    d = speed * (t1 - t0)
    n = math.hypot(heading_x, heading_z)
    return [(t0, x0, z0), (t1, x0 + d * heading_x / n, z0 + d * heading_z / n)]


def _pass_through(x_at: float, t_at: float, z: float, speed: float, direction: int, t_in: float, t_out: float):
    """Vehicle along X passing x_at at time t_at."""
    xs = x_at - direction * speed * (t_at - t_in)
    xe = x_at + direction * speed * (t_out - t_at)
    return [(t_in, xs, z), (t_out, xe, z)]


# ---------------------------------------------------------------------------------- scenarios
def build_demo_mix() -> tuple[list[Actor], float, list[dict]]:
    """Four scripted episodes in one 40-second clip. Returns (actors, duration, episode notes)."""
    A: list[Actor] = []
    # E1 0-10 s: child crosses at the zebra; a scooter passes just behind (PET ~0.6 s).
    walk = 1.4
    t_go = 1.5
    A.append(Actor("P1", "child", [(0, 0.2, 8.6), (t_go, 0.2, 8.6), (t_go + 10.0 / walk, 0.2, 18.6)], 0.0, 9.8))
    t_ped_lane = t_go + (NEAR_LANE - 8.6) / walk
    A.append(Actor("S1", "two_wheeler", _pass_through(0.2, t_ped_lane + 0.6, NEAR_LANE, 9.0, +1, 0.5, 8.5), 0.5, 8.5))
    # E2 10-20 s: adult waits for a car, then crosses; a two-wheeler later passes with a ~2.5 s gap.
    t_go2 = 14.5
    A.append(Actor("P2", "pedestrian", [(10.0, -0.5, 8.8), (t_go2, -0.5, 8.8), (t_go2 + 9.8 / 1.3, -0.5, 18.6)], 10.0, 19.8))
    A.append(Actor("C2", "car", _pass_through(-0.5, 12.5, NEAR_LANE, 10.0, +1, 10.0, 15.5), 10.0, 15.5))
    t_p2_far = t_go2 + (FAR_LANE - 8.8) / 1.3
    A.append(Actor("W2", "two_wheeler", _pass_through(-0.5, t_p2_far - 2.5, FAR_LANE, 8.0, -1, 13.0, 20.0), 13.0, 20.0))
    # E3 20-29 s: footpath walkers and through traffic, no conflicting paths.
    A.append(Actor("P3", "pedestrian", _straight(20.0, -6.0, 8.4, 1, 0, 1.3, 29.0), 20.0, 29.0))
    A.append(Actor("P4", "pedestrian", _straight(20.0, 7.0, 18.6, -1, 0, 1.2, 29.0), 20.0, 29.0))
    A.append(Actor("C3", "car", _pass_through(0.0, 23.5, NEAR_LANE, 11.0, +1, 20.5, 27.0), 20.5, 27.0))
    A.append(Actor("W3", "two_wheeler", _pass_through(0.0, 25.0, FAR_LANE, 9.0, -1, 21.5, 28.5), 21.5, 28.5))
    # E4 29-40 s: pedestrian steps out in front of a stopped bus; a two-wheeler passes ~0.8 s ahead.
    A.append(Actor("B4", "bus", [(29.0, -5.3, NEAR_LANE - 0.4), (40.0, -5.3, NEAR_LANE - 0.4)], 29.0, 40.0))
    t_go4 = 31.0
    A.append(Actor("P5", "pedestrian", [(29.0, 0.9, 18.6), (t_go4, 0.9, 18.6), (t_go4 + 10.0 / 1.5, 0.9, 8.6)], 29.0, 39.8))
    t_p5_far = t_go4 + (18.6 - FAR_LANE) / 1.5
    A.append(Actor("W4", "two_wheeler", _pass_through(0.9, t_p5_far - 0.8, FAR_LANE, 9.0, -1, 29.5, 36.5), 29.5, 36.5))
    for a in A:
        a.color = COLORS[a.kind]
    notes = [
        {"t0": 0, "t1": 10, "title": "Child at zebra crossing, scooter passes just behind"},
        {"t0": 10, "t1": 20, "title": "Pedestrian waits for a car, then crosses"},
        {"t0": 20, "t1": 29, "title": "Footpath walkers with through traffic (no conflict)"},
        {"t0": 29, "t1": 40, "title": "Pedestrian steps out beside a stopped bus"},
    ]
    return A, 40.0, notes


SCENARIOS = {
    "demo_mix": {"title": "Demo mix: 4 episodes (40 s)", "builder": build_demo_mix},
}


def ground_truth_conflicts(actors: list[Actor], duration: float, pet_limit: float = 3.0) -> list[dict]:
    """True PET of every vulnerable-user pair whose ground paths cross (metric, exact)."""
    out = []
    ts = np.arange(0, duration + 1e-9, 0.02)
    paths = {}
    for a in actors:
        paths[a.gid] = [(float(t), a.pos(float(t))) for t in ts if a.present(float(t))]
    for i, a in enumerate(actors):
        for b in actors[i + 1:]:
            cats = {a.category, b.category}
            eligible = ("pedestrian" in cats and len(cats) == 2) or ("two_wheeler" in cats and cats & {"car", "bus"})
            if not eligible:
                continue
            crossings = polyline_crossings(paths[a.gid], paths[b.gid])
            if not crossings:
                continue
            c = min(crossings, key=lambda c: abs(c["time_a"] - c["time_b"]))
            pet = abs(c["time_a"] - c["time_b"])
            if pet <= pet_limit:
                out.append({"a": a.gid, "b": b.gid, "pet_s": round(pet, 3),
                            "t": round(min(c["time_a"], c["time_b"]), 2),
                            "point_m": [round(c["point"][0], 2), round(c["point"][1], 2)]})
    return out


# ---------------------------------------------------------------------------------- rendering
def _poly(pts3d):
    pts = [CAM.project(*p) for p in pts3d]
    return np.array([[int(round(p[0])), int(round(p[1]))] for p in pts], dtype=np.int32)


def _ground_quad(x0, x1, z0, z1):
    return _poly([(x0, 0, z0), (x1, 0, z0), (x1, 0, z1), (x0, 0, z1)])


def render_background() -> np.ndarray:
    img = np.zeros((H, W, 3), np.uint8)
    hz = int(CAM.cy - CAM.f * math.tan(math.radians(CAM.pitch_deg)))
    for y in range(H):  # dusk sky / far haze
        k = min(1.0, y / max(1, hz + 40))
        img[y, :] = (int(70 + 60 * k), int(52 + 40 * k), int(40 + 30 * k))
    cv2.fillPoly(img, [_ground_quad(-200, 200, FAR_WALK[1], 120)], (58, 66, 62))
    # Buildings behind the far footpath (school block).
    rng = random.Random(3)
    x = -60.0
    while x < 60:
        w = rng.uniform(6, 14)
        h = rng.uniform(5, 14)
        z = rng.uniform(22, 30)
        front = _poly([(x, 0, z), (x + w, 0, z), (x + w, h, z), (x, h, z)])
        shade = rng.randint(70, 105)
        cv2.fillPoly(img, [front], (shade + 10, shade, shade - 8))
        for wy in np.arange(1.2, h - 0.8, 2.0):
            for wx in np.arange(x + 0.8, x + w - 0.8, 1.8):
                win = _poly([(wx, wy, z - 0.01), (wx + 0.9, wy, z - 0.01), (wx + 0.9, wy + 1.0, z - 0.01), (wx, wy + 1.0, z - 0.01)])
                lit = rng.random() < 0.35
                cv2.fillPoly(img, [win], (120, 200, 235) if lit else (shade - 25, shade - 25, shade - 20))
        x += w + rng.uniform(0.5, 3)
    cv2.fillPoly(img, [_ground_quad(-200, 200, FAR_WALK[0], FAR_WALK[1])], (150, 158, 160))
    cv2.fillPoly(img, [_ground_quad(-200, 200, ROAD[0], ROAD[1])], (64, 62, 60))
    cv2.fillPoly(img, [_ground_quad(-200, 200, NEAR_WALK[0], NEAR_WALK[1])], (160, 168, 170))
    cv2.fillPoly(img, [_ground_quad(-200, 200, 0, NEAR_WALK[0])], (70, 92, 74))
    for z in (ROAD[0], ROAD[1]):  # curbs
        cv2.fillPoly(img, [_ground_quad(-200, 200, z - 0.15, z + 0.05)], (205, 210, 212))
    x = -60.0
    while x < 60:  # centre dashes
        cv2.fillPoly(img, [_ground_quad(x, x + 3, 13.42, 13.58)], (235, 235, 235))
        x += 6
    z = ROAD[0] + 0.3
    while z < ROAD[1] - 0.3:  # zebra bars
        cv2.fillPoly(img, [_ground_quad(CROSS_X[0], CROSS_X[1], z, z + 0.5)], (238, 240, 240))
        z += 1.0
    cv2.putText(img, "SCHOOL", tuple(_poly([(-4.2, 0, 8.4)])[0]), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (40, 200, 240), 2, cv2.LINE_AA)
    return img


def _draw_actor(img, a: Actor, t: float):
    if a.category == "pedestrian":
        L, Wd, Ht = DIMS[a.kind]
        x, z = a.pos(t)
        foot = CAM.project(x, 0, z)
        head = CAM.project(x, Ht, z)
        if not foot or not head:
            return
        hpx = foot[1] - head[1]
        wpx = max(4, int(hpx * 0.26))
        phase = math.sin(t * 9.0) if a.pos(t) != a.pos(t - 0.1) else 0
        fx, fy = int(foot[0]), int(foot[1])
        top = int(head[1] + hpx * 0.18)
        cv2.line(img, (fx, int(fy - hpx * 0.45)), (fx - int(wpx * 0.5 * phase), fy), (40, 40, 50), max(2, wpx // 3))
        cv2.line(img, (fx, int(fy - hpx * 0.45)), (fx + int(wpx * 0.5 * phase), fy), (40, 40, 50), max(2, wpx // 3))
        cv2.rectangle(img, (fx - wpx // 2, top), (fx + wpx // 2, int(fy - hpx * 0.42)), a.color, -1)
        cv2.circle(img, (fx, int(head[1] + hpx * 0.09)), max(3, int(hpx * 0.09)), (150, 190, 230), -1)
        cv2.ellipse(img, (fx, fy), (wpx // 2 + 2, max(2, wpx // 5)), 0, 0, 360, (30, 30, 30), -1)
        return
    c = a.corners(t)
    base, top = c[:4], c[4:]
    if a.kind == "two_wheeler":  # low body + rider torso instead of a full-height box
        top = [(p[0], 0.85, p[2]) for p in base]
    faces = [[base[i], base[(i + 1) % 4], top[(i + 1) % 4], top[i]] for i in range(4)]
    faces.sort(key=lambda f: -sum(p[2] for p in f))
    col = np.array(a.color, float)
    for k, face in enumerate(faces):
        shade = 0.55 + 0.15 * k
        cv2.fillPoly(img, [_poly(face)], tuple(int(v) for v in col * shade))
    cv2.fillPoly(img, [_poly(top)], tuple(int(min(255, v * 1.15)) for v in col))
    if a.kind in ("car", "bus"):  # windows band
        Ht = DIMS[a.kind][2]
        win = [(p[0], Ht * 0.62, p[2]) for p in base]
        win2 = [(p[0], Ht * 0.9, p[2]) for p in base]
        near = sorted(range(4), key=lambda i: base[i][2] + base[(i + 1) % 4][2])[0]
        i, j = near, (near + 1) % 4
        cv2.fillPoly(img, [_poly([win[i], win[j], win2[j], win2[i]])], (90, 60, 40))
    if a.kind == "two_wheeler":
        x, z = a.pos(t)
        hip = CAM.project(x - 0.15 * math.cos(a.heading(t)), 0.85, z)
        head = CAM.project(x, 1.62, z)
        if hip and head:
            r = max(3, int((hip[1] - head[1]) * 0.16))
            cv2.line(img, (int(hip[0]), int(hip[1])), (int(head[0]), int(head[1]) + r), (90, 70, 50), max(3, r))
            cv2.circle(img, (int(head[0]), int(head[1])), r + 1, (25, 25, 25), -1)
        for k in (-0.75, 0.75):  # wheels
            wx = x + k * math.cos(a.heading(t))
            wp = CAM.project(wx, 0.3, z)
            if wp:
                cv2.circle(img, (int(wp[0]), int(wp[1])), 5, (20, 20, 20), -1)


def render_frame(bg: np.ndarray, actors: list[Actor], t: float) -> np.ndarray:
    img = bg.copy()
    live = [a for a in actors if a.present(t)]
    live.sort(key=lambda a: -a.pos(t)[1])  # far first
    for a in live:
        _draw_actor(img, a, t)
    cv2.rectangle(img, (0, H - 34), (W, H), (20, 20, 24), -1)
    cv2.putText(img, f"SYNTHETIC SCENARIO  |  rendered, not real footage  |  t = {t:5.2f} s", (14, H - 11),
                cv2.FONT_HERSHEY_SIMPLEX, 0.6, (120, 220, 255), 1, cv2.LINE_AA)
    return img


# ---------------------------------------------------------------------------------- detector
def simulated_detections(actors: list[Actor], t: float, rng: random.Random) -> list[dict]:
    """Noisy detections from true boxes: jitter, confidence noise, misses, occlusion, false positives."""
    boxes = []
    for a in actors:
        if not a.present(t):
            continue
        b = a.box(t)
        if b is None:
            continue
        cb = (max(0, b[0]), max(0, b[1]), min(W, b[2]), min(H - 34, b[3]))
        if cb[2] - cb[0] < 6 or cb[3] - cb[1] < 6:
            continue
        area = (b[2] - b[0]) * (b[3] - b[1])
        vis_area = (cb[2] - cb[0]) * (cb[3] - cb[1])
        if vis_area / area < 0.5:
            continue
        boxes.append((a, cb, a.pos(t)[1]))
    out = []
    for a, b, depth in boxes:
        occl = 0.0
        for o, ob, od in boxes:
            if o is not a and od < depth:
                occl = max(occl, intersection_over_area(b, ob))
        if occl > 0.55 or rng.random() < 0.03:
            continue
        w, h = b[2] - b[0], b[3] - b[1]
        jit = [rng.gauss(0, 0.02 * w), rng.gauss(0, 0.02 * h), rng.gauss(0, 0.02 * w), rng.gauss(0, 0.015 * h)]
        nb = (b[0] + jit[0], b[1] + jit[1], b[2] + jit[2], b[3] + jit[3])
        conf = max(0.35, min(0.97, rng.gauss(0.82, 0.07))) * (1 - 0.5 * occl)
        out.append({"box": nb, "conf": round(conf, 3), "label": a.category, "gt_id": a.gid})
    if rng.random() < 0.01:
        x, y = rng.uniform(100, W - 140), rng.uniform(250, 600)
        out.append({"box": (x, y, x + 30, y + 70), "conf": 0.33, "label": "pedestrian", "gt_id": None})
    return out


# ---------------------------------------------------------------------------------- build
def generate(name: str, video_path: str, seed: int = 7) -> dict:
    """Render the scenario to an H.264 mp4 and return detections per frame + ground truth."""
    import imageio_ffmpeg

    spec = SCENARIOS[name]
    actors, duration, notes = spec["builder"]()
    bg = render_background()
    rng = random.Random(seed)
    n = int(duration * FPS)
    writer = imageio_ffmpeg.write_frames(video_path, (W, H), fps=FPS, codec="libx264", pix_fmt_in="bgr24",
                                         output_params=["-crf", "23", "-preset", "veryfast"], macro_block_size=8)
    writer.send(None)
    detections = []
    for i in range(n):
        t = i / FPS
        writer.send(np.ascontiguousarray(render_frame(bg, actors, t)))
        detections.append(simulated_detections(actors, t, rng))
    writer.close()
    gt = ground_truth_conflicts(actors, duration)
    zones = {  # normalised image coordinates of the road and the crossing
        "road": [_norm_poly(_ground_quad(-60, 60, ROAD[0], ROAD[1]))],
        "crossing": [_norm_poly(_ground_quad(CROSS_X[0] - 0.3, CROSS_X[1] + 0.3, ROAD[0], ROAD[1]))],
    }
    return {
        "scenario": name, "title": spec["title"], "fps": FPS, "width": W, "height": H, "duration": duration,
        "frames": n, "detections": detections, "ground_truth": gt, "zones": zones, "episodes": notes,
        "actors": [{"id": a.gid, "category": a.category, "t_in": a.t_in, "t_out": a.t_out} for a in actors],
        "noise_model": {"box_jitter": "2% of box size", "miss_rate": 0.03, "occlusion_drop": "covered > 55%",
                        "false_positive_rate_per_frame": 0.01, "confidence": "N(0.82, 0.07) clipped"},
    }


def _norm_poly(arr: np.ndarray) -> list[list[float]]:
    out = []
    for x, y in arr.tolist():
        out.append([round(min(max(x / W, -0.2), 1.2), 4), round(min(max(y / H, -0.2), 1.2), 4)])
    return out
