/**
 * Client-side geographic data bridge using existing authenticated /api/cad/site/* routes.
 * Respects Google Maps Platform licensing: imagery is fetched live via object URLs / headers
 * and NEVER persisted into the database or geometry.meta.studioV2.
 */
import { fitEnuPolygon } from "../document/migrate-v1.js";
import { buildPropertyIntelligence, canReconstructSingleFamily, classLabel } from "../document/property-intelligence.js";
import { PROVENANCE, createBuilding, createStarterOpenings } from "../document/schema.js";

const EARTH_CIRCUMFERENCE_M = 40075016.68557849;
const FEET_TO_M = 0.3048;

/** Exact Web Mercator ground size (meters) at latitude, zoom, and pixel dimensions. */
export function webMercatorGroundSizeM(lat, zoom, widthPx, heightPx) {
  const mPerPx = (EARTH_CIRCUMFERENCE_M * Math.cos((Number(lat) * Math.PI) / 180)) / (256 * 2 ** Number(zoom));
  return {
    widthM: Math.abs(mPerPx * Number(widthPx)),
    heightM: Math.abs(mPerPx * Number(heightPx)),
    metersPerPx: Math.abs(mPerPx),
  };
}

/** Convert (lat, lng) to local ENU meters (+X west, +Z north) relative to (originLat, originLng). */
export function latLngToEnu(lat, lng, originLat, originLng) {
  const latRad = (originLat * Math.PI) / 180;
  const northM = (lat - originLat) * 111319.49079327358;
  const eastM = (lng - originLng) * 111319.49079327358 * Math.cos(latRad);
  return { x: -eastM, z: northM };
}

/** Verify the 4 ENU corners of a PlaneGeometry(w, h) after rotateX(-pi/2) then rotateY(pi). */
export function aerialPlaneCornerEnu(widthM, heightM) {
  const hw = widthM / 2;
  const hd = heightM / 2;
  return {
    ne: { x: -hw, z: hd },
    nw: { x: hw, z: hd },
    sw: { x: hw, z: -hd },
    se: { x: -hw, z: -hd },
  };
}

/** Ensure polygon ring is CCW in ENU XZ (positive signed area) so outward wall normals point out. */
export function ensureCcw(pts = []) {
  if (pts.length < 3) return pts;
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.z - b.x * a.z;
  }
  return area2 < 0 ? [...pts].reverse() : pts;
}

async function fetchJson(url) {
  const r = await fetch(url, { credentials: "same-origin" });
  const data = await r.json().catch(() => null);
  return { ok: r.ok && Boolean(data?.success !== false), status: r.status, data };
}

export async function checkGoogleStatus() {
  const res = await fetchJson("/api/cad/site?status=1");
  return Boolean(res.data?.data?.google);
}

export async function geocodeAddressClient(query) {
  const res = await fetchJson(`/api/cad/site?q=${encodeURIComponent(query)}`);
  if (!res.ok || !res.data?.data) {
    throw new Error(res.data?.error || "No encontramos esa dirección.");
  }
  return res.data.data;
}

/**
 * Fetch calibrated aerial photo blob.
 * Prefers Google Maps Static API when configured & mode !== 'esri'; falls back to Esri World Imagery.
 */
