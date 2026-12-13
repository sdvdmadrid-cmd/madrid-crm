/**
 * Site constraints: property line, setback guides, drainage annotations.
 * Inch geometry only — no canvas engines.
 */

import {
  pointInPolygon,
  polygonArea,
  polylineLength,
  rectToPoints,
  shapePoints,
} from "./cad-geometry.js";

export const LAYER_CONSTRAINTS = "layer-constraints";
export const SITE_ROLE_PROPERTY = "property";
export const SITE_ROLE_DRAINAGE = "drainage";

export const DEFAULT_SETBACKS = {
  mode: "uniform",
  uniformFt: 5,
  frontFt: 5,
  sideFt: 5,
  rearFt: 5,
};

function nid(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function normalizeSetbacks(input = {}) {
  const mode = input.mode === "sides" ? "sides" : "uniform";
  const clamp = (value, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.min(200, n);
  };
  const uniformFt = clamp(input.uniformFt, 5);
  return {
    mode,
    uniformFt,
    frontFt: clamp(input.frontFt, uniformFt),
    sideFt: clamp(input.sideFt, uniformFt),
    rearFt: clamp(input.rearFt, uniformFt),
  };
}

export function createPropertyLine({
  points,
  x,
  y,
  width,
  height,
  setbacks = DEFAULT_SETBACKS,
  id = nid("prop"),
} = {}) {
  const verts =
    Array.isArray(points) && points.length >= 3
      ? points.map((p) => ({ x: Number(p.x), y: Number(p.y) }))
      : rectToPoints({ x, y, width, height });
  if (verts.length < 3) return null;
  return {
    id,
    type: "poly",
    layerId: LAYER_CONSTRAINTS,
    siteRole: SITE_ROLE_PROPERTY,
    points: verts,
    closed: true,
    setbacks: normalizeSetbacks(setbacks),
    label: "Línea de propiedad",
    fill: "rgba(234, 88, 12, 0.05)",
    stroke: "#ea580c",
  };
}

export function createPropertyRect({
  x = 0,
  y = 0,
  width = 600,
  height = 480,
  setbacks = DEFAULT_SETBACKS,
  id = nid("prop"),
} = {}) {
  return createPropertyLine({
    x: Number(x),
    y: Number(y),
    width: Math.abs(Number(width) || 0),
    height: Math.abs(Number(height) || 0),
    setbacks,
    id,
  });
}

export function createDrainagePath({
  points = [],
  gradePercent = 2,
  id = nid("drain"),
  label,
} = {}) {
  const verts = (Array.isArray(points) ? points : [])
    .map((p) => ({ x: Number(p.x), y: Number(p.y) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (verts.length < 2) return null;
  const grade = Number.isFinite(Number(gradePercent)) ? Number(gradePercent) : 2;
  return {
    id,
    type: "drainage",
    layerId: LAYER_CONSTRAINTS,
    siteRole: SITE_ROLE_DRAINAGE,
    points: verts,
    closed: false,
    gradePercent: grade,
    label: label || `Drenaje ${grade}%`,
    fill: "none",
    stroke: "#0ea5e9",
  };
}

export function isPropertyShape(shape = {}) {
  return shape.siteRole === SITE_ROLE_PROPERTY || shape.siteRole === "property";
}

export function isDrainageShape(shape = {}) {
  return shape.type === "drainage" || shape.siteRole === SITE_ROLE_DRAINAGE;
}

export function propertyPoints(shape = {}) {
  if (!shape) return [];
  if (shape.type === "poly" && Array.isArray(shape.points) && shape.points.length >= 3) {
    return shape.points.map((p) => ({ x: Number(p.x), y: Number(p.y) }));
  }
  if (shape.type === "rect") return rectToPoints(shape);
  return shapePoints(shape);
}

export function propertyAreaSqIn(shape = {}) {
  return polygonArea(propertyPoints(shape));
}

export function propertyPerimeterIn(shape = {}) {
  const points = propertyPoints(shape);
  if (points.length < 2) return 0;
  return polylineLength([...points, points[0]]);
}

/** Signed shoelace / 2. Positive ⇒ clockwise in y-down plan space. */
export function polygonSignedArea(points = []) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += Number(a.x) * Number(b.y) - Number(b.x) * Number(a.y);
  }
  return sum / 2;
}

/**
 * Classify each edge as front / side / rear from the AABB of the polygon.
 * Front = toward min Y (top of plan); rear = max Y; left/right = sides.
 */
export function classifyPropertyEdges(points = []) {
  if (!Array.isArray(points) || points.length < 3) return [];
  const xs = points.map((p) => Number(p.x));
  const ys = points.map((p) => Number(p.y));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const mx = (Number(a.x) + Number(b.x)) / 2;
    const my = (Number(a.y) + Number(b.y)) / 2;
    const dx = Math.abs(mx - midX);
    const dy = Math.abs(my - midY);
    let side = "side";
    if (dy >= dx) side = my <= midY ? "front" : "rear";
    return { index: i, side, a, b };
  });
}

