/**
 * OpenStreetMap footprint → plan geometry (pure functions, safe on client and server).
 *
 * Plan coordinates are inches with +y down (south). The site photo is centered on site.lat/site.lng at the
 * site's Web Mercator zoom, so a footprint vertex maps by Mercator pixel offset × true ground inches per pixel.
 */

import { INCHES_PER_METER, metersPerPixel } from "./cad-geo.js";

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const mercY = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

/** Plan point (inches) of a lat/lng for a normalized site ({lat,lng,zoom,widthIn,heightIn,x,y}). */
export function latLngToPlan(site, lat, lng) {
  const zoom = num(site.zoom, 19);
  const world = 256 * 2 ** zoom;
  const dxPx = ((num(lng) - num(site.lng)) / 360) * world;
  const dyPx = (mercY(num(lat)) - mercY(num(site.lat))) * world;
  const inPerPx = metersPerPixel(num(site.lat), zoom) * INCHES_PER_METER;
  return {
    x: num(site.x) + num(site.widthIn) / 2 + dxPx * inPerPx,
    y: num(site.y) + num(site.heightIn) / 2 + dyPx * inPerPx,
  };
}

/** Inverse of latLngToPlan. */
export function planToLatLng(site, point) {
  const zoom = num(site.zoom, 19);
  const world = 256 * 2 ** zoom;
  const inPerPx = metersPerPixel(num(site.lat), zoom) * INCHES_PER_METER;
  const dxPx = (num(point.x) - num(site.x) - num(site.widthIn) / 2) / inPerPx;
  const dyPx = (num(point.y) - num(site.y) - num(site.heightIn) / 2) / inPerPx;
  const lng = num(site.lng) + (dxPx / world) * 360;
  const yNorm = mercY(num(site.lat)) + dyPx / world;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * yNorm))) * 180) / Math.PI;
  return { lat, lng };
}

export function distanceMeters(a, b) {
  const R = 6371008.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Initial compass bearing (0 = north, clockwise) from a to b. */
export function bearingDeg(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return (((Math.atan2(y, x) * 180) / Math.PI) % 360 + 360) % 360;
}

export function pointInRing(point, ring = []) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a.lat > point.lat !== b.lat > point.lat && point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng) {
      inside = !inside;
    }
  }
  return inside;
}

/** Area of a lat/lng ring in square meters (local equirectangular approximation). */
export function ringAreaM2(ring = []) {
  if (ring.length < 3) return 0;
  const lat0 = ring.reduce((s, p) => s + p.lat, 0) / ring.length;
  const mLat = 111132.92 - 559.82 * Math.cos((2 * lat0 * Math.PI) / 180);
  const mLng = 111412.84 * Math.cos((lat0 * Math.PI) / 180);
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a.lng * mLng * (b.lat * mLat) - b.lng * mLng * (a.lat * mLat);
  }
  return Math.abs(sum) / 2;
}

function centroid(ring) {
  return { lat: ring.reduce((s, p) => s + p.lat, 0) / ring.length, lng: ring.reduce((s, p) => s + p.lng, 0) / ring.length };
}

/** Meters from a point to the nearest edge of a ring (0 when inside). */
export function distanceToRingM(point, ring = []) {
  if (pointInRing(point, ring)) return 0;
  const lat0 = point.lat;
  const mLat = 111132.92 - 559.82 * Math.cos((2 * lat0 * Math.PI) / 180);
  const mLng = 111412.84 * Math.cos((lat0 * Math.PI) / 180);
  const P = { x: point.lng * mLng, y: point.lat * mLat };
  let best = Infinity;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const A = { x: a.lng * mLng, y: a.lat * mLat };
    const B = { x: b.lng * mLng, y: b.lat * mLat };
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2));
    best = Math.min(best, Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy)));
  }
  return best;
}

