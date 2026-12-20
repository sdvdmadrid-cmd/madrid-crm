/**
 * Permitted building footprints, in order:
 * OpenStreetMap, USA Structures, Microsoft, then a county lidar adapter when the point is inside that county.
 * Google imagery is not a source. Every polygon from these sources stays estimated.
 */

import { gunzipSync } from "node:zlib";
import { distanceToRingM, ringAreaM2 } from "./cad-footprint.js";
import { FOOTPRINT_SOURCES, selectPropertyFootprints } from "./cad-reconstruct.js";
import { fetchFootprints } from "./cad-site-osm.js";

export const USA_STRUCTURES_QUERY = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0/query";
export const MICROSOFT_INDEX_URL = "https://bfppub.blob.core.windows.net/$web/2026-11-12/dataset-links.csv";
const MAX_MICROSOFT_TILE_BYTES = 12 * 1024 * 1024;
export const SEARCH_RADIUS_M = 50;

const COUNTY_ADAPTERS = [
  {
    id: "cook-il",
    bbox: { minLat: 41.46, maxLat: 42.17, minLng: -88.27, maxLng: -87.52 },
    url: "https://gis12.cookcountyil.gov/arcgis/rest/services/buildingFootprint_2022/MapServer/0/query",
    outFields: "OBJECTID,GlobalID,Area_SQFT,Height",
    attribution: "Cook County Building Footprints 2022",
    license: "Cook County open data, as-is",
  },
];

/** Published USA Structures scope: states and territories. A point outside these boxes is not sent to that service. */
const USA_STRUCTURES_REGIONS = [
  { minLat: 24.0, maxLat: 49.6, minLng: -125.0, maxLng: -66.5 },
  { minLat: 51.0, maxLat: 71.6, minLng: -180, maxLng: -129 },
  { minLat: 51.0, maxLat: 55.0, minLng: 170, maxLng: 180 },
  { minLat: 18.8, maxLat: 22.4, minLng: -160.4, maxLng: -154.7 },
  { minLat: 17.8, maxLat: 18.6, minLng: -67.4, maxLng: -65.2 },
  { minLat: 17.6, maxLat: 18.5, minLng: -65.2, maxLng: -64.5 },
  { minLat: 13.2, maxLat: 13.7, minLng: 144.6, maxLng: 145.0 },
  { minLat: 14.0, maxLat: 20.6, minLng: 145.0, maxLng: 146.2 },
  { minLat: -14.5, maxLat: -14.1, minLng: -171.0, maxLng: -169.3 },
];

function inBox(lat, lng, box) {
  return lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng;
}

export function usaStructuresCovers(lat, lng) {
  return USA_STRUCTURES_REGIONS.some((box) => inBox(lat, lng, box));
}

let microsoftIndexCache = null;

export function resetFootprintSourceCache() {
  microsoftIndexCache = null;
}

export function quadkeyFromLatLng(lat, lng, zoom = 9) {
  const latRad = (lat * Math.PI) / 180;
  const n = 2 ** zoom;
  let x = Math.floor(((lng + 180) / 360) * n);
  let y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  x = Math.max(0, Math.min(n - 1, x));
  y = Math.max(0, Math.min(n - 1, y));
  let key = "";
  for (let i = zoom; i > 0; i -= 1) {
    let digit = 0;
    const mask = 1 << (i - 1);
    if ((x & mask) !== 0) digit += 1;
    if ((y & mask) !== 0) digit += 2;
    key += digit;
  }
  return key;
}

export function countyAdapterForPoint(lat, lng) {
  return COUNTY_ADAPTERS.find((adapter) => inBox(lat, lng, adapter.bbox)) || null;
}

function envelope(lat, lng, radiusM) {
  const dLat = radiusM / 111320;
  const dLng = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
  return { xmin: lng - dLng, ymin: lat - dLat, xmax: lng + dLng, ymax: lat + dLat };
}

function closeRing(points) {
  if (points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.abs(first.lat - last.lat) < 1e-12 && Math.abs(first.lng - last.lng) < 1e-12) points.pop();
  }
  return points.length >= 3 ? points : null;
}

