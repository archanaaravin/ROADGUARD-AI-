"""Same-origin map tile proxy for the Road Intelligence map.

Why this exists: browsers often fail to load OpenStreetMap tiles directly. The volunteer-run OSM
servers block requests without an acceptable Referer, rate-limit busy apps, and some school/office
networks and ad-blockers block tile hosts. Hosted dev environments (GitHub Codespaces, etc.) make this
worse. Fetching tiles on the server instead means the browser only ever talks to this app, and every
tile is cached on disk, so a map you have looked at once keeps working offline during a demo.

Providers are tried in order. Each is used within its public usage policy: a descriptive User-Agent,
low volume (one user, cached), and attribution shown on the map.
"""
from __future__ import annotations

import logging
import threading

from fastapi import APIRouter, HTTPException, Response

from ..config import settings

log = logging.getLogger("roadguard.tiles")
router = APIRouter(prefix="/api/tiles", tags=["map"])

PROVIDERS = {
    "osm": {
        "url": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        "attribution": "© OpenStreetMap contributors",
        "ext": "png",
    },
    "esri": {
        "url": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
        "attribution": "Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors",
        "ext": "jpg",
    },
}
ORDER = ("osm", "esri")
_USER_AGENT = f"RoadGuardAI/{settings.version} (research prototype; local demo tile cache)"
_lock = threading.Lock()
_client = None


def _http():
    global _client
    with _lock:
        if _client is None:
            import httpx
            _client = httpx.Client(timeout=8.0, follow_redirects=True, headers={"User-Agent": _USER_AGENT})
        return _client


def _valid(z: int, x: int, y: int) -> bool:
    return 0 <= z <= 19 and 0 <= x < 2 ** z and 0 <= y < 2 ** z


def _fetch(provider: str, z: int, x: int, y: int) -> bytes | None:
    p = PROVIDERS[provider]
    cache = settings.data_dir / "tiles" / provider / str(z) / str(x) / f"{y}.{p['ext']}"
    if cache.exists() and cache.stat().st_size > 0:
        return cache.read_bytes()
    try:
        r = _http().get(p["url"].format(z=z, x=x, y=y))
    except Exception as exc:  # network down, DNS, timeout
        log.info("tile %s %s/%s/%s failed: %s", provider, z, x, y, exc)
        return None
    ctype = r.headers.get("content-type", "")
    if r.status_code != 200 or not ctype.startswith("image/") or not r.content:
        log.info("tile %s %s/%s/%s refused: HTTP %s %s", provider, z, x, y, r.status_code, ctype)
        return None
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_bytes(r.content)
    return r.content


@router.get("/info")
def tiles_info():
    return {"providers": [{"key": k, "attribution": PROVIDERS[k]["attribution"]} for k in ORDER]}


@router.get("/{provider}/{z}/{x}/{y}")
def tile(provider: str, z: int, x: int, y: int):
    if provider not in PROVIDERS:
        raise HTTPException(404, "Unknown tile provider")
    if not _valid(z, x, y):
        raise HTTPException(404, "Tile out of range")
    data = _fetch(provider, z, x, y)
    if data is None:
        raise HTTPException(502, "Tile unavailable from this provider")
    media = "image/png" if PROVIDERS[provider]["ext"] == "png" else "image/jpeg"
    return Response(content=data, media_type=media, headers={"Cache-Control": "public, max-age=604800"})
