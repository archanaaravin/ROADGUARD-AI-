// Screen 09 — Road hazard map: people pin hazards on a real map. Kept separate from AI video alerts.
//
// Map fix: tiles are loaded through this app's own server (/api/tiles/...), not straight from
// openstreetmap.org. Browsers were failing to load OSM tiles directly (OSM blocks or rate-limits many
// requests, and school/office networks or ad-blockers often block tile hosts), which left the map blank.
// The server tries OpenStreetMap, then Esri, and caches every tile, so a map viewed once also works offline.
import { api } from "../api.js";
import { icon, esc, toast, fmt } from "../ui.js";
import { t, tmap } from "../i18n.js";

const COLORS = { pothole: "#d98e04", missing_crossing: "#c9302c", faded_markings: "#e0560f", blind_corner: "#9b6bc9", parked_vehicles: "#3f8fd2",
  poor_lighting: "#5c584d", speeding: "#a8231f", broken_footpath: "#2f7d4f", waterlogging: "#2c5d8a", other: "#8d887a" };
const CAT_LABEL = tmap({ pothole: "Pothole", missing_crossing: "Missing crossing", faded_markings: "Faded road markings", blind_corner: "Blind corner",
  parked_vehicles: "Parked vehicles blocking view", poor_lighting: "Poor street lighting", speeding: "Frequent speeding", broken_footpath: "Broken footpath",
  waterlogging: "Waterlogging", other: "Other" });
const VER = tmap({ unverified: "Unverified", verified: "Verified", rejected: "Rejected" });
const SRC = tmap({ gps: "device location", simulated: "simulated location", manual: "picked on the map" });
const SIMULATED = { lat: 13.0827, lng: 80.2707 };