function ringFromPositions(positions) {
  const ring = [];
  for (const pair of positions || []) {
    const lng = Number(pair?.[0]);
    const lat = Number(pair?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    ring.push({ lat, lng });
  }
  return closeRing(ring);
}

function exteriorRing(geometry) {
  if (!geometry) return null;
  const esri = Array.isArray(geometry.rings) ? geometry.rings : null;
  if (esri) {
    let best = null;
    let bestArea = 0;
    for (const ring of esri) {
      const parsed = ringFromPositions(ring);
      if (!parsed) continue;
      const area = ringAreaM2(parsed);
      if (area >= bestArea) {
        best = parsed;
        bestArea = area;
      }
    }
    return best;
  }
  if (geometry.type === "Polygon") return ringFromPositions(geometry.coordinates?.[0]);
  if (geometry.type === "MultiPolygon") {
    let best = null;
    let bestArea = 0;
    for (const polygon of geometry.coordinates || []) {
      const parsed = ringFromPositions(polygon?.[0]);
      if (!parsed) continue;
      const area = ringAreaM2(parsed);
      if (area >= bestArea) {
        best = parsed;
        bestArea = area;
      }
    }
    return best;
  }
  return null;
}

function heightFtInRange(value) {
  const height = Number(value);
  return height >= 6 && height <= 40 ? height : undefined;
}

function sourceAttributesFor(item, sourceId) {
  const tags = item.tags && typeof item.tags === "object" ? item.tags : {};
  const existing = item.sourceAttributes && typeof item.sourceAttributes === "object" ? item.sourceAttributes : {};
  return {
    building: String(existing.building || tags.building || ""),
    buildingUse: String(existing.buildingUse || tags["building:use"] || tags.amenity || tags.shop || tags.office || ""),
    amenity: String(existing.amenity || tags.amenity || ""),
    levels: existing.levels ?? tags["building:levels"] ?? null,
    height: existing.height ?? tags.height ?? item.heightFromSource ?? null,
    roofShape: String(existing.roofShape || tags["roof:shape"] || item.roofType || ""),
    occupancyClass: String(existing.occupancyClass || item.occupancyClass || ""),
    primaryOccupancy: String(existing.primaryOccupancy || item.primaryOccupancy || ""),
    secondaryOccupancy: String(existing.secondaryOccupancy || item.secondaryOccupancy || ""),
    outbuilding: String(existing.outbuilding || item.outbuilding || ""),
    name: String(existing.name || item.name || tags.name || ""),
    address: String(existing.address || item.address || ""),
    geometrySource: sourceId,
  };
}

export function stamp(candidates, sourceId, extra = {}) {
  const info = FOOTPRINT_SOURCES[sourceId];
  return candidates.map((item) => ({
    ...item,
    geometrySource: sourceId,
    footprintAttribution: extra.attribution || info.attribution,
    footprintLicense: extra.license || info.license,
    storiesFromSource: item.storiesFromSource === true || Boolean(item.tags?.["building:levels"]),
    sourceAttributes: sourceAttributesFor(item, sourceId),
  }));
}

export function candidatesFromFeatures(features, center, mapAttributes) {
  const out = [];
  for (const feature of features) {
    const ring = exteriorRing(feature.geometry);
    if (!ring) continue;
    const areaM2 = ringAreaM2(ring);
    if (areaM2 < 8) continue;
    const distanceM = distanceToRingM(center, ring);
    if (distanceM > SEARCH_RADIUS_M + 5) continue;
    const mapped = mapAttributes(feature.attributes || feature.properties || {}, areaM2) || {};
    if (!mapped.id) {
      const latC = ring.reduce((sum, point) => sum + point.lat, 0) / ring.length;
      const lngC = ring.reduce((sum, point) => sum + point.lng, 0) / ring.length;
      mapped.id = `${latC.toFixed(5)}_${lngC.toFixed(5)}`;
    }
    out.push({
      ring,
      contains: distanceM === 0,
      distanceM,
      stories: 1,
      roofType: "",
      name: "",
      areaSqFt: areaM2 * 10.7639,
      ...mapped,
    });
  }
  return out;
}

function usaBuildingType(attrs) {
  const occ = `${attrs.PRIM_OCC || ""} ${attrs.SEC_OCC || ""} ${attrs.OCC_CLS || ""}`.toLowerCase();
  const out = String(attrs.OUTBLDG ?? "").trim().toLowerCase();
  const flagged = out === "y" || out === "yes" || out === "true" || out === "1" || out === "outbuilding";
  if (/garage|carport/.test(occ)) return "garage";
  if (/shed|barn|hut/.test(occ)) return "shed";
  if (flagged) return "garage";
  return "house";
}

function sourceFailure(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

async function readJson(response) {
  if (!response?.ok) throw sourceFailure("unavailable");
  try {
    const body = await response.json();
    if (body?.error) throw sourceFailure("unavailable");
    return body;
  } catch (error) {
    if (error?.code === "unavailable") throw error;
    throw sourceFailure("unavailable");
  }
}

export async function arcgisFeatures(fetchImpl, endpoint, lat, lng, outFields) {
  const box = envelope(lat, lng, SEARCH_RADIUS_M);
  const idsUrl = new URL(endpoint);
  idsUrl.searchParams.set("f", "json");
  idsUrl.searchParams.set("where", "1=1");
  idsUrl.searchParams.set("geometry", `${box.xmin},${box.ymin},${box.xmax},${box.ymax}`);
  idsUrl.searchParams.set("geometryType", "esriGeometryEnvelope");
  idsUrl.searchParams.set("inSR", "4326");
  idsUrl.searchParams.set("spatialRel", "esriSpatialRelIntersects");
  idsUrl.searchParams.set("returnIdsOnly", "true");
  const idsBody = await readJson(await fetchImpl(idsUrl, { signal: AbortSignal.timeout(8000) }));
  const ids = Array.isArray(idsBody?.objectIds) ? idsBody.objectIds.slice(0, 40) : [];
  if (!ids.length) return [];
  const featureUrl = new URL(endpoint);
  featureUrl.searchParams.set("f", "json");
  featureUrl.searchParams.set("objectIds", ids.join(","));
  featureUrl.searchParams.set("outFields", outFields);
  featureUrl.searchParams.set("returnGeometry", "true");
  featureUrl.searchParams.set("outSR", "4326");
  const body = await readJson(await fetchImpl(featureUrl, { signal: AbortSignal.timeout(8000) }));
  return Array.isArray(body?.features) ? body.features : [];
}

export async function loadUsaStructures(lat, lng, fetchImpl) {
  const features = await arcgisFeatures(
    fetchImpl,
    USA_STRUCTURES_QUERY,
    lat,
    lng,
    "UUID,OCC_CLS,PRIM_OCC,SEC_OCC,PROP_ADDR,OUTBLDG,HEIGHT,SQFEET,BUILD_ID",
  );
  return candidatesFromFeatures(features, { lat, lng }, (attrs, areaM2) => {
    const sqft = Number(attrs.SQFEET);
    return {
      id: String(attrs.UUID || attrs.BUILD_ID || ""),
      buildingType: usaBuildingType(attrs),
      address: String(attrs.PROP_ADDR || ""),
      heightFt: heightFtInRange(attrs.HEIGHT),
      heightFromSource: attrs.HEIGHT ?? null,
      areaSqFt: sqft > 0 ? sqft : areaM2 * 10.7639,
      occupancyClass: String(attrs.OCC_CLS || ""),
      primaryOccupancy: String(attrs.PRIM_OCC || ""),
      secondaryOccupancy: String(attrs.SEC_OCC || ""),
      outbuilding: String(attrs.OUTBLDG || ""),
    };
  });
}

function parseByteSize(value) {
  const match = String(value || "").trim().match(/^([\d.]+)\s*(B|KB|MB|GB)$/i);
  if (!match) return Number.POSITIVE_INFINITY;
  const amount = Number(match[1]);
  const unit = match[2].toUpperCase();
  const scale = unit === "GB" ? 1024 ** 3 : unit === "MB" ? 1024 ** 2 : unit === "KB" ? 1024 : 1;
  return amount * scale;
}

function microsoftDownloadUrl(url) {
  return String(url || "").replace("https://bfppub.z5.web.core.windows.net/", "https://bfppub.blob.core.windows.net/$web/");
}

function parseMicrosoftIndex(text) {
  const map = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line || line.startsWith("Location,")) continue;
    const [location, quadkey, url, size] = line.split(",");
    if (!quadkey || !url) continue;
    const tile = { location: location || "", url: microsoftDownloadUrl(url), bytes: parseByteSize(size) };
    const list = map.get(quadkey) || [];
    list.push(tile);
    map.set(quadkey, list);
  }
  return map;
}