export function setbackDistancesIn(points = [], setbacks = DEFAULT_SETBACKS) {
  const cfg = normalizeSetbacks(setbacks);
  const edges = classifyPropertyEdges(points);
  if (cfg.mode === "uniform") {
    const d = cfg.uniformFt * 12;
    return edges.map(() => d);
  }
  return edges.map((edge) => {
    if (edge.side === "front") return cfg.frontFt * 12;
    if (edge.side === "rear") return cfg.rearFt * 12;
    return cfg.sideFt * 12;
  });
}

/**
 * Inward offset of a closed ring. Positive edgeDistances are inches toward the interior.
 * Uses parallel-edge intersections so a 5 ft setback is a true 60 in inset on each edge.
 */
export function offsetInward(points = [], edgeDistances = []) {
  if (!Array.isArray(points) || points.length < 3) return [];
  const count = points.length;
  const dists = edgeDistances.length === count
    ? edgeDistances.map((d) => Math.max(0, Number(d) || 0))
    : Array(count).fill(Math.max(0, Number(edgeDistances[0]) || 0));

  const signed = polygonSignedArea(points);
  // CW (signed > 0 in y-down): inward = CCW rotate of edge dir = (-dy, dx)
  // CCW (signed < 0): inward = CW rotate = (dy, -dx)
  const cw = signed >= 0;

  const lines = [];
  for (let i = 0; i < count; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % count];
    const dx = Number(b.x) - Number(a.x);
    const dy = Number(b.y) - Number(a.y);
    const len = Math.hypot(dx, dy) || 1;
    const nx = cw ? -dy / len : dy / len;
    const ny = cw ? dx / len : -dx / len;
    const d = dists[i];
    lines.push({
      a: { x: Number(a.x) + nx * d, y: Number(a.y) + ny * d },
      b: { x: Number(b.x) + nx * d, y: Number(b.y) + ny * d },
    });
  }

  const out = [];
  for (let i = 0; i < count; i += 1) {
    const prev = lines[(i + count - 1) % count];
    const curr = lines[i];
    const hit = lineIntersection(prev.a, prev.b, curr.a, curr.b);
    out.push(hit || {
      x: (prev.b.x + curr.a.x) / 2,
      y: (prev.b.y + curr.a.y) / 2,
    });
  }
  return out;
}

function lineIntersection(a1, a2, b1, b2) {
  const d = (a2.x - a1.x) * (b2.y - b1.y) - (a2.y - a1.y) * (b2.x - b1.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((b1.x - a1.x) * (b2.y - b1.y) - (b1.y - a1.y) * (b2.x - b1.x)) / d;
  return { x: a1.x + t * (a2.x - a1.x), y: a1.y + t * (a2.y - a1.y) };
}

export function computeSetbackPolygon(propertyShape, setbacks) {
  const points = propertyPoints(propertyShape);
  if (points.length < 3) return [];
  const cfg = setbacks || propertyShape.setbacks || DEFAULT_SETBACKS;
  const distances = setbackDistancesIn(points, cfg);
  const inset = offsetInward(points, distances);
  if (inset.length < 3) return [];
  const area = polygonArea(inset);
  if (!(area > 0) || area >= polygonArea(points)) return [];
  return inset;
}

export function listPropertyShapes(geometry = {}) {
  const layers = Array.isArray(geometry.layers) ? geometry.layers : [];
  return layers.flatMap((layer) =>
    (Array.isArray(layer.shapes) ? layer.shapes : []).filter(isPropertyShape),
  );
}

export function listDrainageShapes(geometry = {}) {
  const layers = Array.isArray(geometry.layers) ? geometry.layers : [];
  return layers.flatMap((layer) =>
    (Array.isArray(layer.shapes) ? layer.shapes : []).filter(isDrainageShape),
  );
}

export function setbacksForShape(shape = {}) {
  return normalizeSetbacks(shape.setbacks || DEFAULT_SETBACKS);
}

export function updatePropertySetbacks(geometry, shapeId, nextSetbacks) {
  const setbacks = normalizeSetbacks(nextSetbacks);
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).map((shape) =>
        shape.id === shapeId && isPropertyShape(shape) ? { ...shape, setbacks } : shape,
      ),
    })),
  };
}

