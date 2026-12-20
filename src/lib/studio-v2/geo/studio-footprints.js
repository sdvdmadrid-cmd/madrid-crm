/**
 * Studio-only footprint collection.
 * V1 collectFootprints stays first-match and unchanged.
 * Studio may keep querying later sources to enrich attributes and record neighbors.
 */

import { createGunzip, gunzipSync } from "node:zlib";
import { Readable } from "node:stream";
import { fetchFootprints, STUDIO_OVERPASS_ENDPOINTS } from "../../cad-site-osm.js";
import {
  MICROSOFT_INDEX_URL,
  SEARCH_RADIUS_M,
  USA_STRUCTURES_QUERY,
  arcgisFeatures,
  candidatesFromFeatures,
  countyAdapterForPoint,
  countyAttributes,
  loadMicrosoftIndex,
  loadUsaStructures,
  quadkeyFromLatLng,
  selected,
  stamp,
  usaStructuresCovers,
} from "../../cad-footprint-sources.js";
import { FOOTPRINT_SOURCES } from "../../cad-reconstruct.js";
import { enrichFootprint, neighborRecords } from "./footprint-enrichment.js";

const STUDIO_MICROSOFT_MAX_BYTES = 128 * 1024 * 1024;
const STUDIO_COUNTY_URL = "https://gis.cookcountyil.gov/traditional/rest/services/buildingFootprint_2022/MapServer/0/query";
const STUDIO_CANDIDATE_CAP = 24;
const COOK_STUDIO_FIELDS = "OBJECTID,GlobalID,Area_SQFT,Height,Ground_Z,Max_Point,Year";

function note(attempts, source, outcome, detail = "") {
  attempts.push({ source, outcome, detail });
}

function studioCountyAttributes(attrs, areaM2) {
  const base = countyAttributes(attrs, areaM2);
  const ground = Number(attrs.Ground_Z);
  const maxPoint = Number(attrs.Max_Point);
  return {
    ...base,
    groundZM: Number.isFinite(ground) ? ground : null,
    maxPointFt: Number.isFinite(maxPoint) ? maxPoint : null,
    year: attrs.Year ? String(attrs.Year) : "",
    heightFromSource: attrs.Height ?? attrs.HEIGHT ?? base.heightFromSource,
  };
}

async function loadStudioOsm(lat, lng, fetchImpl, loadOsm) {
  if (loadOsm) return loadOsm(lat, lng);
  return fetchFootprints(lat, lng, {
    fetchImpl,
    radiusM: 60,
    timeoutMs: 14000,
    queryTimeoutSec: 12,
    retry: true,
    sequentialRetry: false,
    preferNonEmpty: true,
    endpoints: STUDIO_OVERPASS_ENDPOINTS,
  });
}

function osmAttemptDetail(osm) {
  const tried = Array.isArray(osm?.tried) ? osm.tried : [];
  if (!tried.length) return osm?.code || "unavailable";
  return tried
    .map((item) => {
      let host = item.endpoint;
      try {
        host = new URL(item.endpoint).host;
      } catch {
        /* keep the raw endpoint */
      }
      return `${host}:${item.status}`;
    })
    .join(",");
}

function microsoftTimeoutMs(bytes, hasWinner) {
  const sizeMb = Math.max(1, Number(bytes) / (1024 * 1024));
  const floor = hasWinner ? 35000 : 90000;
  const cap = hasWinner ? 90000 : 210000;
  return Math.min(cap, Math.max(floor, Math.round(sizeMb * 2500)));
}

function microsoftAttributes(props) {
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
}

function featureNearPoint(feature, lat, lng, radiusM) {
  const props = feature?.properties || feature?.attributes || {};
  const plat = Number(props.latitude);
  const plng = Number(props.longitude);
  if (Number.isFinite(plat) && Number.isFinite(plng)) {
    const dLat = (plat - lat) * 111320;
    const dLng = (plng - lng) * 111320 * Math.cos((lat * Math.PI) / 180);
    return Math.hypot(dLat, dLng) <= radiusM;
  }
  const ring = feature?.geometry?.coordinates?.[0];
  if (!Array.isArray(ring) || !ring.length) return true;
  return ring.some((pair) => {
    const dLat = (Number(pair?.[1]) - lat) * 111320;
    const dLng = (Number(pair?.[0]) - lng) * 111320 * Math.cos((lat * Math.PI) / 180);
    return Math.hypot(dLat, dLng) <= radiusM;
  });
}

