/**
 * Ground scale for satellite site photos.
 * Uses WGS84 meters-per-degree at the site latitude so CAD inches match the photo, not pixels.
 */

export const INCHES_PER_METER = 39.3700787402;
export const SAT_ZOOM = 19;
export const SAT_PX = 640;
export const SAT_W = 960;
export const SAT_H = 640;

/** Web Mercator meters per pixel (Google/OSM tile math) at a latitude and zoom. */
export function metersPerPixel(lat, zoom = SAT_ZOOM) {
  const latitude = Number(lat);
  const z = Number(zoom);
  if (!Number.isFinite(latitude) || !Number.isFinite(z)) return 0;
  return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** z;
}

export function groundSizeInches({ lat, zoom = SAT_ZOOM, widthPx = SAT_W, heightPx = SAT_H } = {}) {
  const mpp = metersPerPixel(lat, zoom);
  return {
    widthIn: Number((mpp * Number(widthPx) * INCHES_PER_METER).toFixed(4)),
    heightIn: Number((mpp * Number(heightPx) * INCHES_PER_METER).toFixed(4)),
    metersPerPixel: Number(mpp.toFixed(6)),
    widthM: Number((mpp * Number(widthPx)).toFixed(4)),
    heightM: Number((mpp * Number(heightPx)).toFixed(4)),
  };
}

export function bboxFromCenter(lat, lng, widthM, heightM) {
  const mPerDegLat = 111132.92 - 559.82 * Math.cos((2 * lat * Math.PI) / 180);
  const mPerDegLng = 111412.84 * Math.cos((lat * Math.PI) / 180);
  const dLat = widthM && heightM ? heightM / 2 / mPerDegLat : 0;
  const dLng = mPerDegLng ? widthM / 2 / mPerDegLng : 0;
  return {
    south: lat - dLat,
    north: lat + dLat,
    west: lng - dLng,
    east: lng + dLng,
  };
}

function normalizeObstacles(input) {
  if (!Array.isArray(input)) return [];
  const rings = [];
  for (const ring of input.slice(0, 48)) {
    if (!Array.isArray(ring)) continue;
    const points = [];
    for (const point of ring.slice(0, 80)) {
      const x = Number(point?.x);
      const y = Number(point?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      points.push({ x, y });
    }
    if (points.length >= 3) rings.push(points);
  }
  return rings;
}

export function normalizeSite(input = {}) {
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const zoom = Number(input.zoom || SAT_ZOOM);
  const widthPx = Number(input.widthPx || SAT_W);
  const heightPx = Number(input.heightPx || SAT_H);
  const size = groundSizeInches({ lat, zoom, widthPx, heightPx });
  return {
    address: String(input.address || "").slice(0, 200),
    lat,
    lng,
    zoom,
    widthPx,
    heightPx,
    imageUrl: String(input.imageUrl || "").startsWith("data:image/")
      ? String(input.imageUrl).slice(0, 800_000)
      : String(input.imageUrl || "").slice(0, 2000),
    source: String(input.source || "esri").slice(0, 20),
    attribution: String(input.attribution || "").slice(0, 200),
    x: Number(input.x || 0),
    y: Number(input.y || 0),
    widthIn: size.widthIn,
    heightIn: size.heightIn,
    metersPerPixel: size.metersPerPixel,
    placementObstacles: normalizeObstacles(input.placementObstacles),
  };
}