// Tile sources, tried in order. The first two go through our server; the last is a direct browser fallback.
const TILE_SOURCES = [
  { url: "/api/tiles/osm/{z}/{x}/{y}", attribution: "© OpenStreetMap contributors" },
  { url: "/api/tiles/esri/{z}/{x}/{y}", attribution: "Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors" },
  { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", attribution: "Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors" },
];

export async function render(view) {
  if (!window.L) {
    view.innerHTML = `<div class="card"><div class="notice amber">${icon("info")}<div>${t("The map library did not load. Check that frontend/vendor/leaflet/leaflet.js exists, then refresh.")}</div></div></div>`;
    return;
  }
  const cats = await api.get("/api/hazards/categories");
  let filters = { category: "", verification: "" };
  let me = null, layer = null, pending = null;

  view.innerHTML = `
  <div class="split">
    <div class="card reveal" style="padding:12px">
      <div class="map-wrap"><div id="map"></div><div class="map-status hidden" id="map-status"></div></div>
      <div class="row" style="margin-top:10px;justify-content:space-between;padding:0 4px">
        <span class="tiny dim" id="loc-src">${t("Location: not requested")}</span>
        <span class="tiny dim">${t("Click anywhere on the map to report a hazard there.")}</span>
      </div>
    </div>
    <div class="stack">
      <div class="card reveal" id="form-card">
        <div class="card-head"><div class="card-title">${t("Report a hazard")}</div></div>
        <div class="row" style="margin-bottom:14px"><button class="btn sm dark" id="locate">${icon("locate")} ${t("Use my location")}</button><button class="btn sm" id="sim">${t("Use simulated location")}</button></div>
        <div class="stack" style="gap:14px">
          <div class="small muted" id="pt">${t("Click the map or use a location to choose a point.")}</div>
          <div class="field"><label for="h-cat">${t("What is the problem?")}</label><select id="h-cat">${cats.map((c) => `<option value="${c}">${CAT_LABEL[c] || c.replace(/_/g, " ")}</option>`).join("")}</select></div>
          <div class="field"><label for="h-desc">${t("Description")}</label><textarea id="h-desc" maxlength="1000" placeholder="${t("e.g. zebra markings faded near the school gate")}"></textarea></div>
          <button class="btn primary" id="h-save" disabled>${icon("check")} ${t("Submit report")}</button>
          <p class="tiny dim">${t("Your browser asks before sharing your location. If you say no, a clearly labelled simulated location in Chennai is used.")}</p>
        </div>
      </div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${t("Reports")}</div><span class="card-sub" id="h-count"></span></div>
        <div class="row" style="margin-bottom:12px"><select id="f-cat" style="width:auto;height:34px;font-size:13px"><option value="">${t("All categories")}</option>${cats.map((c) => `<option value="${c}">${CAT_LABEL[c] || c}</option>`).join("")}</select>
          <select id="f-ver" style="width:auto;height:34px;font-size:13px"><option value="">${t("Any status")}</option>${["unverified", "verified", "rejected"].map((v) => `<option value="${v}">${VER[v]}</option>`).join("")}</select></div>
        <div class="ev-list" id="h-list" style="max-height:340px;overflow:auto"></div>
      </div>
      <div class="notice">${icon("info")}<div>${t("Only <b>reports from people</b> appear on this map. AI video alerts are not placed here, because the videos carry no reliable GPS location.")}</div></div>
    </div>
  </div>`;

  const map = L.map("map", { zoomControl: true }).setView([SIMULATED.lat, SIMULATED.lng], 13);
  const status = view.querySelector("#map-status");
  const showStatus = (msg) => { status.innerHTML = msg ? `${icon("info")}<span>${msg}</span>` : ""; status.classList.toggle("hidden", !msg); };

  // Try each tile source; switch to the next one if most tiles of the current one fail.
  let srcIdx = 0, tiles = null, ok = 0, bad = 0;
  const useSource = (i) => {
    srcIdx = i; ok = 0; bad = 0;
    tiles && map.removeLayer(tiles);
    const s = TILE_SOURCES[i];
    tiles = L.tileLayer(s.url, { maxZoom: 19, attribution: s.attribution, crossOrigin: false }).addTo(map);
    tiles.on("tileload", () => { ok++; if (ok === 1) showStatus(""); });
    tiles.on("tileerror", () => {
      bad++;
      if (bad >= 4 && ok === 0) {
        if (srcIdx + 1 < TILE_SOURCES.length) useSource(srcIdx + 1);
        else showStatus(t("Map images could not load (no internet?). Reports still work and pins still show."));
      }
    });
  };
  useSource(0);

  // Leaflet must know the real size of its box; re-measure whenever the layout changes.
  const ro = new ResizeObserver(() => map.invalidateSize());
  ro.observe(view.querySelector("#map"));
  setTimeout(() => map.invalidateSize(), 250);

  layer = L.layerGroup().addTo(map);
  const pin = (color, cls = "hz-pin") => L.divIcon({ className: "", html: `<div class="${cls}" style="color:${color}"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] });

  const choose = (lat, lng, source) => {
    pending = { lat, lng, source };
    view.querySelector("#pt").innerHTML = `${t("Point:")} <span class="mono">${lat.toFixed(5)}, ${lng.toFixed(5)}</span> · ${SRC[source]}`;
    view.querySelector("#h-save").disabled = false;
  };
  map.on("click", (e) => choose(e.latlng.lat, e.latlng.lng, "manual"));
  const setMe = (lat, lng, label) => {
    me && map.removeLayer(me);
    me = L.marker([lat, lng], { icon: pin("#e0560f", "me-pin") }).addTo(map).bindPopup(label);
    map.setView([lat, lng], 16);
    view.querySelector("#loc-src").textContent = `${t("Location:")} ${label}`;
  };
  view.querySelector("#sim").addEventListener("click", () => { setMe(SIMULATED.lat, SIMULATED.lng, t("Simulated location (Chennai)")); choose(SIMULATED.lat, SIMULATED.lng, "simulated"); });
  view.querySelector("#locate").addEventListener("click", () => {
    if (!navigator.geolocation) { toast(t("Location is not available, so the simulated location is used."), "info"); return view.querySelector("#sim").click(); }
    navigator.geolocation.getCurrentPosition((p) => { setMe(p.coords.latitude, p.coords.longitude, t("Your location (±{m} m)", { m: Math.round(p.coords.accuracy) })); choose(p.coords.latitude, p.coords.longitude, "gps"); },
      () => { toast(t("Location is not available, so the simulated location is used."), "info", 6000); view.querySelector("#sim").click(); }, { enableHighAccuracy: true, timeout: 10000 });
  });
  view.querySelector("#h-save").addEventListener("click", async () => {
    if (!pending) return;
    try {
      await api.post("/api/hazards", { lat: pending.lat, lng: pending.lng, category: view.querySelector("#h-cat").value, description: view.querySelector("#h-desc").value, location_source: pending.source });
      toast(t("Hazard report saved."), "ok"); view.querySelector("#h-desc").value = ""; load();
    } catch (e) { toast(e.message, "err"); }
  });
  view.querySelector("#f-cat").addEventListener("change", (e) => { filters.category = e.target.value; load(); });
  view.querySelector("#f-ver").addEventListener("change", (e) => { filters.verification = e.target.value; load(); });

  async function load() {
    const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    const hz = await api.get(`/api/hazards?${q}`);
    layer.clearLayers();
    view.querySelector("#h-count").textContent = t("{n} shown", { n: hz.length });
    hz.forEach((h) => {
      const m = L.marker([h.lat, h.lng], { icon: pin(COLORS[h.category] || "#8d887a") }).addTo(layer);
      m.bindPopup(`<b>${esc(CAT_LABEL[h.category] || h.category)}</b><br>${esc(h.description || t("No description"))}<br><span style="color:#8d887a;font-size:11px">${fmt.date(h.created_at)} · ${SRC[h.location_source] || h.location_source} · ${VER[h.verification]}</span>`);
    });
    view.querySelector("#h-list").innerHTML = hz.length ? hz.map((h) => `
      <div class="ev-item" style="grid-template-columns:auto 1fr auto" data-h="${h.id}">
        <span class="sev-bar" style="background:${COLORS[h.category]}"></span>
        <div style="min-width:0"><div class="t">${esc(CAT_LABEL[h.category] || h.category)}</div><div class="meta">${esc(h.description || "—")} · ${VER[h.verification]}</div></div>
        <div class="row" style="gap:4px;flex-wrap:nowrap">
          <button class="btn sm icon ${h.verification === "verified" ? "active" : ""}" data-v="verified" title="${t("Mark verified")}">${icon("check")}</button>
          <button class="btn sm icon ${h.verification === "rejected" ? "active" : ""}" data-v="rejected" title="${t("Mark rejected")}">${icon("x")}</button>
          <button class="btn sm ghost icon" data-del title="${t("Delete")}">${icon("trash")}</button></div>
      </div>`).join("") : `<div class="small dim" style="padding:12px">${t("No reports yet. Click the map to add the first one.")}</div>`;
    view.querySelectorAll("[data-h]").forEach((row) => {
      const id = row.dataset.h, h = hz.find((x) => String(x.id) === id);
      row.addEventListener("click", (e) => { if (!e.target.closest("button")) map.setView([h.lat, h.lng], 17); });
      row.querySelectorAll("[data-v]").forEach((b) => b.addEventListener("click", async () => { try { await api.patch(`/api/hazards/${id}`, { verification: b.dataset.v }); load(); } catch (e) { toast(e.message, "err"); } }));
      row.querySelector("[data-del]").addEventListener("click", async () => { if (!confirm(t("Delete this report?"))) return; await api.del(`/api/hazards/${id}`); load(); });
    });
  }
  await load();
  return () => { ro.disconnect(); map.remove(); };
}