async function loadStudioMicrosoftOnce(lat, lng, fetchImpl, tile, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(tile.url, { signal: controller.signal });
    if (!response?.ok) throw new Error("unavailable");
    const parsed = await readMicrosoftFeatures(response, { lat, lng, radiusM: SEARCH_RADIUS_M + 20, signal: controller.signal });
    const candidates = candidatesFromFeatures(parsed.features, { lat, lng }, microsoftAttributes);
    const large = tile.bytes > 12 * 1024 * 1024;
    const detail = [large ? "streamed_large_tile" : "", parsed.partial ? "partial_timeout" : ""].filter(Boolean).join(",");
    if (!candidates.length && parsed.partial) {
      return { outcome: "unavailable", detail: "timeout", candidates: [] };
    }
    return {
      outcome: candidates.length ? "candidates" : "no_match",
      detail,
      candidates,
    };
  } catch (error) {
    if (error?.partialFeatures?.length) {
      const candidates = candidatesFromFeatures(error.partialFeatures, { lat, lng }, microsoftAttributes);
      if (candidates.length) {
        return { outcome: "candidates", detail: "partial_timeout", candidates };
      }
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function loadStudioMicrosoft(lat, lng, fetchImpl, indexUrl, hasWinner = false) {
  const index = await loadMicrosoftIndex(fetchImpl, indexUrl);
  const listed = index.get(quadkeyFromLatLng(lat, lng)) || [];
  if (!listed.length) return { outcome: "no_coverage", candidates: [] };
  const ranked = [...listed].sort((a, b) => a.bytes - b.bytes);
  const tile = ranked.find((item) => item.bytes <= STUDIO_MICROSOFT_MAX_BYTES) || ranked[0] || null;
  if (!tile) {
    return { outcome: "unavailable", detail: "tile_over_budget", candidates: [] };
  }
  if (tile.bytes > STUDIO_MICROSOFT_MAX_BYTES) {
    return {
      outcome: "unavailable",
      detail: `tile_over_budget:${Math.round(tile.bytes / (1024 * 1024))}mb`,
      candidates: [],
    };
  }
  const timeoutMs = microsoftTimeoutMs(tile.bytes, hasWinner);
  try {
    return await loadStudioMicrosoftOnce(lat, lng, fetchImpl, tile, timeoutMs);
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    if (!timedOut || hasWinner) {
      return {
        outcome: "unavailable",
        detail: timedOut ? "timeout" : "exception",
        candidates: [],
      };
    }
    try {
      return await loadStudioMicrosoftOnce(lat, lng, fetchImpl, tile, timeoutMs);
    } catch (retryError) {
      return {
        outcome: "unavailable",
        detail: retryError?.name === "TimeoutError" || retryError?.name === "AbortError" ? "timeout" : "exception",
        candidates: [],
      };
    }
  }
}

function featuresFromText(text, filter) {
  const features = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const feature = JSON.parse(trimmed);
      if (!filter || filter(feature)) features.push(feature);
    } catch {
      /* skip a broken line */
    }
  }
  return features;
}

