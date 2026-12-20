/**
 * Server-side OpenStreetMap (Overpass) building footprints and Google Street View Static API helpers.
 * Official APIs only; the Google key never leaves the server.
 */

import { bearingDeg, parseOverpassBuildings } from "./cad-footprint.js";
import { googleServerKey } from "./cad-satellite.js";

const UA = "FieldBaseCAD/1.0 (outdoor design studio; contact: support@fieldbase.app)";

export const OVERPASS_ENDPOINTS = [
  process.env.CAD_OVERPASS_URL || "",
  "https://overpass-api.de/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://z.overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
].filter(Boolean);

/** Studio-only extra mirror. V1 keeps the original endpoint list. */
export const STUDIO_OVERPASS_ENDPOINTS = [
  ...OVERPASS_ENDPOINTS,
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

export function overpassQuery(lat, lng, radiusM = 45, timeoutSec = 3) {
  const timeout = Math.max(3, Math.min(25, Math.round(Number(timeoutSec) || 3)));
  return `[out:json][timeout:${timeout}];way(around:${Math.round(radiusM)},${Number(lat).toFixed(7)},${Number(lng).toFixed(7)})["building"];out geom tags;`;
}

/**
 * Candidate building footprints near a point. Tries each Overpass mirror (public mirrors are rate limited and flaky).
 * Returns { ok:true, candidates, endpoint } or { ok:false, code, message, tried }.
 */
/** Fallback when Overpass is down: Nominatim reverse geocoding at building zoom returns the OSM building outline. */
export async function nominatimFootprint(lat, lng, { fetchImpl = fetch } = {}) {
  try {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
    url.searchParams.set("zoom", "18");
    url.searchParams.set("polygon_geojson", "1");
    url.searchParams.set("addressdetails", "0");
    const response = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const body = await response.json();
    const geometry = body?.geojson;
    if (body?.osm_type !== "way" || geometry?.type !== "Polygon" || !Array.isArray(geometry.coordinates?.[0])) return null;
    // A reverse result is a building only when Nominatim says so. A street, place, or landuse polygon stays out.
    if (body.category !== "building") return null;
    const payload = {
      elements: [
        {
          type: "way",
          id: body.osm_id,
          tags: { building: body.type || "yes", "addr:housenumber": body.address?.house_number },
          geometry: geometry.coordinates[0].map(([lon, la]) => ({ lat: la, lon })),
        },
      ],
    };
    const list = parseOverpassBuildings(payload, { lat, lng });
    return list.length ? list : null;
  } catch {
    return null;
  }
}

function overpassFailureStatus(error, text = "", contentType = "") {
  if (error?.status) return error.status;
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return "timeout";
  if (/text\/html/i.test(contentType) || /^\s*</.test(text)) return "html";
  return "network";
}

function looksLikeHtml(text, contentType) {
  return /text\/html/i.test(contentType) || /^\s*</.test(String(text || ""));
}

export async function fetchFootprints(lat, lng, { radiusM = 45, timeoutMs = 3200, queryTimeoutSec = 3, retry = false, sequentialRetry = false, preferNonEmpty = false, endpoints = OVERPASS_ENDPOINTS, fetchImpl = fetch } = {}) {
  const tried = [];
  // Public mirrors are flaky: query them in parallel and take the first valid answer.
  const attempt = async (endpoint) => {
    let text = "";
    let contentType = "";
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA, Accept: "application/json" },
        body: `data=${encodeURIComponent(overpassQuery(lat, lng, radiusM, queryTimeoutSec))}`,
        signal: AbortSignal.timeout(timeoutMs),
      });
      contentType = String(response.headers?.get?.("content-type") || "");
      text = await response.text();
      if (!response.ok) throw Object.assign(new Error("status"), { status: response.status });
      if (looksLikeHtml(text, contentType)) throw Object.assign(new Error("html"), { status: "html" });
      let payload = null;
      try {
        payload = JSON.parse(text);
      } catch {
        throw Object.assign(new Error("json"), { status: "not_json" });
      }
      if (payload?.remark && /error|timed out/i.test(String(payload.remark)) && !payload.elements?.length) {
        throw Object.assign(new Error("remark"), { status: "remark" });
      }
      return { candidates: parseOverpassBuildings(payload, { lat, lng }), endpoint: new URL(endpoint).host };
    } catch (error) {
      tried.push({ endpoint, status: overpassFailureStatus(error, text, contentType) });
      throw error;
    }
  };
  const race = async () => {
    if (!preferNonEmpty) {
      try {
        const won = await Promise.any(endpoints.map(attempt));
        return { ok: true, candidates: won.candidates, endpoint: won.endpoint, tried };
      } catch {
        return null;
      }
    }
    const settled = await Promise.allSettled(endpoints.map(attempt));
    const wins = settled.filter((item) => item.status === "fulfilled").map((item) => item.value);
    const nonempty = wins.find((item) => item.candidates.length);
    if (nonempty) return { ok: true, candidates: nonempty.candidates, endpoint: nonempty.endpoint, tried };
    if (wins.length) return { ok: true, candidates: [], endpoint: wins[0].endpoint, tried };
    return null;
  };
  const first = await race();
  if (first) return first;
  if (retry) {
    const second = await race();
    if (second) return second;
  }
  if (sequentialRetry) {
    for (const endpoint of endpoints) {
      try {
        const won = await attempt(endpoint);
        if (preferNonEmpty && !won.candidates.length) continue;
        return { ok: true, candidates: won.candidates, endpoint: won.endpoint, tried };
      } catch {
        /* try the next mirror on its own */
      }
    }
  }
  const fallback = await nominatimFootprint(lat, lng, { fetchImpl });
  if (fallback?.length) {
    return { ok: true, candidates: fallback, endpoint: "nominatim.openstreetmap.org", tried };
  }
  return {
    ok: false,
    code: "unavailable",
    message: "OpenStreetMap no respondió. Inténtalo de nuevo en un momento o ingresa las medidas de la casa.",
    tried,
  };
}
// ───────── Street View Static API ─────────

