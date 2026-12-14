/**
 * Canonical CAD 2D geometry. Coordinates are inches (imperial) or mm (metric).
 * Keep this module free of canvas engines so CRM bundles never import Konva.
 */

import { normalizeSite } from "./cad-geo.js";
import { getCadProduct, productSnapshot, productTakeoffLines } from "./cad-product-library.js";
import {
  computeAssemblyTakeoffs,
  normalizeAssembliesByGroupId,
  normalizeAssemblyProfile,
} from "./cad-hardscape-assembly.js";
import { normalizeOutdoorShape, outdoorTakeoffLines } from "./cad-outdoor.js";
import {
  isDrainageShape,
  isPropertyShape,
  normalizeConstraintShape,
  propertyPerimeterIn,
} from "./cad-site-constraints.js";

export const CAD_GEOMETRY_VERSION = 1;
export const MAX_GEOMETRY_CHARS = 1_500_000;
export const GRID_INCHES = 6;
export const PX_PER_INCH = 4;
export const PX_PER_MM = 0.15;
export const VIEW_W = 1200;
export const VIEW_H = 800;
export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 8;

export function worldUnit(unitSystem) {
  return unitSystem === "metric" ? PX_PER_MM : PX_PER_INCH;
}

/** Map a pointer event on the SVG to viewBox pixels (xMidYMid meet). */
export function clientToViewBox(event, viewW = VIEW_W, viewH = VIEW_H) {
  const node = event.currentTarget;
  const box = node?.getBoundingClientRect?.();
  if (!box || !box.width || !box.height) return { x: 0, y: 0, scale: 1 };
  const vb = node.viewBox?.baseVal;
  const vw = Number(vb?.width) > 0 ? vb.width : viewW;
  const vh = Number(vb?.height) > 0 ? vb.height : viewH;
  return {
    x: ((event.clientX - box.left) / box.width) * vw,
    y: ((event.clientY - box.top) / box.height) * vh,
    scale: box.width / vw || 1,
  };
}

/** Pan/zoom so a world rectangle sits in the middle of the view. */
export function fitWorldToView({
  x = 0,
  y = 0,
  widthIn = 1,
  heightIn = 1,
  unitSystem = "imperial",
  pad = 12,
  viewW = VIEW_W,
  viewH = VIEW_H,
} = {}) {
  const unit = worldUnit(unitSystem);
  const w = Math.max(1, Number(widthIn) || 1);
  const h = Math.max(1, Number(heightIn) || 1);
  const vw = Math.max(320, Number(viewW) || VIEW_W);
  const vh = Math.max(240, Number(viewH) || VIEW_H);
  const zoom = Math.min(
    MAX_ZOOM,
    Math.max(MIN_ZOOM, Math.min((vw - pad * 2) / (w * unit), (vh - pad * 2) / (h * unit))),
  );
  return {
    zoom,
    pan: {
      x: (vw - w * zoom * unit) / 2 - Number(x || 0) * zoom * unit,
      y: (vh - h * zoom * unit) / 2 - Number(y || 0) * zoom * unit,
    },
  };
}

export const DEFAULT_LAYERS = [
  { id: "layer-site", name: "Site", visible: true, locked: false, color: "#64748b" },
  { id: "layer-constraints", name: "Restricciones", visible: true, locked: false, color: "#ea580c" },
  { id: "layer-hardscape", name: "Hardscape", visible: true, locked: false, color: "#2dd4bf" },
  { id: "layer-plants", name: "Plantings", visible: true, locked: false, color: "#4ade80" },
  { id: "layer-lighting", name: "Lighting", visible: true, locked: false, color: "#fde047" },
  { id: "layer-walls", name: "Walls", visible: true, locked: false, color: "#fb7185" },
  { id: "layer-dims", name: "Dimensions", visible: true, locked: false, color: "#fbbf24" },
];

