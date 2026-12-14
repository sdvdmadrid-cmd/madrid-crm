/**
 * Map CAD plan inches ↔ site aerial photo UVs for photo-textured 3D (roof + ground).
 */

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export function clamp01(value) {
  return Math.min(1, Math.max(0, num(value, 0)));
}

/** Plan point → UV on the site photo (0..1). v grows downward like the image. */
export function planToSiteUv(site = {}, x, y) {
  const w = Math.max(1, num(site.widthIn, 1));
  const h = Math.max(1, num(site.heightIn, 1));
  return {
    u: clamp01((num(x) - num(site.x)) / w),
    v: clamp01((num(y) - num(site.y)) / h),
  };
}

/** Axis-aligned box of plan points (inches). */
export function pointsBounds(points = []) {
  if (!points.length) return null;
  const xs = points.map((p) => num(p.x));
  const ys = points.map((p) => num(p.y));
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, widthIn: Math.max(...xs) - x, heightIn: Math.max(...ys) - y, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** Midpoint and outward normal of the wall that faces `side` (front = −y / north). */
export function facadePlacement(points = [], side = "front", wallHeightIn = 108) {
  if (points.length < 2) return null;
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const mx = (num(a.x) + num(b.x)) / 2;
    const my = (num(a.y) + num(b.y)) / 2;
    const dx = num(b.x) - num(a.x);
    const dy = num(b.y) - num(a.y);
    const len = Math.hypot(dx, dy) || 1;
    // outward normal: rotate edge 90° (assuming CCW footprint, outward is right of edge direction for +y-down? plan is +y south)
    // For +y down (south), CCW ring: outward = (dy, -dx) normalized... check area sign.
    let nx = dy / len;
    let ny = -dx / len;
    // Prefer the wall whose outward normal points toward the requested side.
    const score =
      side === "front"
        ? -ny // front = north = −y
        : side === "back"
          ? ny
          : side === "left"
            ? -nx
            : nx;
    if (score > bestScore) {
      bestScore = score;
      best = {
        cx: mx,
        cy: my,
        widthIn: len,
        heightIn: wallHeightIn,
        nx,
        ny,
        // world yaw: +Z is plan +y; face outward
        yaw: Math.atan2(nx, ny),
      };
    }
  }
  return best;
}

/** Average a band of pixels from an HTMLImageElement / canvas source → #rrggbb. */
export function sampleImageHex(image, { u0 = 0.2, v0 = 0.35, u1 = 0.8, v1 = 0.75 } = {}) {
  if (!image?.naturalWidth || typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  const w = 48;
  const h = 32;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "";
  try {
    const sx = Math.floor(clamp01(u0) * image.naturalWidth);
    const sy = Math.floor(clamp01(v0) * image.naturalHeight);
    const sw = Math.max(1, Math.floor((clamp01(u1) - clamp01(u0)) * image.naturalWidth));
    const sh = Math.max(1, Math.floor((clamp01(v1) - clamp01(v0)) * image.naturalHeight));
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n += 1;
    }
    if (!n) return "";
    const hex = (v) => Math.round(v / n).toString(16).padStart(2, "0");
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  } catch {
    return "";
  }
}