export async function loadMicrosoftIndex(fetchImpl, indexUrl) {
  if (microsoftIndexCache?.url === indexUrl) return microsoftIndexCache.map;
  const response = await fetchImpl(indexUrl, { signal: AbortSignal.timeout(20000) });
  if (!response?.ok) throw sourceFailure("unavailable");
  const map = parseMicrosoftIndex(await response.text());
  microsoftIndexCache = { url: indexUrl, map };
  return map;
}

export function chooseMicrosoftTile(tiles, maxBytes = MAX_MICROSOFT_TILE_BYTES) {
  const usable = (tiles || []).filter((tile) => tile.bytes <= maxBytes);
  usable.sort((a, b) => {
    const aUs = /unitedstates|united states/i.test(`${a.location} ${a.url}`) ? 0 : 1;
    const bUs = /unitedstates|united states/i.test(`${b.location} ${b.url}`) ? 0 : 1;
    return aUs - bUs || a.bytes - b.bytes;
  });
  return usable[0] || null;
}

async function gunzipResponse(response) {
  const declared = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > MAX_MICROSOFT_TILE_BYTES) return "";
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_MICROSOFT_TILE_BYTES) return "";
  const text = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
  return text.length > 48 * 1024 * 1024 ? "" : text;
}

export async function loadMicrosoft(lat, lng, fetchImpl, indexUrl) {
  const index = await loadMicrosoftIndex(fetchImpl, indexUrl);
  const listed = index.get(quadkeyFromLatLng(lat, lng)) || [];
  if (!listed.length) return { outcome: "no_coverage", candidates: [] };
  const tile = chooseMicrosoftTile(listed);
  if (!tile) return { outcome: "unavailable", detail: "tile_over_budget", candidates: [] };
  const response = await fetchImpl(tile.url, { signal: AbortSignal.timeout(12000) });
  if (!response?.ok) throw sourceFailure("unavailable");
  const text = await gunzipResponse(response);
  if (!text) return { outcome: "unavailable", detail: "tile_unreadable", candidates: [] };
  const features = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      features.push(JSON.parse(trimmed));
    } catch {
      /* skip a broken line */
    }
  }
  const candidates = candidatesFromFeatures(features, { lat, lng }, (props) => {
    const meters = Number(props.height);
    const heightFt = meters >= 2 && meters <= 20 ? meters * 3.2808399 : undefined;
    const centroidLat = Number(props.latitude);
    const centroidLng = Number(props.longitude);
    const id = props.id || props.guid || (Number.isFinite(centroidLat) && Number.isFinite(centroidLng) ? `${centroidLat.toFixed(5)}_${centroidLng.toFixed(5)}` : "");
    return {
      id: String(id),
      buildingType: "house",
      address: "",
      heightFt,
      heightFromSource: Number.isFinite(meters) ? meters : null,
    };
  });
  return { outcome: candidates.length ? "candidates" : "no_match", candidates };
}