export function createEmptyGeometry({ unitSystem = "imperial", templateKey = "" } = {}) {
  const geometry = {
    version: CAD_GEOMETRY_VERSION,
    unitSystem: unitSystem === "metric" ? "metric" : "imperial",
    northDeg: 0,
    site: null,
    meta: { assembly: normalizeAssemblyProfile({}) },
    layers: DEFAULT_LAYERS.map((layer) => ({ ...layer, shapes: [] })),
  };
  if (templateKey === "patio_12x12") {
    const patio = createPatioTemplate();
    const hardscape = geometry.layers.find((layer) => layer.id === "layer-hardscape");
    const dims = geometry.layers.find((layer) => layer.id === "layer-dims");
    hardscape.shapes.push(patio);
    dims.shapes.push(
      createDimension({
        x1: patio.x,
        y1: patio.y - 18,
        x2: patio.x + patio.width,
        y2: patio.y - 18,
        label: "12 ft",
      }),
      createDimension({
        x1: patio.x - 18,
        y1: patio.y,
        x2: patio.x - 18,
        y2: patio.y + patio.height,
        label: "12 ft",
      }),
    );
  }
  return geometry;
}

export function createPatioTemplate() {
  const paver = getCadProduct("cad-paver-holland-6x9");
  return {
    id: "shape-patio",
    type: "rect",
    layerId: "layer-hardscape",
    x: 48,
    y: 48,
    width: 144,
    height: 144,
    label: paver?.name || "Patio 12×12",
    fill: "rgba(45, 212, 191, 0.18)",
    stroke: paver?.color || "#2dd4bf",
    ...productSnapshot(paver),
  };
}

export function createDimension({ x1, y1, x2, y2, label = "" }) {
  return {
    id: `dim-${Math.random().toString(36).slice(2, 8)}`,
    type: "dimension",
    layerId: "layer-dims",
    x1,
    y1,
    x2,
    y2,
    label,
    fill: "none",
    stroke: "#fbbf24",
  };
}

export function snapToGrid(value, grid = GRID_INCHES) {
  const size = Number(grid) > 0 ? Number(grid) : GRID_INCHES;
  return Math.round(Number(value || 0) / size) * size;
}

export function polygonArea(points = []) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += Number(a.x) * Number(b.y) - Number(b.x) * Number(a.y);
  }
  return Math.abs(sum) / 2;
}

export function polylineLength(points = []) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    const dx = Number(points[i].x) - Number(points[i - 1].x);
    const dy = Number(points[i].y) - Number(points[i - 1].y);
    length += Math.hypot(dx, dy);
  }
  return length;
}

export function rectToPoints(shape = {}) {
  const x = Number(shape.x || 0);
  const y = Number(shape.y || 0);
  const width = Number(shape.width || 0);
  const height = Number(shape.height || 0);
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

export function circleToPoints(shape = {}, steps = 48) {
  const cx = Number(shape.cx || 0);
  const cy = Number(shape.cy || 0);
  const r = Number(shape.r || 0);
  const points = [];
  for (let i = 0; i < steps; i += 1) {
    const angle = (Math.PI * 2 * i) / steps;
    points.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
  }
  return points;
}

export function rotatePoint(point, origin, degrees = 0) {
  const rad = (Number(degrees) * Math.PI) / 180;
  const dx = Number(point.x) - Number(origin.x);
  const dy = Number(point.y) - Number(origin.y);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: Number(origin.x) + dx * cos - dy * sin,
    y: Number(origin.y) + dx * sin + dy * cos,
  };
}

/** Sample a circular arc. Angles are radians in y-down plan coordinates. */
export function arcPolyline(shape = {}, steps = 24) {
  const cx = Number(shape.cx || 0);
  const cy = Number(shape.cy || 0);
  const r = Number(shape.r || 0);
  const start = Number(shape.startAngle || 0);
  const sweep = Number(shape.sweep || 0);
  const count = Math.max(4, Number(steps) || 24);
  const points = [];
  for (let i = 0; i <= count; i += 1) {
    const angle = start + (sweep * i) / count;
    points.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
  }
  return points;
}

export function arcLengthIn(shape = {}) {
  return Math.abs(Number(shape.r || 0)) * Math.abs(Number(shape.sweep || 0));
}

export function shapePoints(shape = {}) {
  let points = [];
  if (shape.type === "rect") points = rectToPoints(shape);
  else if (shape.type === "circle") points = circleToPoints(shape);
  else if (shape.type === "block") {
    points = circleToPoints({ cx: shape.x, cy: shape.y, r: Number(shape.r || 12) });
  } else if (shape.type === "drainage" && Array.isArray(shape.points)) points = shape.points;
  else if (shape.type === "poly" && Array.isArray(shape.points)) points = shape.points;
  else if (shape.type === "arc") points = arcPolyline(shape);
  else if (shape.type === "note") {
    points = [{ x: Number(shape.x || 0), y: Number(shape.y || 0) }];
  } else if (shape.type === "line" || shape.type === "measure" || shape.type === "dimension" || shape.type === "wall") {
    points = [
      { x: Number(shape.x1 || 0), y: Number(shape.y1 || 0) },
      { x: Number(shape.x2 || 0), y: Number(shape.y2 || 0) },
    ];
  }
  const rotation = Number(shape.rotation || 0);
  if (rotation && shape.type === "rect" && points.length) {
    const origin = {
      x: Number(shape.x || 0) + Number(shape.width || 0) / 2,
      y: Number(shape.y || 0) + Number(shape.height || 0) / 2,
    };
    return points.map((point) => rotatePoint(point, origin, rotation));
  }
  return points;
}