export async function fetchAerialPhoto(lat, lng, { preference = "auto", googleConfigured = false } = {}) {
  const order =
    preference === "esri"
      ? ["esri"]
      : preference === "google"
        ? ["google", "esri"]
        : googleConfigured
          ? ["google", "esri"]
          : ["esri"];

  for (const source of order) {
    try {
      const url = `/api/cad/site/photo?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&source=${source}&maptype=satellite`;
      const r = await fetch(url, { credentials: "same-origin" });
      if (!r.ok) continue;
      const blob = await r.blob();
      if (blob.size < 2000) continue;
      const actualSource = r.headers.get("X-Site-Source") || source;
      const zoom = Number(r.headers.get("X-Site-Zoom")) || (actualSource === "google" ? 20 : 19);
      const widthPx = Number(r.headers.get("X-Site-Width-Px")) || (actualSource === "google" ? 640 : 960);
      const heightPx = Number(r.headers.get("X-Site-Height-Px")) || (actualSource === "google" ? 426 : 640);
      const attribution = r.headers.get("X-Site-Attribution") || (actualSource === "google" ? "Google Maps" : "Esri World Imagery");
      const { widthM, heightM } = webMercatorGroundSizeM(lat, zoom, widthPx, heightPx);
      const objectUrl = URL.createObjectURL(blob);
      return { ok: true, objectUrl, source: actualSource, zoom, widthPx, heightPx, widthM, heightM, attribution };
    } catch {
      // Try next fallback
    }
  }
  return { ok: false, error: "Imagen aérea no disponible para esta dirección." };
}