export function countyAttributes(attrs, areaM2) {
  const sqft = Number(attrs.Area_SQFT);
  return {
    id: String(attrs.GlobalID || attrs.OBJECTID || ""),
    buildingType: "house",
    address: "",
    heightFt: heightFtInRange(attrs.Height ?? attrs.HEIGHT),
    heightFromSource: attrs.Height ?? attrs.HEIGHT ?? null,
    areaSqFt: sqft > 0 ? sqft : areaM2 * 10.7639,
  };
}

export function selected(candidates, lat, lng, address) {
  const result = selectPropertyFootprints(candidates, { lat, lng, address });
  return result.ok ? result.footprints : [];
}

function pack(sourceId, footprints, endpoint, extra, attempts) {
  const info = FOOTPRINT_SOURCES[sourceId];
  return {
    ok: true,
    candidates: stamp(footprints, sourceId, extra),
    geometrySource: sourceId,
    attribution: extra?.attribution || info.attribution,
    license: extra?.license || info.license,
    endpoint,
    attempts,
  };
}

function emptyResult(attempts) {
  return { ok: true, candidates: [], geometrySource: "", attribution: "", license: "", endpoint: "", attempts };
}

function note(attempts, source, outcome, detail = "") {
  attempts.push({ source, outcome, detail });
}

function hasHouseNumber(address) {
  return /\b\d+[a-zA-Z]?\b/.test(String(address || ""));
}

/**
 * County measurement beside an unaddressed OSM footprint.
 * The OSM ring stays the winner. A difference above 20% is reported, not applied.
 */
