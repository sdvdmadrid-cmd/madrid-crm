/**
 * Normalize OpenAI vision house-roof polygons into CAD plan points (inches).
 * Vertices come as fractions of the site photo: u = 0..1 left→right, v = 0..1 top→bottom.
 */

const num = (value, fallback = NaN) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Clamp a fraction into [0,1]. */
export function clamp01(value) {
  const n = num(value, 0.5);
  return Math.min(1, Math.max(0, n));
}

/**
 * Accept several raw shapes from the model and return a clean ring of {u,v}.
 * Supports: [{u,v}], [[u,v]], [{x,y}] (x/y treated as u/v), closed rings.
 */
export function normalizeVisionRing(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.ring) ? raw.ring : Array.isArray(raw?.points) ? raw.points : [];
  const out = [];
  for (const item of list) {
    if (Array.isArray(item) && item.length >= 2) {
      out.push({ u: clamp01(item[0]), v: clamp01(item[1]) });
      continue;
    }
    if (item && typeof item === "object") {
      const u = item.u ?? item.x ?? item.lon ?? item.lng;
      const v = item.v ?? item.y ?? item.lat;
      if (Number.isFinite(Number(u)) && Number.isFinite(Number(v))) {
        out.push({ u: clamp01(u), v: clamp01(v) });
      }
    }
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.abs(first.u - last.u) < 1e-6 && Math.abs(first.v - last.v) < 1e-6) out.pop();
  }
  return out.length >= 3 ? out : [];
}

/** Fraction ring → plan inches for a site photo box. */
export function visionRingToPlanPoints(site = {}, ring = []) {
  const x0 = num(site.x, 0);
  const y0 = num(site.y, 0);
  const w = Math.max(12, num(site.widthIn, 2400));
  const h = Math.max(12, num(site.heightIn, 1600));
  return ring.map((p) => ({
    x: Math.round((x0 + clamp01(p.u) * w) * 100) / 100,
    y: Math.round((y0 + clamp01(p.v) * h) * 100) / 100,
  }));
}

/** Pull vertices slightly toward the centroid so the outline hugs the roof (less tree/yard bleed). */
export function shrinkRingPlan(points = [], factor = 0.04) {
  if (points.length < 3) return points;
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  const t = Math.min(0.2, Math.max(0, Number(factor) || 0));
  return points.map((p) => ({
    x: Math.round((p.x + (cx - p.x) * t) * 100) / 100,
    y: Math.round((p.y + (cy - p.y) * t) * 100) / 100,
  }));
}

/** Area of a plan polygon in sq ft (inch² / 144). */
export function planAreaSqFt(points = []) {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2 / 144;
}

/** Reject absurd roofs (tiny speck or covering almost the whole photo). */
export function isPlausibleHouse(points, site = {}) {
  const area = planAreaSqFt(points);
  const siteArea = (Math.max(12, num(site.widthIn, 1)) * Math.max(12, num(site.heightIn, 1))) / 144;
  if (area < 200 || area > 20000) return false;
  if (siteArea > 0 && area / siteArea > 0.55) return false;
  if (siteArea > 0 && area / siteArea < 0.004) return false;
  return points.length >= 3;
}

/**
 * Parse the model's JSON into a candidate ready for createBuildingPack({ points }).
 * Returns null when the ring is unusable.
 */
export function parseVisionHouseResponse(json, site) {
  const payload = typeof json === "string" ? JSON.parse(json) : json;
  const ring = normalizeVisionRing(payload?.house || payload?.roof || payload?.polygon || payload);
  if (ring.length < 3) return null;
  const points = shrinkRingPlan(visionRingToPlanPoints(site, ring), 0.05);
  if (!isPlausibleHouse(points, site)) return null;
  const buildingType = ["house", "garage", "shed"].includes(payload?.buildingType) ? payload.buildingType : "house";
  const hex = (value) => {
    const m = String(value || "").trim().match(/^#?[0-9a-fA-F]{6}$/);
    return m ? `#${m[0].replace(/^#/, "").toLowerCase()}` : "";
  };
  return {
    id: "ai-vision",
    ring,
    points,
    areaSqFt: Math.round(planAreaSqFt(points)),
    buildingType,
    stories: Number(payload?.stories) === 2 ? 2 : 1,
    roofType: ["gable", "hip", "shed", "flat"].includes(payload?.roofType) ? payload.roofType : "gable",
    roofColor: hex(payload?.roofColor),
    sidingColor: hex(payload?.sidingColor),
    confidence: Math.min(1, Math.max(0, num(payload?.confidence, 0.7))),
    source: "ai",
  };
}