export async function fetchStreetViewMeta(lat, lng) {
  const res = await fetchJson(`/api/cad/site/streetview?meta=1&lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
  const d = res.data?.data || res.data;
  if (!d?.ok && !d?.panoId) return { available: false };
  return {
    available: true,
    panoId: d.panoId || "",
    date: d.date || "",
    heading: Number(d.heading) || 0,
    copyright: d.copyright || "© Google",
    location: d.location || null,
  };
}

export function streetViewImageUrl(lat, lng, heading = 0, { width = 640, height = 380, fov = 80 } = {}) {
  return `/api/cad/site/streetview?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&heading=${Math.round(heading)}&w=${width}&h=${height}&fov=${fov}`;
}

function ringToEnu(ring = [], originLat, originLng) {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const first = ring[0];
  const isLngLat = Array.isArray(first) && Number(first[0]) < 0 && Number(first[1]) > 0;
  const pts = ring
    .map((pt) => {
      if (Array.isArray(pt) && pt.length >= 2) {
        const lat = isLngLat ? Number(pt[1]) : Number(pt[0]);
        const lng = isLngLat ? Number(pt[0]) : Number(pt[1]);
        return latLngToEnu(lat, lng, originLat, originLng);
      }
      if (Number.isFinite(pt?.lat) && Number.isFinite(pt?.lng)) {
        return latLngToEnu(pt.lat, pt.lng, originLat, originLng);
      }
      return null;
    })
    .filter(Boolean);
  if (pts.length > 3) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (Math.hypot(a.x - b.x, a.z - b.z) < 0.45) pts.pop();
  }
  // Remove nearly-collinear redundant vertices so 5-point rectangles become clean 4-point rects
  if (pts.length >= 5) {
    const cleaned = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const cur = pts[i];
      const next = pts[(i + 1) % pts.length];
      const v1x = cur.x - prev.x;
      const v1z = cur.z - prev.z;
      const v2x = next.x - cur.x;
      const v2z = next.z - cur.z;
      const l1 = Math.hypot(v1x, v1z);
      const l2 = Math.hypot(v2x, v2z);
      if (l1 < 0.25 || l2 < 0.25) continue;
      const cross = Math.abs(v1x * v2z - v1z * v2x) / (l1 * l2);
      if (cross > 0.04) cleaned.push(cur);
    }
    if (cleaned.length >= 3) return ensureCcw(cleaned);
  }
  return ensureCcw(pts);
}

/**
 * Query permitted building footprints (OSM, USA Structures, Microsoft, County GIS).
 * Matches GET /api/cad/site/footprint?lat=&lng=&address= response shape: { data: { candidates, source, attribution, license } }.
 * NEVER silently inserts a generic house when no footprint is returned.
 */
function observedFootprintFromCandidate(candidate, lat, lng, classification) {
  const enu = ringToEnu(candidate.ring, lat, lng);
  if (enu.length < 3) return null;
  const fit = fitEnuPolygon(enu);
  const neighbor = !candidate.contains && Number(candidate.distanceM) > 14;
  return {
    id: candidate.id || "",
    role: neighbor ? "neighbor" : "observed",
    buildingClass: classification?.buildingClass || "unknown",
    widthM: fit.widthM,
    depthM: fit.depthM,
    distanceM: Number(candidate.distanceM) || 0,
    footprint: ensureCcw(fit.local),
    transform: { x: fit.cx, z: fit.cz, rotationRad: fit.rotationRad },
  };
}

function massingFromCandidate(candidate, lat, lng, classification, intelligence, { garage = false } = {}) {
  const enu = ringToEnu(candidate.ring, lat, lng);
  if (enu.length < 3) return null;
  const fit = fitEnuPolygon(enu);
  const hasHeight = classification?.heightFt != null && classification.heightFt > 6;
  const knownStories = classification?.stories;
  const wallHeightM = hasHeight
    ? Math.min(7.5, Math.max(2.4, Number(classification.heightFt) * FEET_TO_M * 0.7))
    : 2.75;
  const stories = knownStories === 2 || (hasHeight && Number(classification.heightFt) >= 21) ? 2 : 1;
  const roofKnown = candidate.roofType === "hip" || candidate.roofType === "flat" || candidate.roofType === "gable";
  const roofType = roofKnown ? candidate.roofType : "gable";
  const srcLabel = candidate.footprintAttribution || intelligence.attribution || candidate.geometrySource || "Fuente pública";
  const evidence = {
    ...(intelligence.evidence || {}),
    roof: roofKnown
      ? intelligence.evidence?.roof
      : {
          value: "gable",
          provenance: PROVENANCE.ESTIMATED,
          source: srcLabel,
          confidence: "low",
          note: "Techo a dos aguas estimado para la masa visual. No es una forma verificada.",
        },
    garage: garage
      ? {
          value: true,
          provenance: PROVENANCE.ESTIMATED,
          source: srcLabel,
          confidence: classification?.confidence || "low",
          note: "Cochera clasificada por señales de la fuente.",
        }
      : intelligence.evidence?.garage,
  };

  return createBuilding({
    id: candidate.id || undefined,
    name: candidate.name || (garage ? "Cochera / Estructura" : classLabel(classification?.buildingClass)),
    role: garage ? "garage" : "primary",
    widthM: fit.widthM,
    depthM: fit.depthM,
    footprint: ensureCcw(fit.local),
    transform: { x: fit.cx, z: fit.cz, rotationRad: fit.rotationRad },
    wallHeightM,
    stories,
    roof: { type: roofType, pitch: 6, overhangM: 0.4, ridgeAxis: "x", gutters: true },
    openings: [],
    porch: { enabled: false, wallIndex: 2, widthM: 2.2, depthM: 1.4, canopy: true, offsetRatio: 0.5 },
    source: hasHeight ? `${srcLabel} · altura ${classification.heightFt} ft` : `${srcLabel} · sin fachada medida`,
    provenance: PROVENANCE.ESTIMATED,
    isMassingOnly: true,
    buildingClass: classification?.buildingClass || "unknown",
    evidence,
    visualConfidence: intelligence.confidence?.visualReconstruction || { level: "low", note: "Masa visual estimada." },
    measurementProvenance: PROVENANCE.ESTIMATED,
  });
}

/**
 * Query permitted building footprints and classify them before any Studio reconstruction.
 * A missing, unknown, or non-single-family footprint never becomes a generic house.
 */
export async function fetchTerrainGrid(lat, lng) {
  const res = await fetchJson(`/api/cad/site/terrain?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
  return res.data?.data || {
    elevationSource: "flat-estimated",
    status: "unavailable",
    coverage: "unavailable",
    provenance: "no-disponible",
    reason: "USGS 3DEP no respondió. El terreno permanece plano estimado.",
    grid: null,
  };
}

export async function fetchPropertyBuildings(lat, lng, address = "") {
  const url = `/api/cad/site/studio-footprint?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&address=${encodeURIComponent(address)}`;
  const res = await fetchJson(url);
  const payload = res.data?.data || {};
  const rawCandidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const attribution = payload.attribution || payload.source || "";
  const license = payload.license || "";
  const intelligence = buildPropertyIntelligence({
    candidates: rawCandidates,
    attempts: payload.attempts || [],
    attribution,
    license,
    geometrySource: payload.geometrySource || "",
    comparison: payload.comparison || null,
    neighbors: payload.neighbors || [],
    enrichment: payload.enrichment || [],
  });

  const observedFootprints = rawCandidates
    .map((candidate) => {
      const classification = intelligence.buildings.find((item) => item.id === candidate.id);
      return observedFootprintFromCandidate(candidate, lat, lng, classification);
    })
    .filter(Boolean);
  intelligence.observedFootprints = observedFootprints;

  const primary = rawCandidates.find((c) => c.contains) || rawCandidates.find((c) => (c.distanceM ?? 999) <= 14) || null;
  if (rawCandidates.length && !primary) {
    intelligence.outcome = "uncertain";
    intelligence.reconstructSingleFamily = false;
    intelligence.primaryClass = intelligence.primaryClass || "unknown";
    intelligence.missingEvidence = [...new Set([...(intelligence.missingEvidence || []), "property-match"])];
  }
  const buildings = [];
  if (primary && canReconstructSingleFamily(intelligence.primary)) {
    const house = massingFromCandidate(primary, lat, lng, intelligence.primary, intelligence);
    if (house) buildings.push(house);
    if (intelligence.garage) {
      const garageCandidate = rawCandidates.find((item) => item.id === intelligence.garage.id);
      if (garageCandidate) {
        const garage = massingFromCandidate(garageCandidate, lat, lng, intelligence.garage, intelligence, { garage: true });
        if (garage) buildings.push(garage);
      }
    }
  }

  const footprintFound = rawCandidates.length > 0;
  return {
    buildings,
    propertyIntelligence: intelligence,
    footprintStatus: footprintFound ? "found" : "not-found",
    footprintSummary: {
      status: footprintFound ? "found" : "not-found",
      source: primary?.footprintAttribution || attribution || primary?.geometrySource || (footprintFound ? "Fuente pública" : "Ninguna fuente pública devolvió huella"),
      attribution,
      license,
      count: rawCandidates.length,
      reconstructedCount: buildings.length,
      primarySqFt: primary?.areaSqFt || rawCandidates[0]?.areaSqFt || 0,
      heightFt: intelligence.primary?.heightFt ?? null,
      stories: intelligence.primary?.stories ?? null,
      pointCount: Math.max(0, ((primary || rawCandidates[0])?.ring?.length || 1) - 1),
      propertyMatch: Boolean(primary),
      buildingClass: intelligence.primaryClass,
      outcome: intelligence.outcome,
      attempts: intelligence.attempts,
      neighborCount: Array.isArray(intelligence.neighbors) ? intelligence.neighbors.length : 0,
    },
  };
}

/** Explicit contractor-triggered helper to insert an editable estimated starter house when no footprint exists. */
export function createEditableStarterHouse({ x = 0, z = 0, withStarterFacade = false } = {}) {
  return createBuilding({
    name: "Casa estimada (editable)",
    role: "primary",
    widthM: 12.2,
    depthM: 7.9,
    transform: { x, z, rotationRad: 0 },
    wallHeightM: 2.75,
    stories: 1,
    roof: { type: "gable", pitch: 6, overhangM: 0.45, ridgeAxis: "x", gutters: true },
    openings: withStarterFacade ? createStarterOpenings("primary") : [],
    porch: { enabled: withStarterFacade, wallIndex: 2, widthM: 2.2, depthM: 1.4, canopy: true, offsetRatio: 0.5 },
    source: "Plantilla manual estimada (ajusta sobre la referencia aérea)",
    provenance: PROVENANCE.ESTIMATED,
    isMassingOnly: !withStarterFacade,
  });
}

export async function checkTiles3dStatus() {
  const res = await fetchJson("/api/cad/site/tiles3d?fast=1");
  return res.data?.data || { ok: false, message: "Contexto 3D no disponible" };
}