export function shapeBounds(shape = {}) {
  const points = shapePoints(shape);
  if (!points.length) return { x: 0, y: 0, width: 0, height: 0 };
  const xs = points.map((point) => Number(point.x));
  const ys = points.map((point) => Number(point.y));
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

/** A scale bar whose labeled length matches the current zoom. */
export function scaleBarSpec({ zoom = 1, unitSystem = "imperial", targetPx = 120 } = {}) {
  const unit = worldUnit(unitSystem);
  const safeZoom = Math.max(MIN_ZOOM, Number(zoom) || 1);
  const inches = (Number(targetPx) || 120) / (safeZoom * unit);
  const steps = unitSystem === "metric"
    ? [100, 200, 500, 1000, 2000, 5000, 10000, 20000]
    : [12, 24, 60, 120, 240, 600, 1200, 2400, 6000];
  let lengthWorld = steps[0];
  const limit = inches * 1.35;
  for (const step of steps) {
    if (step <= limit) lengthWorld = step;
  }
  return {
    lengthWorld,
    widthPx: lengthWorld * safeZoom * unit,
    label: formatLength(lengthWorld, unitSystem),
  };
}

export function collectSnapPoints(geometry = {}) {
  const points = [];
  for (const shape of listShapes(geometry)) {
    const verts = shapePoints(shape);
    for (const vertex of verts) points.push({ ...vertex, kind: "end" });
    for (let i = 1; i < verts.length; i += 1) {
      points.push({
        x: (verts[i - 1].x + verts[i].x) / 2,
        y: (verts[i - 1].y + verts[i].y) / 2,
        kind: "mid",
      });
    }
    if (shape.type === "circle") {
      points.push({ x: Number(shape.cx || 0), y: Number(shape.cy || 0), kind: "center" });
    }
    if (shape.type === "block") {
      points.push({ x: Number(shape.x || 0), y: Number(shape.y || 0), kind: "center" });
    }
    if (shape.type === "rect" || (shape.type === "poly" && shape.closed && verts.length > 2)) {
      const xs = verts.map((p) => p.x);
      const ys = verts.map((p) => p.y);
      points.push({
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
        kind: "center",
      });
    }
  }
  return points;
}

function segmentIntersection(a1, a2, b1, b2) {
  const d = (a2.x - a1.x) * (b2.y - b1.y) - (a2.y - a1.y) * (b2.x - b1.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((b1.x - a1.x) * (b2.y - b1.y) - (b1.y - a1.y) * (b2.x - b1.x)) / d;
  const u = ((b1.x - a1.x) * (a2.y - a1.y) - (b1.y - a1.y) * (a2.x - a1.x)) / d;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a1.x + t * (a2.x - a1.x), y: a1.y + t * (a2.y - a1.y), kind: "int" };
}

export function collectIntersections(geometry = {}) {
  const segs = [];
  for (const shape of listShapes(geometry)) {
    const verts = shapePoints(shape);
    for (let i = 1; i < verts.length; i += 1) segs.push([verts[i - 1], verts[i]]);
    if (shape.closed && verts.length > 2) segs.push([verts[verts.length - 1], verts[0]]);
  }
  const hits = [];
  for (let i = 0; i < segs.length; i += 1) {
    for (let j = i + 1; j < segs.length; j += 1) {
      const hit = segmentIntersection(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
      if (hit) hits.push(hit);
    }
  }
  return hits;
}

export function nearestOnShapes(point, geometry = {}, threshold = 8) {
  let best = null;
  for (const shape of listShapes(geometry)) {
    const verts = shapePoints(shape);
    const closed = Boolean(shape.closed) || shape.type === "rect" || shape.type === "circle";
    const count = closed && verts.length > 2 ? verts.length : verts.length - 1;
    for (let i = 0; i < count; i += 1) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
      const x = a.x + t * dx;
      const y = a.y + t * dy;
      const dist = Math.hypot(point.x - x, point.y - y);
      if (dist <= threshold && (!best || dist < best.dist)) {
        best = { x, y, kind: "near", dist };
      }
    }
  }
  return best;
}

export function wallPolygon(shape = {}) {
  const x1 = Number(shape.x1 || 0);
  const y1 = Number(shape.y1 || 0);
  const x2 = Number(shape.x2 || 0);
  const y2 = Number(shape.y2 || 0);
  const thickness = Number(shape.thickness || 8);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (thickness / 2);
  const ny = (dx / len) * (thickness / 2);
  return [
    { x: x1 + nx, y: y1 + ny },
    { x: x2 + nx, y: y2 + ny },
    { x: x2 - nx, y: y2 - ny },
    { x: x1 - nx, y: y1 - ny },
  ];
}

export function snapWorld(point, geometry, { unitSystem = "imperial", orthoFrom = null, polarFrom = null } = {}) {
  let x = Number(point.x || 0);
  let y = Number(point.y || 0);
  if (polarFrom) {
    const dx = x - polarFrom.x;
    const dy = y - polarFrom.y;
    const angle = Math.atan2(dy, dx);
    const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    x = polarFrom.x + Math.cos(snapped) * len;
    y = polarFrom.y + Math.sin(snapped) * len;
  } else if (orthoFrom) {
    if (Math.abs(x - orthoFrom.x) >= Math.abs(y - orthoFrom.y)) y = orthoFrom.y;
    else x = orthoFrom.x;
  }
  const grid = unitSystem === "metric" ? 100 : GRID_INCHES;
  const threshold = unitSystem === "metric" ? 80 : 8;
  const gridPoint = { x: snapToGrid(x, grid), y: snapToGrid(y, grid), kind: "grid" };
  const near = nearestOnShapes({ x, y }, geometry, threshold);
  const candidates = [
    ...collectSnapPoints(geometry),
    ...collectIntersections(geometry),
    ...(near ? [near] : []),
    gridPoint,
  ];
  const rank = { end: 0, int: 1, mid: 2, center: 3, near: 4, grid: 5 };
  const pick = (pool, fallback) => {
    let best = fallback;
    let bestDist = Math.hypot(fallback.x - x, fallback.y - y);
    for (const candidate of pool) {
      const dist = Math.hypot(candidate.x - x, candidate.y - y);
      if (dist > threshold) continue;
      const better =
        dist + 1e-6 < bestDist ||
        (Math.abs(dist - bestDist) <= 1e-6 &&
          (rank[candidate.kind] ?? 9) < (rank[best.kind] ?? 9));
      if (better) {
        best = candidate;
        bestDist = dist;
      }
    }
    return best;
  };
  const geometric = candidates.filter((candidate) =>
    ["end", "int", "mid", "center"].includes(candidate.kind),
  );
  const geometricHit = geometric.some(
    (candidate) => Math.hypot(candidate.x - x, candidate.y - y) <= threshold,
  );
  const best = geometricHit ? pick(geometric, geometric[0]) : pick(candidates, gridPoint);
  return { x: best.x, y: best.y, kind: best.kind || "grid" };
}

export function offsetClosed(points = [], distance = 0) {
  if (!Array.isArray(points) || points.length < 3) return [];
  const d = Number(distance || 0);
  const count = points.length;
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const prev = points[(i + count - 1) % count];
    const curr = points[i];
    const next = points[(i + 1) % count];
    const n1x = curr.y - prev.y;
    const n1y = prev.x - curr.x;
    const n2x = next.y - curr.y;
    const n2y = curr.x - next.x;
    const l1 = Math.hypot(n1x, n1y) || 1;
    const l2 = Math.hypot(n2x, n2y) || 1;
    let nx = n1x / l1 + n2x / l2;
    let ny = n1y / l1 + n2y / l2;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    out.push({ x: curr.x + nx * d, y: curr.y + ny * d });
  }
  return out;
}