export function updateDrainageGrade(geometry, shapeId, gradePercent) {
  const grade = Number(gradePercent);
  const safe = Number.isFinite(grade) ? Math.max(-50, Math.min(50, grade)) : 2;
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).map((shape) =>
        shape.id === shapeId && isDrainageShape(shape)
          ? { ...shape, gradePercent: safe, label: `Drenaje ${safe}%` }
          : shape,
      ),
    })),
  };
}

/** Arrow geometry along an open path (flow first → last). */
export function drainageArrowMarks(points = [], every = 1) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const marks = [];
  const step = Math.max(1, Number(every) || 1);
  for (let i = step; i < points.length; i += step) {
    const a = points[i - 1];
    const b = points[i];
    const dx = Number(b.x) - Number(a.x);
    const dy = Number(b.y) - Number(a.y);
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const tip = { x: Number(b.x), y: Number(b.y) };
    const size = Math.min(14, Math.max(8, len * 0.12));
    marks.push({
      tip,
      left: { x: tip.x - ux * size + px * size * 0.45, y: tip.y - uy * size + py * size * 0.45 },
      right: { x: tip.x - ux * size - px * size * 0.45, y: tip.y - uy * size - py * size * 0.45 },
      mid: {
        x: (Number(a.x) + Number(b.x)) / 2,
        y: (Number(a.y) + Number(b.y)) / 2,
      },
      angle: (Math.atan2(uy, ux) * 180) / Math.PI,
    });
  }
  return marks;
}

/**
 * True when a hardscape vertex or centroid sits outside the buildable (setback) envelope
 * but the lot has a property line. Does not delete or clip — warning only.
 */
export function hardscapeOutsideSetback(geometry = {}) {
  const properties = listPropertyShapes(geometry);
  if (!properties.length) return [];
  const envelopes = properties
    .map((shape) => ({
      propertyId: shape.id,
      setback: computeSetbackPolygon(shape),
      lot: propertyPoints(shape),
    }))
    .filter((item) => item.setback.length >= 3);
  if (!envelopes.length) return [];

  const warnings = [];
  for (const layer of geometry.layers || []) {
    if (layer.id !== "layer-hardscape") continue;
    for (const shape of layer.shapes || []) {
      if (shape.type === "dimension" || shape.type === "measure" || shape.type === "note") continue;
      const samples = shapePoints(shape);
      if (!samples.length) continue;
      const xs = samples.map((p) => Number(p.x));
      const ys = samples.map((p) => Number(p.y));
      const center = {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
      const check = [center, ...samples.slice(0, 8)];
      for (const env of envelopes) {
        const outside = check.some(
          (pt) => pointInPolygon(pt, env.lot) && !pointInPolygon(pt, env.setback),
        );
        if (outside) {
          warnings.push({
            shapeId: shape.id,
            propertyId: env.propertyId,
            label: shape.label || shape.type,
          });
          break;
        }
      }
    }
  }
  return warnings;
}

export function normalizeConstraintShape(shape = {}) {
  if (!shape || typeof shape !== "object") return shape;
  if (isPropertyShape(shape)) {
    const points =
      Array.isArray(shape.points) && shape.points.length >= 3
        ? shape.points.slice(0, 256).map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }))
        : shape.type === "rect"
          ? rectToPoints(shape)
          : [];
    if (points.length < 3) return shape;
    return {
      ...shape,
      type: "poly",
      layerId: shape.layerId || LAYER_CONSTRAINTS,
      siteRole: SITE_ROLE_PROPERTY,
      points,
      closed: true,
      setbacks: normalizeSetbacks(shape.setbacks),
      label: String(shape.label || "Línea de propiedad").slice(0, 80),
      fill: shape.fill ?? "rgba(234, 88, 12, 0.05)",
      stroke: shape.stroke || "#ea580c",
    };
  }
  if (isDrainageShape(shape)) {
    const points = Array.isArray(shape.points)
      ? shape.points.slice(0, 256).map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }))
      : [
          { x: Number(shape.x1 || 0), y: Number(shape.y1 || 0) },
          { x: Number(shape.x2 || 0), y: Number(shape.y2 || 0) },
        ];
    if (points.length < 2) return shape;
    const grade = Number(shape.gradePercent);
    const gradePercent = Number.isFinite(grade) ? Math.max(-50, Math.min(50, grade)) : 2;
    return {
      ...shape,
      type: "drainage",
      layerId: shape.layerId || LAYER_CONSTRAINTS,
      siteRole: SITE_ROLE_DRAINAGE,
      points,
      closed: false,
      gradePercent,
      label: String(shape.label || `Drenaje ${gradePercent}%`).slice(0, 80),
      fill: "none",
      stroke: shape.stroke || "#0ea5e9",
    };
  }
  return shape;
}