async function countyAreaComparison(lat, lng, winners, fetchImpl, attempts) {
  const county = countyAdapterForPoint(lat, lng);
  if (!county) {
    note(attempts, "county", "no_coverage");
    return null;
  }
  try {
    const features = await arcgisFeatures(fetchImpl, county.url, lat, lng, county.outFields);
    const hits = selected(candidatesFromFeatures(features, { lat, lng }, countyAttributes), lat, lng, "");
    const other = hits.find((item) => item.buildingType !== "garage" && item.buildingType !== "shed") || hits[0];
    if (!other) {
      note(attempts, "county", "no_match");
      return null;
    }
    const winner = winners.find((item) => item.buildingType !== "garage" && item.buildingType !== "shed") || winners[0];
    const winnerArea = Number(winner?.areaSqFt) || 0;
    const area = Number(other.areaSqFt) || 0;
    const disagreement = winnerArea > 0 && Math.abs(area - winnerArea) / winnerArea > 0.2;
    note(attempts, "county", "comparison", disagreement ? "area" : "within_20");
    return {
      geometrySource: "county",
      label: county.attribution,
      areaSqFt: Math.round(area),
      heightFt: Number.isFinite(Number(other.heightFt)) ? Math.round(Number(other.heightFt) * 10) / 10 : undefined,
      distanceM: Math.round(Number(other.distanceM) * 10) / 10,
      disagreement,
    };
  } catch {
    note(attempts, "county", "unavailable", "exception");
    return null;
  }
}

/**
 * First permitted source that the existing property selector accepts.
 * A match stops the chain. No coverage, no matching building, and a technical failure each let the next source run.
 */
export async function collectFootprints(lat, lng, { address = "", fetchImpl = fetch, loadOsm, microsoftIndexUrl = MICROSOFT_INDEX_URL } = {}) {
  const point = { lat: Number(lat), lng: Number(lng) };
  const attempts = [];
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return emptyResult(attempts);

  try {
    const osm = loadOsm ? await loadOsm(point.lat, point.lng) : await fetchFootprints(point.lat, point.lng, { fetchImpl });
    if (!osm || osm.ok === false) note(attempts, "openstreetmap", "unavailable", osm?.code || "unavailable");
    else {
      const osmHits = selected(stamp(osm.candidates || [], "openstreetmap"), point.lat, point.lng, address);
      if (osmHits.length) {
        note(attempts, "openstreetmap", "match");
        const packed = pack("openstreetmap", osmHits, osm.endpoint || "openstreetmap", {}, attempts);
        if (osmHits.every((item) => !hasHouseNumber(item.address))) {
          const comparison = await countyAreaComparison(point.lat, point.lng, osmHits, fetchImpl, attempts);
          if (comparison) packed.comparison = comparison;
        }
        return packed;
      }
      note(attempts, "openstreetmap", "no_match");
    }
  } catch {
    note(attempts, "openstreetmap", "unavailable", "exception");
  }

  if (!usaStructuresCovers(point.lat, point.lng)) note(attempts, "usa-structures", "no_coverage");
  else {
    try {
      const usa = await loadUsaStructures(point.lat, point.lng, fetchImpl);
      const usaHits = selected(usa, point.lat, point.lng, address);
      if (usaHits.length) {
        note(attempts, "usa-structures", "match");
        return pack("usa-structures", usaHits, "services2.arcgis.com", {}, attempts);
      }
      note(attempts, "usa-structures", "no_match");
    } catch {
      note(attempts, "usa-structures", "unavailable", "exception");
    }
  }

  try {
    const microsoft = await loadMicrosoft(point.lat, point.lng, fetchImpl, microsoftIndexUrl);
    if (microsoft.outcome === "no_coverage" || microsoft.outcome === "unavailable") {
      note(attempts, "microsoft", microsoft.outcome, microsoft.detail || "");
    } else {
      const microsoftHits = selected(microsoft.candidates, point.lat, point.lng, address);
      if (microsoftHits.length) {
        note(attempts, "microsoft", "match");
        return pack("microsoft", microsoftHits, "bfppub.blob.core.windows.net", {}, attempts);
      }
      note(attempts, "microsoft", "no_match");
    }
  } catch {
    note(attempts, "microsoft", "unavailable", "exception");
  }

  const county = countyAdapterForPoint(point.lat, point.lng);
  if (!county) {
    note(attempts, "county", "no_coverage");
    return emptyResult(attempts);
  }
  try {
    const features = await arcgisFeatures(fetchImpl, county.url, point.lat, point.lng, county.outFields);
    const hits = selected(candidatesFromFeatures(features, point, countyAttributes), point.lat, point.lng, address);
    if (hits.length) {
      note(attempts, "county", "match");
      return pack("county", hits, county.id, { attribution: county.attribution, license: county.license }, attempts);
    }
    note(attempts, "county", "no_match");
  } catch {
    note(attempts, "county", "unavailable", "exception");
  }
  return emptyResult(attempts);
}