export function pointInPolygon(point, vertices = []) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i, i += 1) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / ((yj - yi) || Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

export function hitTest(geometry, point, slop = 6) {
  const locked = new Set(
    (geometry.layers || []).filter((layer) => layer.locked).map((layer) => layer.id),
  );
  const shapes = listShapes(geometry).slice().reverse();
  for (const shape of shapes) {
    if (locked.has(shape.layerId)) continue;
    if (shape.type === "note") {
      const near = Math.hypot(point.x - Number(shape.x || 0), point.y - Number(shape.y || 0));
      if (near <= Math.max(slop, 14)) return shape;
      continue;
    }
    const verts = shape.type === "wall" ? wallPolygon(shape) : shapePoints(shape);
    if (shape.type === "block") {
      const radius = Number(shape.r || 12);
      if (Math.hypot(point.x - Number(shape.x || 0), point.y - Number(shape.y || 0)) <= radius + slop) {
        return shape;
      }
    }
    if (
      shape.type === "rect" ||
      shape.type === "circle" ||
      shape.type === "wall" ||
      (shape.type === "poly" && shape.closed)
    ) {
      if (pointInPolygon(point, verts)) return shape;
    }
    for (let i = 1; i < verts.length; i += 1) {
      if (distanceToSegment(point, verts[i - 1], verts[i]) <= slop) return shape;
    }
    if (shape.closed && verts.length > 2 && distanceToSegment(point, verts[0], verts[verts.length - 1]) <= slop) {
      return shape;
    }
  }
  return null;
}

export function formatLength(value, unitSystem = "imperial") {
  const amount = Number(value || 0);
  if (unitSystem === "metric") {
    if (amount >= 1000) return `${(amount / 1000).toFixed(2)} m`;
    return `${amount.toFixed(0)} mm`;
  }
  const feet = Math.floor(amount / 12);
  const inches = Math.round(amount % 12);
  if (feet <= 0) return `${inches} in`;
  if (inches === 0) return `${feet} ft`;
  return `${feet} ft ${inches} in`;
}

export function formatArea(value, unitSystem = "imperial") {
  const amount = Number(value || 0);
  if (unitSystem === "metric") {
    return `${(amount / 1_000_000).toFixed(2)} m²`;
  }
  return `${(amount / 144).toFixed(1)} sq ft`;
}

export function listShapes(geometry = {}) {
  const layers = Array.isArray(geometry.layers) ? geometry.layers : [];
  return layers.flatMap((layer) =>
    layer?.visible === false ? [] : Array.isArray(layer.shapes) ? layer.shapes : [],
  );
}

export function computeTakeoffs(geometry = {}) {
  const unitSystem = geometry.unitSystem === "metric" ? "metric" : "imperial";
  const shapes = listShapes(geometry);
  const lines = [];

  for (const shape of shapes) {
    if (shape.type === "dimension" || shape.type === "measure" || shape.type === "note") continue;
    const outdoor = outdoorTakeoffLines(shape, geometry);
    if (outdoor) {
      lines.push(...outdoor);
      continue;
    }
    if (isPropertyShape(shape)) {
      const length = propertyPerimeterIn(shape);
      lines.push({
        label: shape.label || "Línea de propiedad",
        qty: unitSystem === "metric" ? length / 1000 : length / 12,
        unit: unitSystem === "metric" ? "m" : "lf",
        sourceShapeIds: [shape.id],
      });
      continue;
    }
    if (isDrainageShape(shape)) {
      const length = polylineLength(shapePoints(shape));
      lines.push({
        label: shape.label || "Drenaje",
        qty: unitSystem === "metric" ? length / 1000 : length / 12,
        unit: unitSystem === "metric" ? "m" : "lf",
        sourceShapeIds: [shape.id],
      });
      continue;
    }
    if (shape.type === "arc") {
      const length = arcLengthIn(shape);
      lines.push({
        label: shape.label || "Arc",
        qty: unitSystem === "metric" ? length / 1000 : length / 12,
        unit: unitSystem === "metric" ? "m" : "lf",
        sourceShapeIds: [shape.id],
      });
      continue;
    }
    const area = polygonArea(shapePoints(shape));
    const length = polylineLength(shapePoints(shape));
    if (shape.productId || shape.productName) {
      lines.push(
        ...productTakeoffLines(shape, {
          areaSqIn: area,
          lengthIn: length,
          unitSystem,
        }),
      );
      continue;
    }
    if (shape.type === "block") {
      lines.push({
        label: shape.label || "Plant",
        qty: 1,
        unit: "ea",
        sourceShapeIds: [shape.id],
      });
      continue;
    }
    if (shape.type === "rect" || shape.type === "circle" || (shape.type === "poly" && shape.closed)) {
      lines.push({
        label: shape.label || "Area",
        qty: unitSystem === "metric" ? area / 1_000_000 : area / 144,
        unit: unitSystem === "metric" ? "m2" : "sq_ft",
        sourceShapeIds: [shape.id],
      });
      continue;
    }
    if (shape.type === "line" || shape.type === "wall" || shape.type === "poly") {
      lines.push({
        label: shape.label || (shape.type === "wall" ? "Wall" : "Length"),
        qty: unitSystem === "metric" ? length / 1000 : length / 12,
        unit: unitSystem === "metric" ? "m" : "lf",
        sourceShapeIds: [shape.id],
      });
    }
  }

  lines.push(...computeAssemblyTakeoffs(geometry));

  return lines.map((line) => ({
    ...line,
    qty: Number(Number(line.qty || 0).toFixed(4)),
  }));
}

export function rollupTakeoffs(lines = []) {
  const byKey = new Map();
  for (const line of lines) {
    const key = `${line.productId || line.label}|${line.unit}`;
    const prev = byKey.get(key);
    if (prev) {
      prev.qty += Number(line.qty || 0);
      continue;
    }
    byKey.set(key, { ...line, qty: Number(line.qty || 0) });
  }
  return [...byKey.values()].map((line) => ({
    ...line,
    qty: Number(Number(line.qty).toFixed(4)),
  }));
}

export function summarizeTakeoffs(lines = []) {
  const byUnit = new Map();
  for (const line of lines) {
    const key = line.unit;
    byUnit.set(key, (byUnit.get(key) || 0) + Number(line.qty || 0));
  }
  return [...byUnit.entries()].map(([unit, qty]) => ({
    unit,
    qty: Number(qty.toFixed(4)),
  }));
}

export function assertGeometrySize(geometry) {
  const serialized = JSON.stringify(geometry || {});
  if (serialized.length > MAX_GEOMETRY_CHARS) {
    throw new Error("Drawing is too large to save. Simplify shapes and try again.");
  }
  return serialized.length;
}

export function normalizeReference(input) {
  if (!input || typeof input !== "object") return null;
  const rawUrl = String(input.imageUrl || "");
  const imageUrl = rawUrl.startsWith("data:image/")
    ? rawUrl.slice(0, 800_000)
    : rawUrl.startsWith("blob:")
      ? ""
      : rawUrl.slice(0, 2000);
  if (!imageUrl) return null;
  const widthIn = Math.max(12, Number(input.widthIn) || 480);
  const heightIn = Math.max(12, Number(input.heightIn) || widthIn);
  return {
    name: String(input.name || "Referencia").slice(0, 120),
    imageUrl,
    x: Number(input.x || 0),
    y: Number(input.y || 0),
    widthIn,
    heightIn,
  };
}

export function normalizeGeometry(input = {}) {
  const unitSystem = input.unitSystem === "metric" ? "metric" : "imperial";
  const incoming = Array.isArray(input.layers) && input.layers.length
    ? input.layers
    : [];
  const have = new Set(incoming.map((layer) => layer.id));
  const layers = [
    ...incoming,
    ...DEFAULT_LAYERS.filter((layer) => !have.has(layer.id)).map((layer) => ({ ...layer, shapes: [] })),
  ];
  const metaIn = input.meta && typeof input.meta === "object" ? input.meta : {};
  return {
    version: CAD_GEOMETRY_VERSION,
    unitSystem,
    northDeg: Number(input.northDeg || 0),
    site: normalizeSite(input.site || {}) || null,
    reference: normalizeReference(input.reference),
    meta: {
      ...metaIn,
      assembly: normalizeAssemblyProfile(metaIn.assembly || {}),
      assembliesByGroupId: normalizeAssembliesByGroupId(metaIn.assembliesByGroupId || {}),
    },
    layers: layers.slice(0, 16).map((layer, index) => ({
      id: String(layer.id || `layer-${index}`),
      name: String(
        layer.id === "layer-constraints" ? layer.name || "Restricciones" : layer.name || "Layer",
      ).slice(0, 80),
      visible: layer.visible !== false,
      locked: Boolean(layer.locked),
      color: String(layer.color || DEFAULT_LAYERS[index % DEFAULT_LAYERS.length].color),
      shapes: Array.isArray(layer.shapes)
        ? layer.shapes.slice(0, 2000).map((shape) => normalizeConstraintShape(normalizeOutdoorShape(shape)))
        : [],
    })),
  };
}
