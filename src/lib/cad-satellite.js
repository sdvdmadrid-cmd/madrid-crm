import { SAT_H, SAT_W, SAT_ZOOM, bboxFromCenter, groundSizeInches, normalizeSite } from "./cad-geo.js";
import { GOOGLE_STATIC, classifyImageryError } from "./cad-site-import.js";

function googleKey() {
  return String(process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();
}

export async function geocodeAddress(query) {
  const q = String(query || "").trim();
  if (q.length < 3) return null;
  const attempts = [q];
  if (!/usa|united states|il\b|illinois/i.test(q)) attempts.push(`${q}, Illinois, USA`);

  const key = googleKey();
  if (key) {
    for (const address of attempts) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${key}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
      const payload = await response.json().catch(() => null);
      const hit = payload?.results?.[0];
      if (hit?.geometry?.location) {
        return {
          lat: Number(hit.geometry.location.lat),
          lng: Number(hit.geometry.location.lng),
          address: String(hit.formatted_address || address),
        };
      }
    }
  }

  for (const address of attempts) {
    const nominatim = new URL("https://nominatim.openstreetmap.org/search");
    nominatim.searchParams.set("q", address);
    nominatim.searchParams.set("format", "jsonv2");
    nominatim.searchParams.set("limit", "1");
    nominatim.searchParams.set("countrycodes", "us");
    const response = await fetch(nominatim, {
      headers: { "User-Agent": "FieldBaseCAD/1.0 (outdoor-design)" },
      signal: AbortSignal.timeout(6000),
    });
    const rows = await response.json().catch(() => []);
    const hit = Array.isArray(rows) ? rows[0] : null;
    if (hit) {
      return {
        lat: Number(hit.lat),
        lng: Number(hit.lon),
        address: String(hit.display_name || address),
      };
    }
  }
  return null;
}

async function fetchEsriExport(item, timeoutMs) {
  try {
    const response = await fetch(item.url, { signal: AbortSignal.timeout(Math.min(timeoutMs, 5000)), headers: { Accept: "image/*" } });
    const mime = String(response.headers.get("content-type") || "").split(";")[0];
    if (!response.ok || !mime.startsWith("image/")) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 4000) return null;
    return { ok: true, buffer, mime, source: "esri", attribution: item.attribution, zoom: item.zoom, widthPx: item.widthPx, heightPx: item.heightPx };
  } catch {
    return null;
  }
}