async function readMicrosoftFeatures(response, { lat, lng, radiusM, signal } = {}) {
  const filter = Number.isFinite(lat) && Number.isFinite(lng)
    ? (feature) => featureNearPoint(feature, lat, lng, radiusM)
    : null;
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > STUDIO_MICROSOFT_MAX_BYTES) {
      throw Object.assign(new Error("tile_over_budget"), { code: "tile_over_budget" });
    }
    const text = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
    return { features: featuresFromText(text, filter), partial: false };
  }

  const source = Readable.fromWeb(response.body);
  const features = [];
  let partial = false;
  let bytes = 0;
  const swallow = () => {
    partial = true;
  };
  source.on("error", swallow);
  let abortReject = null;
  const aborted = new Promise((_, reject) => {
    abortReject = reject;
  });
  aborted.catch(() => {});
  const onAbort = () => {
    partial = true;
    source.destroy();
    abortReject?.(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
  };
  if (signal?.aborted) onAbort();
  else signal?.addEventListener?.("abort", onAbort);
  const read = async () => {
    const iterator = source[Symbol.asyncIterator]();
    const first = await Promise.race([iterator.next(), aborted]);
    if (first.done) return { features, partial };
    const firstBuf = Buffer.from(first.value);
    bytes += firstBuf.length;
    const gzip = firstBuf.length > 2 && firstBuf[0] === 0x1f && firstBuf[1] === 0x8b;
    const rest = Readable.from((async function* replay() {
      yield firstBuf;
      while (true) {
        const next = await Promise.race([iterator.next(), aborted]);
        if (next.done) break;
        const buf = Buffer.from(next.value);
        bytes += buf.length;
        if (bytes > STUDIO_MICROSOFT_MAX_BYTES) {
          throw Object.assign(new Error("tile_over_budget"), { code: "tile_over_budget" });
        }
        yield buf;
      }
    })());
    rest.on("error", swallow);
    const gunzip = gzip ? createGunzip() : null;
    if (gunzip) gunzip.on("error", swallow);
    const input = gunzip ? rest.pipe(gunzip) : rest;
    input.on("error", swallow);
    let pending = "";
    try {
      for await (const chunk of input) {
        if (signal?.aborted) {
          partial = true;
          break;
        }
        if (!gzip) bytes += Buffer.byteLength(chunk);
        if (bytes > STUDIO_MICROSOFT_MAX_BYTES) {
          throw Object.assign(new Error("tile_over_budget"), { code: "tile_over_budget" });
        }
        pending += chunk.toString("utf8");
        let newline = pending.indexOf("\n");
        while (newline >= 0) {
          const line = pending.slice(0, newline).trim();
          pending = pending.slice(newline + 1);
          if (line.startsWith("{")) {
            try {
              const feature = JSON.parse(line);
              if (!filter || filter(feature)) features.push(feature);
            } catch {
              /* skip a broken line */
            }
          }
          newline = pending.indexOf("\n");
        }
      }
    } catch (streamError) {
      partial = true;
      if (streamError?.code === "tile_over_budget") throw streamError;
    }
    if (pending.trim().startsWith("{")) {
      try {
        const feature = JSON.parse(pending.trim());
        if (!filter || filter(feature)) features.push(feature);
      } catch {
        /* incomplete trailing line after a timeout */
      }
    }
    return { features, partial: partial || Boolean(signal?.aborted) };
  };
  try {
    return await Promise.race([read(), aborted]);
  } catch (error) {
    if (features.length) {
      return { features, partial: true };
    }
    if (signal?.aborted || error?.name === "TimeoutError" || error?.name === "AbortError" || error?.code === "ABORT_ERR" || error?.code === "ERR_STREAM_PREMATURE_CLOSE") {
      const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError", partialFeatures: features });
      throw timeout;
    }
    throw error;
  } finally {
    signal?.removeEventListener?.("abort", onAbort);
  }
}

async function loadStudioCounty(lat, lng, fetchImpl) {
  const county = countyAdapterForPoint(lat, lng);
  if (!county) return { outcome: "no_coverage", candidates: [], county: null };
  const features = await arcgisFeatures(fetchImpl, STUDIO_COUNTY_URL, lat, lng, COOK_STUDIO_FIELDS);
  const candidates = candidatesFromFeatures(features, { lat, lng }, studioCountyAttributes);
  return { outcome: candidates.length ? "candidates" : "no_match", candidates, county };
}

function packStudio(sourceId, footprints, endpoint, extra, attempts) {
  const info = FOOTPRINT_SOURCES[sourceId] || {};
  return {
    ok: true,
    candidates: stamp(footprints, sourceId, extra).slice(0, STUDIO_CANDIDATE_CAP),
    geometrySource: sourceId,
    attribution: extra?.attribution || info.attribution || "",
    license: extra?.license || info.license || "",
    endpoint,
    attempts,
  };
}

/**
 * Collect Studio footprints. First accepted geometry source still wins.
 * Later sources enrich missing attributes and supply neighbor context.
 */