/** Map OSM tags to our building fields. */
export function buildingFieldsFromTags(tags = {}) {
  const kind = String(tags.building || "").toLowerCase();
  const buildingType = /^(garage|garages|carport)$/.test(kind) ? "garage" : /^(shed|hut|cabin|barn|farm_auxiliary|greenhouse)$/.test(kind) ? "shed" : "house";
  const levels = Math.round(num(tags["building:levels"], 1));
  const roofMap = { gabled: "gable", hipped: "hip", half_hipped: "hip", pyramidal: "hip", flat: "flat", skillion: "shed", "mono-pitched": "shed" };
  const roofType = roofMap[String(tags["roof:shape"] || "").toLowerCase()] || "";
  return {
    buildingType,
    stories: Math.min(3, Math.max(1, levels || 1)),
    roofType,
    name: tags.name ? String(tags.name).slice(0, 60) : "",
    address: [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" "),
  };
}

/** Parse an Overpass `out geom` JSON payload into candidate footprints around (lat,lng). */
export function parseOverpassBuildings(payload, center) {
  const elements = Array.isArray(payload?.elements) ? payload.elements : [];
  const out = [];
  for (const element of elements) {
    if (element.type !== "way" || !element.tags?.building) continue;
    const ring = (element.geometry || []).map((p) => ({ lat: num(p.lat, NaN), lng: num(p.lon, NaN) })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (ring.length >= 2 && ring[0].lat === ring[ring.length - 1].lat && ring[0].lng === ring[ring.length - 1].lng) ring.pop();
    if (ring.length < 3) continue;
    const areaM2 = ringAreaM2(ring);
    if (areaM2 < 8) continue;
    const distanceM = distanceToRingM(center, ring);
    out.push({
      id: `way/${element.id}`,
      ring,
      tags: element.tags,
      areaM2,
      areaSqFt: areaM2 * 10.7639,
      contains: distanceM === 0,
      distanceM,
      centroid: centroid(ring),
      ...buildingFieldsFromTags(element.tags),
    });
  }
  out.sort((a, b) => Number(b.contains) - Number(a.contains) || a.distanceM - b.distanceM || b.areaM2 - a.areaM2);
  return out;
}

/** Douglas-Peucker on plan points (inches), closed ring. */
export function simplifyRingPlan(points, toleranceIn = 6) {
  if (points.length <= 4) return points;
  const dist = (p, a, b) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (!len2) return Math.hypot(p.x - a.x, p.y - a.y);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  const dp = (list) => {
    if (list.length < 3) return list;
    let index = 0;
    let max = 0;
    for (let i = 1; i < list.length - 1; i += 1) {
      const d = dist(list[i], list[0], list[list.length - 1]);
      if (d > max) {
        max = d;
        index = i;
      }
    }
    if (max <= toleranceIn) return [list[0], list[list.length - 1]];
    return [...dp(list.slice(0, index + 1)).slice(0, -1), ...dp(list.slice(index))];
  };
  // split the ring at its two farthest-apart vertices so both halves are open polylines
  let ia = 0;
  let ib = 1;
  let far = 0;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const d = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
      if (d > far) {
        far = d;
        ia = i;
        ib = j;
      }
    }
  }
  const half1 = points.slice(ia, ib + 1);
  const half2 = [...points.slice(ib), ...points.slice(0, ia + 1)];
  const merged = [...dp(half1).slice(0, -1), ...dp(half2).slice(0, -1)];
  return merged.length >= 3 ? merged : points;
}

/**
 * Footprint ring (lat/lng) → plan polygon (inches) ready for createBuilding({ points }).
 * Drops edges shorter than `minEdgeIn` and collinear vertices.
 */
export function footprintToPlanPoints(site, ring, { minEdgeIn = 18 } = {}) {
  let pts = ring.map((p) => latLngToPlan(site, p.lat, p.lng));
  pts = simplifyRingPlan(pts, 6);
  let changed = true;
  while (changed && pts.length > 4) {
    changed = false;
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) < minEdgeIn) {
        pts.splice((i + 1) % pts.length, 1);
        changed = true;
        break;
      }
    }
  }
  return pts.map((p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 }));
}

/** Axis-aligned box of plan points. */
export function planBox(points = []) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, widthIn: Math.max(...xs) - x, heightIn: Math.max(...ys) - y };
}