/** Esri tile stitching (the /export endpoint is flaky): exact Web Mercator crop at zoom 19, 960x640 px. */
async function fetchEsriTiles(lat, lng, timeoutMs) {
  const sharp = (await import("sharp")).default;
  const z = SAT_ZOOM;
  const world = 256 * 2 ** z;
  const px = ((lng + 180) / 360) * world;
  const sin = Math.sin((lat * Math.PI) / 180);
  const py = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
  const left = Math.floor(px - SAT_W / 2);
  const top = Math.floor(py - SAT_H / 2);
  const x0 = Math.floor(left / 256);
  const y0 = Math.floor(top / 256);
  const x1 = Math.floor((left + SAT_W - 1) / 256);
  const y1 = Math.floor((top + SAT_H - 1) / 256);
  const jobs = [];
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      jobs.push(
        fetch(`https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, {
          signal: AbortSignal.timeout(timeoutMs),
        }).then(async (response) => {
          if (!response.ok) throw new Error("tile");
          return { input: Buffer.from(await response.arrayBuffer()), left: (x - x0) * 256, top: (y - y0) * 256 };
        }),
      );
    }
  }
  const tiles = await Promise.all(jobs);
  const buffer = await sharp({
    create: { width: (x1 - x0 + 1) * 256, height: (y1 - y0 + 1) * 256, channels: 3, background: "#000" },
  })
    .composite(tiles)
    .extract({ left: left - x0 * 256, top: top - y0 * 256, width: SAT_W, height: SAT_H })
    .jpeg({ quality: 88 })
    .toBuffer();
  return buffer;
}
/** Server-only: never send this value to the client. */
export function googleServerKey() {
  return googleKey();
}

export function googleConfigured() {
  return Boolean(googleKey());
}

function esriCandidate(lat, lng) {
  const size = groundSizeInches({ lat, zoom: 20, widthPx: SAT_W, heightPx: SAT_H });
  const box = bboxFromCenter(lat, lng, size.widthM, size.heightM);
  const url =
    "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export" +
    `?bbox=${box.west},${box.south},${box.east},${box.north}` +
    `&bboxSR=4326&imageSR=3857&size=${SAT_W},${SAT_H}&format=jpg&f=image`;
  return { url, source: "esri", attribution: "Esri World Imagery (Maxar)", zoom: 20, widthPx: SAT_W, heightPx: SAT_H };
}

function googleCandidate(lat, lng, maptype = "satellite") {
  const base = process.env.CAD_GOOGLE_STATIC_URL || "https://maps.googleapis.com/maps/api/staticmap";
  const url = new URL(base);
  url.searchParams.set("center", `${lat},${lng}`);
  url.searchParams.set("zoom", String(GOOGLE_STATIC.zoom));
  url.searchParams.set("size", `${GOOGLE_STATIC.widthPx}x${GOOGLE_STATIC.heightPx}`);
  url.searchParams.set("scale", String(GOOGLE_STATIC.scale));
  url.searchParams.set("maptype", maptype === "hybrid" ? "hybrid" : "satellite");
  url.searchParams.set("format", "jpg");
  url.searchParams.set("key", googleKey());
  return {
    url: url.toString(),
    source: "google",
    attribution: "Google Maps",
    zoom: GOOGLE_STATIC.zoom,
    widthPx: GOOGLE_STATIC.widthPx,
    heightPx: GOOGLE_STATIC.heightPx,
  };
}

/**
 * Fetch one imagery source. Never throws.
 * Returns { ok:true, buffer, mime, source, zoom, widthPx, heightPx, attribution } or { ok:false, code, message }.
 */
export async function fetchSatelliteImage(lat, lng, { source = "esri", maptype = "satellite", timeoutMs = 9000 } = {}) {
  if (source === "google" && !googleKey()) {
    return { ok: false, code: "not_configured", message: "Google no configurado." };
  }
  const item = source === "google" ? googleCandidate(lat, lng, maptype) : esriCandidate(lat, lng);
  try {
    if (source === "esri") {
      const viaExport = await fetchEsriExport(item, timeoutMs);
      if (viaExport) return viaExport;
      const buffer = await fetchEsriTiles(lat, lng, timeoutMs);
      if (buffer.length < 4000) throw new Error("empty");
      return { ok: true, buffer, mime: "image/jpeg", source: "esri", attribution: "Esri World Imagery (Maxar)", zoom: SAT_ZOOM, widthPx: SAT_W, heightPx: SAT_H };
    }
    const response = await fetch(item.url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "image/*" } });
    const mime = String(response.headers.get("content-type") || "").split(";")[0];
    if (!response.ok || !mime.startsWith("image/")) {
      const text = await response.text().catch(() => "");
      const err = classifyImageryError({ status: response.ok ? 403 : response.status, text: response.ok ? text || "denied" : text });
      return { ok: false, ...err };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 4000) {
      return { ok: false, code: "no_imagery", message: "La imagen recibida está vacía." };
    }
    return { ok: true, buffer, mime, source: item.source, attribution: item.attribution, zoom: item.zoom, widthPx: item.widthPx, heightPx: item.heightPx };
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { ok: false, ...classifyImageryError({ timedOut }) };
  }
}

/** Back-compat: first working source (google when configured, then esri). */
export async function fetchSatelliteJpeg(lat, lng) {
  for (const source of googleKey() ? ["google", "esri"] : ["esri"]) {
    const result = await fetchSatelliteImage(lat, lng, { source });
    if (result.ok) return result;
  }
  return null;
}
export function siteMetaFromPlace(place, photo = {}) {
  return normalizeSite({
    ...place,
    source: photo.source,
    attribution: photo.attribution,
    zoom: SAT_ZOOM,
    widthPx: SAT_W,
    heightPx: SAT_H,
  });
}