const SV_BASE = process.env.CAD_GOOGLE_STREETVIEW_URL || "https://maps.googleapis.com/maps/api/streetview";

function clampNum(value, lo, hi, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

/** Pano metadata (free request). Includes a heading that looks from the pano toward the property. */
export async function streetViewMetadata(lat, lng, { fetchImpl = fetch } = {}) {
  const key = googleServerKey();
  if (!key) return { ok: false, code: "not_configured", message: "Street View necesita una llave de Google (GOOGLE_MAPS_API_KEY)." };
  try {
    const url = new URL(`${SV_BASE}/metadata`);
    url.searchParams.set("location", `${lat},${lng}`);
    url.searchParams.set("radius", "80");
    url.searchParams.set("source", "outdoor");
    url.searchParams.set("key", key);
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
    const body = await response.json().catch(() => null);
    const status = String(body?.status || "");
    if (status === "OK" && body.location) {
      const heading = Math.round(bearingDeg({ lat: body.location.lat, lng: body.location.lng }, { lat: Number(lat), lng: Number(lng) }));
      return {
        ok: true,
        panoId: String(body.pano_id || ""),
        date: String(body.date || ""),
        copyright: String(body.copyright || "© Google"),
        location: { lat: body.location.lat, lng: body.location.lng },
        heading,
      };
    }
    if (status === "ZERO_RESULTS" || status === "NOT_FOUND") {
      return { ok: false, code: "no_coverage", message: "Google no tiene Street View en ese punto. Sube una foto de la casa." };
    }
    if (status === "OVER_QUERY_LIMIT") return { ok: false, code: "quota", message: "Se alcanzó el límite de uso de Google." };
    if (status === "REQUEST_DENIED" || response.status === 403) {
      return { ok: false, code: "key_invalid", message: "La llave de Google no es válida o no tiene Street View Static API activada." };
    }
    return { ok: false, code: "unavailable", message: "Street View no está disponible ahora." };
  } catch {
    return { ok: false, code: "unavailable", message: "Street View no respondió." };
  }
}

/** One Street View image. Never throws. */
export async function fetchStreetViewImage({ lat, lng, panoId = "", heading, pitch, fov, width = 640, height = 400 } = {}, { fetchImpl = fetch } = {}) {
  const key = googleServerKey();
  if (!key) return { ok: false, code: "not_configured", message: "Street View necesita una llave de Google (GOOGLE_MAPS_API_KEY)." };
  try {
    const url = new URL(SV_BASE);
    url.searchParams.set("size", `${Math.round(clampNum(width, 100, 640, 640))}x${Math.round(clampNum(height, 100, 640, 400))}`);
    if (panoId) url.searchParams.set("pano", panoId);
    else url.searchParams.set("location", `${lat},${lng}`);
    url.searchParams.set("heading", String(Math.round(clampNum(heading, 0, 360, 0))));
    url.searchParams.set("pitch", String(Math.round(clampNum(pitch, -60, 60, 5))));
    url.searchParams.set("fov", String(Math.round(clampNum(fov, 20, 120, 80))));
    url.searchParams.set("source", "outdoor");
    url.searchParams.set("return_error_codes", "true");
    url.searchParams.set("key", key);
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(9000) });
    const mime = String(response.headers.get("content-type") || "").split(";")[0];
    if (response.status === 404) return { ok: false, code: "no_coverage", message: "Google no tiene Street View en ese punto." };
    if (response.status === 403) return { ok: false, code: "key_invalid", message: "La llave de Google no tiene Street View Static API activada." };
    if (response.status === 429) return { ok: false, code: "quota", message: "Se alcanzó el límite de uso de Google." };
    if (!response.ok || !mime.startsWith("image/")) return { ok: false, code: "unavailable", message: "Street View no está disponible ahora." };
    return { ok: true, buffer: Buffer.from(await response.arrayBuffer()), mime };
  } catch {
    return { ok: false, code: "unavailable", message: "Street View no respondió." };
  }
}
