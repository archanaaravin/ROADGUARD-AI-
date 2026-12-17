// Screen 9 — Road Intelligence: user-reported hazards on OpenStreetMap (kept separate from AI video events).
import { api } from "../api.js";
import { icon, esc, toast, fmt } from "../ui.js";

const COLORS = { pothole: "#f5a524", missing_crossing: "#f43f5e", faded_markings: "#fbbf24", blind_corner: "#c084fc", parked_vehicles: "#60a5fa",
  poor_lighting: "#94a3b8", speeding: "#fb7185", broken_footpath: "#22d3ee", waterlogging: "#38bdf8", other: "#e2e8f0" };
const SIMULATED = { lat: 13.0827, lng: 80.2707, label: "Simulated location (Chennai)" };

export async function render(view) {
  const cats = await api.get("/api/hazards/categories");
  let filters = { category: "", verification: "" };
  let me = null, layer = null, pending = null;

  view.innerHTML = `
  <div class="split">
    <div class="card reveal" style="padding:10px">
      <div id="map"></div>
      <div class="row" style="margin-top:10px;justify-content:space-between">
        <span class="tiny dim" id="loc-src">Location: not requested</span>
        <span class="tiny dim">Click the map to report a hazard at that point.</span>
      </div>
    </div>
    <div class="stack">
      <div class="card spot reveal">
        <div class="card-head"><div class="card-title">${icon("locate")} Location</div></div>
        <div class="row"><button class="btn sm primary" id="locate">${icon("locate")} Use my location</button><button class="btn sm" id="sim">Use simulated location</button></div>
        <p class="tiny dim" style="margin-top:8px">Your browser asks permission first. If it is denied or unavailable, a clearly labelled simulated location is used instead. Location is only used to place reports you submit.</p>
      </div>
      <div class="card spot hud reveal" id="form-card"><div class="card-head"><div class="card-title">${icon("map")} Report a hazard</div></div>
        <div class="stack">
          <div class="small muted" id="pt">Click the map or use your location to choose a point.</div>
          <div class="field"><label for="h-cat">Category</label><select id="h-cat">${cats.map((c) => `<option value="${c}">${c.replace(/_/g, " ")}</option>`).join("")}</select></div>
          <div class="field"><label for="h-desc">Description</label><textarea id="h-desc" maxlength="1000" placeholder="e.g. zebra markings faded near the school gate"></textarea></div>
          <button class="btn primary" id="h-save" disabled>${icon("check")} Submit report</button>
        </div></div>
      <div class="card reveal">
        <div class="card-head"><div class="card-title">${icon("layers")} Reports</div><span class="tiny dim" id="h-count"></span></div>
        <div class="row" style="margin-bottom:10px"><select id="f-cat" style="width:auto"><option value="">All categories</option>${cats.map((c) => `<option value="${c}">${c.replace(/_/g, " ")}</option>`).join("")}</select>
          <select id="f-ver" style="width:auto"><option value="">Any status</option><option value="unverified">Unverified</option><option value="verified">Verified</option><option value="rejected">Rejected</option></select></div>
        <div class="ev-list" id="h-list" style="max-height:330px;overflow:auto"></div>
      </div>
      <div class="notice">${icon("info")}<div>Only <b>user-reported hazards</b> appear on this map. AI video events are not placed here, because the analysed videos carry no reliable location metadata; giving them coordinates would be invented precision.</div></div>
    </div>
  </div>`;

  const map = L.map("map", { zoomControl: true }).setView([SIMULATED.lat, SIMULATED.lng], 13);
  const tiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
  let tileErrors = 0;
  tiles.on("tileerror", () => { if (++tileErrors === 4) toast("Map tiles could not load (offline?). Reports still work; markers are shown on a blank map.", "info", 7000); });
  setTimeout(() => map.invalidateSize(), 200);
  layer = L.layerGroup().addTo(map);
  const pin = (color, cls = "hz-pin") => L.divIcon({ className: "", html: `<div class="${cls}" style="color:${color}"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] });

  const choose = (lat, lng, source) => {
    pending = { lat, lng, source };
    view.querySelector("#pt").innerHTML = `Point: <span class="mono">${lat.toFixed(5)}, ${lng.toFixed(5)}</span> · ${source === "gps" ? "your device location" : source === "simulated" ? "simulated location" : "picked on map"}`;
    view.querySelector("#h-save").disabled = false;
  };
  map.on("click", (e) => choose(e.latlng.lat, e.latlng.lng, "manual"));
  const setMe = (lat, lng, label) => {
    me && map.removeLayer(me);
    me = L.marker([lat, lng], { icon: pin("#22d3ee", "me-pin") }).addTo(map).bindPopup(label);
    map.setView([lat, lng], 16);
    view.querySelector("#loc-src").textContent = `Location: ${label}`;
  };
  view.querySelector("#sim").addEventListener("click", () => { setMe(SIMULATED.lat, SIMULATED.lng, SIMULATED.label); choose(SIMULATED.lat, SIMULATED.lng, "simulated"); });
  view.querySelector("#locate").addEventListener("click", () => {
    if (!navigator.geolocation) { toast("Geolocation unavailable, using the simulated location.", "info"); return view.querySelector("#sim").click(); }
    navigator.geolocation.getCurrentPosition((p) => { setMe(p.coords.latitude, p.coords.longitude, `Your location (±${Math.round(p.coords.accuracy)} m)`); choose(p.coords.latitude, p.coords.longitude, "gps"); },
      (err) => { toast(`Location not available (${err.message}). Using the simulated location.`, "info", 6000); view.querySelector("#sim").click(); }, { enableHighAccuracy: true, timeout: 10000 });
  });
  view.querySelector("#h-save").addEventListener("click", async () => {
    if (!pending) return;
    try {
      await api.post("/api/hazards", { lat: pending.lat, lng: pending.lng, category: view.querySelector("#h-cat").value, description: view.querySelector("#h-desc").value, location_source: pending.source });
      toast("Hazard report saved.", "ok"); view.querySelector("#h-desc").value = ""; load();
    } catch (e) { toast(e.message, "err"); }
  });
  view.querySelector("#f-cat").addEventListener("change", (e) => { filters.category = e.target.value; load(); });
  view.querySelector("#f-ver").addEventListener("change", (e) => { filters.verification = e.target.value; load(); });

  async function load() {
    const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    const hz = await api.get(`/api/hazards?${q}`);
    layer.clearLayers();
    view.querySelector("#h-count").textContent = `${hz.length} shown`;
    hz.forEach((h) => {
      const m = L.marker([h.lat, h.lng], { icon: pin(COLORS[h.category] || "#e2e8f0") }).addTo(layer);
      m.bindPopup(`<b>${esc(h.category.replace(/_/g, " "))}</b><br>${esc(h.description || "No description")}<br><span style="color:#64748f;font-size:11px">${fmt.date(h.created_at)} · ${h.location_source} · user report · ${h.verification}</span>`);
    });
    view.querySelector("#h-list").innerHTML = hz.length ? hz.map((h) => `
      <div class="ev-item" style="grid-template-columns:auto 1fr auto" data-h="${h.id}">
        <span class="sev-bar" style="background:${COLORS[h.category]}"></span>
        <div style="min-width:0"><div class="t">${esc(h.category.replace(/_/g, " "))}</div><div class="meta">${esc(h.description || "—")} · ${fmt.date(h.created_at)} · ${h.location_source}</div></div>
        <div class="row" style="gap:4px;flex-wrap:nowrap">
          <button class="btn sm ${h.verification === "verified" ? "active" : ""}" data-v="verified" title="Mark verified">${icon("check")}</button>
          <button class="btn sm ${h.verification === "rejected" ? "active" : ""}" data-v="rejected" title="Mark rejected">${icon("x")}</button>
          <button class="btn sm ghost" data-del title="Delete">${icon("trash")}</button></div>
      </div>`).join("") : `<div class="small dim" style="padding:12px">No reports yet.</div>`;
    view.querySelectorAll("[data-h]").forEach((row) => {
      const id = row.dataset.h, h = hz.find((x) => String(x.id) === id);
      row.addEventListener("click", (e) => { if (!e.target.closest("button")) map.setView([h.lat, h.lng], 17); });
      row.querySelectorAll("[data-v]").forEach((b) => b.addEventListener("click", async () => { try { await api.patch(`/api/hazards/${id}`, { verification: b.dataset.v }); load(); } catch (e) { toast(e.message, "err"); } }));
      row.querySelector("[data-del]").addEventListener("click", async () => { if (!confirm("Delete this report?")) return; await api.del(`/api/hazards/${id}`); load(); });
    });
  }
  await load();
  return () => map.remove();
}