export async function collectStudioFootprints(lat, lng, { address = "", fetchImpl = fetch, loadOsm, microsoftIndexUrl = MICROSOFT_INDEX_URL } = {}) {
  const point = { lat: Number(lat), lng: Number(lng) };
  const attempts = [];
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) {
    return { ok: true, candidates: [], geometrySource: "", attribution: "", license: "", endpoint: "", attempts, neighbors: [], enrichment: [] };
  }

  const pools = { openstreetmap: [], "usa-structures": [], microsoft: [], county: [] };
  let winner = null;

  try {
    const osm = await loadStudioOsm(point.lat, point.lng, fetchImpl, loadOsm);
    if (!osm || osm.ok === false) note(attempts, "openstreetmap", "unavailable", osmAttemptDetail(osm));
    else {
      pools.openstreetmap = stamp(osm.candidates || [], "openstreetmap");
      const osmHits = selected(pools.openstreetmap, point.lat, point.lng, address);
      if (osmHits.length) {
        note(attempts, "openstreetmap", "match");
        winner = packStudio("openstreetmap", osmHits, osm.endpoint || "openstreetmap", {}, attempts);
      } else note(attempts, "openstreetmap", "no_match");
    }
  } catch {
    note(attempts, "openstreetmap", "unavailable", "exception");
  }

  if (!usaStructuresCovers(point.lat, point.lng)) note(attempts, "usa-structures", "no_coverage");
  else {
    try {
      const usa = stamp(await loadUsaStructures(point.lat, point.lng, fetchImpl), "usa-structures");
      pools["usa-structures"] = usa;
      const usaHits = selected(usa, point.lat, point.lng, address);
      if (!winner && usaHits.length) {
        note(attempts, "usa-structures", "match");
        winner = packStudio("usa-structures", usaHits, "services2.arcgis.com", {}, attempts);
      } else if (usaHits.length) note(attempts, "usa-structures", "enrichment");
      else note(attempts, "usa-structures", "no_match");
    } catch {
      note(attempts, "usa-structures", "unavailable", "exception");
    }
  }

  try {
    const microsoft = await loadStudioMicrosoft(point.lat, point.lng, fetchImpl, microsoftIndexUrl, Boolean(winner)).catch((error) => ({
      outcome: "unavailable",
      detail: error?.name === "TimeoutError" ? "timeout" : "exception",
      candidates: [],
    }));
    if (microsoft.outcome === "no_coverage" || microsoft.outcome === "unavailable") {
      note(attempts, "microsoft", microsoft.outcome, microsoft.detail || "");
    } else {
      pools.microsoft = stamp(microsoft.candidates, "microsoft");
      const microsoftHits = selected(pools.microsoft, point.lat, point.lng, address);
      if (!winner && microsoftHits.length) {
        note(attempts, "microsoft", "match", microsoft.detail || "");
        winner = packStudio("microsoft", microsoftHits, "bfppub.blob.core.windows.net", {}, attempts);
      } else if (microsoftHits.length) note(attempts, "microsoft", "enrichment", microsoft.detail || "");
      else note(attempts, "microsoft", "no_match", microsoft.detail || "");
    }
  } catch {
    note(attempts, "microsoft", "unavailable", "exception");
  }

  try {
    const county = await loadStudioCounty(point.lat, point.lng, fetchImpl);
    if (county.outcome === "no_coverage") note(attempts, "county", "no_coverage");
    else {
      pools.county = stamp(county.candidates, "county", {
        attribution: county.county.attribution,
        license: county.county.license,
      });
      const countyHits = selected(pools.county, point.lat, point.lng, address);
      if (!winner && countyHits.length) {
        note(attempts, "county", "match");
        winner = packStudio("county", countyHits, county.county.id, { attribution: county.county.attribution, license: county.county.license }, attempts);
      } else if (countyHits.length || (winner && pools.county.length)) note(attempts, "county", winner ? "enrichment" : "comparison");
      else note(attempts, "county", "no_match");
    }
  } catch {
    note(attempts, "county", "unavailable", "exception");
  }

  if (!winner) {
    return { ok: true, candidates: [], geometrySource: "", attribution: "", license: "", endpoint: "", attempts, neighbors: [], enrichment: [] };
  }

  const winnerPool = pools[winner.geometrySource] || winner.candidates;
  const others = Object.values(pools).flat().filter((item) => item.geometrySource !== winner.geometrySource);
  const enriched = winner.candidates.map((item) => enrichFootprint(item, others));
  const neighborPool = [...winnerPool, ...others]
    .filter((item, index, list) => list.findIndex((other) => other.id === item.id && other.geometrySource === item.geometrySource) === index)
    .filter((item) => Number(item.distanceM) <= SEARCH_RADIUS_M + 10);
  const propertyIds = new Set(enriched.map((item) => item.id));
  const neighbors = neighborRecords(neighborPool, propertyIds);
  const neighborCandidates = neighborPool
    .filter((item) => !propertyIds.has(item.id))
    .slice(0, Math.max(0, STUDIO_CANDIDATE_CAP - enriched.length));

  return {
    ...winner,
    attempts,
    candidates: [...enriched, ...neighborCandidates].slice(0, STUDIO_CANDIDATE_CAP),
    neighbors,
    enrichment: enriched.flatMap((item) => item.enrichment || []),
  };
}

export { COOK_STUDIO_FIELDS, STUDIO_MICROSOFT_MAX_BYTES };
