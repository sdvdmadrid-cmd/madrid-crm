/**
 * Building / house model for the Design Studio.
 *
 * A building is ONE closed poly shape (`kind: "building"`) in layer-site. Walls are DERIVED from the
 * footprint (one wall per edge) so editing a vertex or the exact size always keeps walls consistent.
 * Doors/windows are data on the building (`openings`), positioned by wall index + offset along the wall.
 *
 * Plan units: coordinates are inches (imperial) or mm (metric). Vertical dimensions (wall height,
 * sill, door height) are always inches. `k` = coordinate units per inch (1 imperial, 25.4 metric).
 *
 * Near-leaf module: only imports the leaf catalog cad-house-materials so cad-geometry / cad-hardscape-design\n * can depend on it without cycles.
 */

import {
  OPENING_STYLES,
  coerceStyle,
  normalizeFinish,
  normalizeOpeningLook,
  normalizeRoofFields,
  normalizeTrim,
  DEFAULT_SIDING,
  ROOF_SHAPES,
} from "./cad-house-materials.js";

export const BUILDING_KIND = "building";
export const DEFAULT_WALL_IN = 6;
export const DEFAULT_WALL_HEIGHT_IN = 108;

export const ROOF_TYPES = ROOF_SHAPES.map(({ id, label }) => ({ id, label }));

export const BUILDING_TYPES = [
  { id: "house", label: "Casa" },
  { id: "garage", label: "Garaje" },
  { id: "shed", label: "Cobertizo" },
  { id: "building", label: "Edificio" },
];

export const OPENING_KINDS = {
  door: { label: "Puerta", widthIn: 36, sillIn: 0, heightIn: 80 },
  slider: { label: "Puerta corrediza", widthIn: 72, sillIn: 0, heightIn: 80 },
  window: { label: "Ventana", widthIn: 36, sillIn: 36, heightIn: 48 },
  garage: { label: "Puerta de garaje", widthIn: 108, sillIn: 0, heightIn: 84 },
};

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const uid = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

export function isBuildingShape(shape) {
  return Boolean(shape && shape.kind === BUILDING_KIND && Array.isArray(shape.points) && shape.points.length >= 3);
}

export function listBuildings(geometry = {}) {
  return (geometry.layers || []).flatMap((layer) => (layer.shapes || []).filter(isBuildingShape));
}

export function rectPoints(x, y, width, height) {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

export function pointsArea(points = []) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += num(a.x) * num(b.y) - num(b.x) * num(a.y);
  }
  return Math.abs(sum) / 2;
}

function signedArea2(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += num(a.x) * num(b.y) - num(b.x) * num(a.y);
  }
  return sum;
}

export function pointsPerimeter(points = []) {
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(num(b.x) - num(a.x), num(b.y) - num(a.y));
  }
  return total;
}

export function pointsBox(points = []) {
  if (!points.length) return { x: 0, y: 0, width: 0, height: 0 };
  const xs = points.map((p) => num(p.x));
  const ys = points.map((p) => num(p.y));
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function defaultBuildingName(buildingType = "house") {
  return BUILDING_TYPES.find((item) => item.id === buildingType)?.label || "Casa";
}

export function createBuilding({
  points,
  x = 96,
  y = 96,
  widthIn = 480,
  heightIn = 336,
  name = "",
  buildingType = "house",
  wallIn = DEFAULT_WALL_IN,
  wallHeightIn = DEFAULT_WALL_HEIGHT_IN,
  stories = 1,
  roofType = "gable",
  openings = [],
  id = "",
  siding,
  wallFinish,
  roofMaterial,
  roofColor,
  roofPitch,
  roofOverhangIn,
  trim,
} = {}) {
  const pts = Array.isArray(points) && points.length >= 3
    ? points.map((p) => ({ x: num(p.x), y: num(p.y) }))
    : rectPoints(num(x), num(y), Math.max(24, num(widthIn)), Math.max(24, num(heightIn)));
  const type = BUILDING_TYPES.some((item) => item.id === buildingType) ? buildingType : "house";
  return normalizeBuilding({
    id: id || uid("bldg"),
    type: "poly",
    kind: BUILDING_KIND,
    layerId: "layer-site",
    points: pts,
    closed: true,
    label: name || defaultBuildingName(type),
    buildingType: type,
    wallIn,
    wallHeightIn,
    stories,
    roofType,
    openings,
    siding,
    wallFinish,
    roofMaterial,
    roofColor,
    roofPitch,
    roofOverhangIn,
    trim,
    fill: "rgba(148,163,184,0.16)",
    stroke: type === "house" ? "#e2e8f0" : "#94a3b8",
  });
}

/** Clamp every numeric field so a corrupt save never produces broken walls. */
export function normalizeBuilding(shape = {}) {
  if (!shape || shape.kind !== BUILDING_KIND) return shape;
  const points = (Array.isArray(shape.points) ? shape.points : [])
    .slice(0, 64)
    .map((p) => ({ x: num(p?.x), y: num(p?.y) }));
  const base = {
    ...shape,
    type: "poly",
    kind: BUILDING_KIND,
    layerId: shape.layerId || "layer-site",
    points,
    closed: true,
    buildingType: BUILDING_TYPES.some((item) => item.id === shape.buildingType) ? shape.buildingType : "house",
    wallIn: clamp(num(shape.wallIn, DEFAULT_WALL_IN), 2, 24),
    wallHeightIn: clamp(num(shape.wallHeightIn, DEFAULT_WALL_HEIGHT_IN), 60, 240),
    stories: clamp(Math.round(num(shape.stories, 1)), 1, 3),
    ...normalizeRoofFields(shape),
    siding: normalizeFinish(shape.siding, DEFAULT_SIDING),
    wallFinish: normalizeWallFinish(shape.wallFinish, points.length, shape.siding),
    trim: normalizeTrim(shape.trim),
    estimateHouse: shape.estimateHouse === true,
    label: String(shape.label || defaultBuildingName(shape.buildingType)).slice(0, 80),
  };
  const source = buildingProvenance(shape);
  if (points.length < 3) return { ...base, ...source, openings: [], parts: [], wallHeights: {}, heightVerifiedWalls: {} };
  const walls = buildingWalls(base);
  const openings = (Array.isArray(shape.openings) ? shape.openings : [])
    .slice(0, 64)
    .map((opening) => normalizeOpening(opening, walls))
    .filter(Boolean);
  const next = {
    ...base,
    ...source,
    openings,
    wallHeights: normalizeWallHeights(shape.wallHeights, walls.length),
    heightVerifiedWalls: normalizeHeightVerifiedWalls(shape.heightVerifiedWalls, walls.length),
  };
  return { ...next, parts: houseParts(next) };
}

const GEOMETRY_SOURCES = new Set(["openstreetmap", "usa-structures", "microsoft", "county", "measurement", "unspecified"]);

function buildingProvenance(shape = {}) {
  const geometrySource = GEOMETRY_SOURCES.has(shape.geometrySource) ? shape.geometrySource : "unspecified";
  const footprintVerified = shape.footprintVerified === true && geometrySource === "measurement";
  const heightVerified = shape.heightVerified === true && footprintVerified;
  const roofVerified = shape.roofVerified === true && footprintVerified;
  return {
    geometrySource,
    footprintVerified,
    heightVerified,
    roofVerified,
    estimated: !footprintVerified,
    osmId: shape.osmId ? String(shape.osmId).slice(0, 80) : "",
    traceSource: shape.traceSource ? String(shape.traceSource).slice(0, 80) : "",
    footprintAttribution: shape.footprintAttribution ? String(shape.footprintAttribution).slice(0, 160) : "",
    footprintLicense: shape.footprintLicense ? String(shape.footprintLicense).slice(0, 80) : "",
  };
}

function normalizeWallHeights(input, wallCount) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const [key, value] of Object.entries(input)) {
    const index = Math.round(Number(key));
    if (!Number.isInteger(index) || index < 0 || index >= wallCount) continue;
    const height = num(value, 0);
    if (height >= 60 && height <= 720) out[index] = height;
  }
  return out;
}

function normalizeHeightVerifiedWalls(input, wallCount) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const [key, value] of Object.entries(input)) {
    const index = Math.round(Number(key));
    if (!Number.isInteger(index) || index < 0 || index >= wallCount || value !== true) continue;
    out[index] = true;
  }
  return out;
}

export function wallHeightTotal(building, wallIndex) {
  const stories = clamp(Math.round(num(building?.stories, 1)), 1, 3);
  const fallback = num(building?.wallHeightIn, DEFAULT_WALL_HEIGHT_IN) * stories;
  const own = building?.wallHeights?.[wallIndex];
  if (own == null || own === "") return fallback;
  return clamp(num(own, fallback), 60, 720);
}

/** Per-wall siding overrides keyed by wall index (only walls that exist; empty = use building siding). */
function normalizeWallFinish(input, wallCount, buildingSiding) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  const fallback = normalizeFinish(buildingSiding, DEFAULT_SIDING);
  for (const [key, value] of Object.entries(input)) {
    const index = Math.round(Number(key));
    if (!Number.isInteger(index) || index < 0 || index >= wallCount || !value || typeof value !== "object") continue;
    out[index] = normalizeFinish(value, fallback);
  }
  return out;
}

/** Siding that applies to one wall (override first, then the building default). */
export function wallSiding(building, wallIndex) {
  const own = building?.wallFinish?.[wallIndex];
  return own ? normalizeFinish(own, DEFAULT_SIDING) : normalizeFinish(building?.siding, DEFAULT_SIDING);
}

export function buildingWalls(building, k = 1) {
  const pts = building?.points || [];
  const count = pts.length;
  if (count < 3) return [];
  const sign = signedArea2(pts) >= 0 ? 1 : -1;
  const thickness = num(building.wallIn, DEFAULT_WALL_IN) * k;
  return pts.map((a, index) => {
    const b = pts[(index + 1) % count];
    const dx = num(b.x) - num(a.x);
    const dy = num(b.y) - num(a.y);
    const len = Math.hypot(dx, dy);
    const safe = len || 1;
    const ux = dx / safe;
    const uy = dy / safe;
    return {
      index,
      id: `${building.id}#w${index}`,
      buildingId: building.id,
      type: "wall",
      label: "Building wall",
      x1: num(a.x),
      y1: num(a.y),
      x2: num(b.x),
      y2: num(b.y),
      lengthIn: len,
      ux,
      uy,
      // outward normal (away from the interior)
      nx: sign > 0 ? uy : -uy,
      ny: sign > 0 ? -ux : ux,
      thickness,
    };
  });
}

/** Spanish compass label for a wall, honoring the drawing's north rotation. */
export function wallCompass(wall, northDeg = 0) {
  if (!wall) return "";
  const angle = (Math.atan2(wall.nx, -wall.ny) * 180) / Math.PI - num(northDeg); // 0 = up/north
  const norm = ((angle % 360) + 360) % 360;
  if (norm >= 315 || norm < 45) return "norte";
  if (norm < 135) return "este";
  if (norm < 225) return "sur";
  return "oeste";
}

/** Pick the wall that faces a side. Back yard = south (+y) like the patio engine; front = north. */
export function wallBySide(building, side = "back", northDeg = 0) {
  const walls = buildingWalls(building);
  if (!walls.length) return null;
  const want = {
    back: { x: 0, y: 1 },
    atras: { x: 0, y: 1 },
    south: { x: 0, y: 1 },
    sur: { x: 0, y: 1 },
    front: { x: 0, y: -1 },
    frente: { x: 0, y: -1 },
    north: { x: 0, y: -1 },
    norte: { x: 0, y: -1 },
    right: { x: 1, y: 0 },
    derecha: { x: 1, y: 0 },
    east: { x: 1, y: 0 },
    este: { x: 1, y: 0 },
    left: { x: -1, y: 0 },
    izquierda: { x: -1, y: 0 },
    west: { x: -1, y: 0 },
    oeste: { x: -1, y: 0 },
  }[String(side || "back").toLowerCase()] || { x: 0, y: 1 };
  void northDeg;
  let best = null;
  for (const wall of walls) {
    const score = (wall.nx * want.x + wall.ny * want.y) * (0.5 + Math.min(1, wall.lengthIn / 600));
    if (!best || score > best.score) best = { wall, score };
  }
  return best?.wall || null;
}

// ───────── openings ─────────

export function normalizeOpening(opening = {}, walls = []) {
  if (!opening || typeof opening !== "object") return null;
  const kind = OPENING_KINDS[opening.kind] ? opening.kind : "door";
  const look = normalizeOpeningLook(opening, kind);
  const styleSpec = OPENING_STYLES[opening.style]?.kind === kind ? OPENING_STYLES[opening.style] : null;
  const spec = styleSpec || OPENING_KINDS[kind];
  const wallIndex = Math.round(num(opening.wall, 0));
  const wall = walls[wallIndex];
  if (!wall) return null;
  const maxWidth = Math.max(12, wall.lengthIn - 12);
  const widthIn = clamp(num(opening.widthIn, spec.widthIn), 12, maxWidth);
  const half = widthIn / 2;
  const lo = half + 6;
  const hi = wall.lengthIn - half - 6;
  const offsetIn = hi >= lo ? clamp(num(opening.offsetIn, wall.lengthIn / 2), lo, hi) : wall.lengthIn / 2;
  return {
    id: String(opening.id || uid("op")),
    kind,
    wall: wallIndex,
    offsetIn,
    widthIn,
    sillIn: clamp(num(opening.sillIn, spec.sillIn), 0, 120),
    heightIn: clamp(num(opening.heightIn, spec.heightIn), 12, 120),
    swing: opening.swing === "out" ? "out" : "in",
    style: look.style,
    color: look.color,
    grid: look.grid,
    label: String(opening.label || spec.label).slice(0, 40),
  };
}

export function createOpening(building, { id, kind = "door", style, wall = 0, offsetIn, widthIn, sillIn, heightIn, swing, label, color, grid } = {}) {
  const walls = buildingWalls(building);
  const w = walls[wall];
  if (!w) return null;
  const styleSpec = OPENING_STYLES[style] || null;
  if (styleSpec) kind = styleSpec.kind;
  const spec = styleSpec || OPENING_KINDS[kind] || OPENING_KINDS.door;
  return normalizeOpening(
    {
      id: id || uid("op"),
      kind: OPENING_KINDS[kind] ? kind : "door",
      style: styleSpec ? style : coerceStyle(OPENING_KINDS[kind] ? kind : "door", undefined),
      color,
      grid,
      wall,
      offsetIn: offsetIn ?? w.lengthIn / 2,
      widthIn: widthIn ?? spec.widthIn,
      sillIn: sillIn ?? spec.sillIn,
      heightIn: heightIn ?? spec.heightIn,
      swing,
      label,
    },
    walls,
  );
}

export function addOpening(building, input = {}) {
  const opening = createOpening(building, input);
  if (!opening) return { building, opening: null };
  return { building: { ...building, openings: [...(building.openings || []), opening] }, opening };
}

export function updateOpening(building, openingId, patch = {}) {
  const walls = buildingWalls(building);
  return {
    ...building,
    openings: (building.openings || [])
      .map((opening) => (opening.id === openingId ? normalizeOpening({ ...opening, ...patch, id: opening.id }, walls) : opening))
      .filter(Boolean),
  };
}

export function removeOpening(building, openingId) {
  return { ...building, openings: (building.openings || []).filter((opening) => opening.id !== openingId) };
}

export function findOpening(building, openingId) {
  return (building?.openings || []).find((opening) => opening.id === openingId) || null;
}

/** World frame of an opening: ends along the exterior wall face, outward normal, center. */
export function openingFrame(building, opening, k = 1) {
  const wall = buildingWalls(building, k)[opening?.wall];
  if (!wall) return null;
  const half = num(opening.widthIn) / 2;
  const at = (t) => ({ x: wall.x1 + wall.ux * t, y: wall.y1 + wall.uy * t });
  const center = at(num(opening.offsetIn));
  return {
    wall,
    center,
    p1: at(num(opening.offsetIn) - half),
    p2: at(num(opening.offsetIn) + half),
    n: { x: wall.nx, y: wall.ny },
    u: { x: wall.ux, y: wall.uy },
    thickness: wall.thickness,
    widthIn: num(opening.widthIn),
  };
}

/**
 * Drawable parts for plan view/PDF/DXF. Points only; renderers build paths.
 * `leaf`/`swing` stay as the first leaf for back-compat; `leaves`/`swings` carry every leaf (double/french doors),
 * `bay` is a projecting polygon, `arcs` are solid arcs (arched window head).
 */
export function openingPlanParts(building, opening, k = 1) {
  const frame = openingFrame(building, opening, k);
  if (!frame) return null;
  const { p1, p2, n, u, thickness } = frame;
  const t = thickness;
  const inner = (p) => ({ x: p.x - n.x * t, y: p.y - n.y * t });
  const gap = [p1, p2, inner(p2), inner(p1)];
  const style = OPENING_STYLES[opening.style] || null;
  const parts = {
    kind: opening.kind,
    style: opening.style || "",
    gap,
    leaf: null,
    swing: null,
    leaves: [],
    swings: [],
    ticks: [],
    bay: null,
    arcs: [],
    center: frame.center,
  };
  const width = num(opening.widthIn);
  const at = (p, s) => ({ x: p.x + u.x * s, y: p.y + u.y * s });
  const lay = (p, f) => ({ x: p.x - n.x * t * f, y: p.y - n.y * t * f });
  if (opening.kind === "door") {
    const dirSign = opening.swing === "out" ? 1 : -1; // inward = -n
    const m = { x: n.x * dirSign, y: n.y * dirSign };
    const doubled = Number(style?.leaves) === 2;
    const leafW = doubled ? width / 2 : width;
    const hinges = doubled ? [{ p: p1, dir: 1 }, { p: p2, dir: -1 }] : [{ p: p1, dir: 1 }];
    for (const h of hinges) {
      const hinge = dirSign < 0 ? inner(h.p) : h.p;
      const closedPt = { x: hinge.x + u.x * leafW * h.dir, y: hinge.y + u.y * leafW * h.dir };
      const open = { x: hinge.x + m.x * leafW, y: hinge.y + m.y * leafW };
      const cross = (u.x * h.dir) * m.y - (u.y * h.dir) * m.x;
      parts.leaves.push([hinge, open]);
      parts.swings.push({ from: closedPt, to: open, radius: leafW, sweep: cross > 0 ? 1 : 0, hinge });
    }
    parts.leaf = parts.leaves[0];
    parts.swing = parts.swings[0];
    if (opening.style === "french") {
      parts.ticks.push([lay(p1, 0.5), lay(p2, 0.5)]);
    }
  } else if (opening.kind === "slider") {
    parts.ticks.push([lay(p1, 0.35), lay(at(p1, width * 0.55), 0.35)]);
    parts.ticks.push([lay(at(p2, -width * 0.55), 0.65), lay(p2, 0.65)]);
  } else if (opening.kind === "window") {
    const id = opening.style;
    if (id === "casement") {
      for (const f of [0.2, 0.8]) parts.ticks.push([lay(p1, f), lay(p2, f)]);
      const hinge = p1;
      const open = { x: hinge.x + n.x * width * 0.9, y: hinge.y + n.y * width * 0.9 };
      const closedPt = { x: hinge.x + u.x * width, y: hinge.y + u.y * width };
      const cross = u.x * n.y - u.y * n.x;
      parts.leaves.push([hinge, open]);
      parts.swings.push({ from: closedPt, to: open, radius: width, sweep: cross > 0 ? 1 : 0, hinge });
    } else if (id === "window-slider") {
      parts.ticks.push([lay(p1, 0.3), lay(at(p1, width * 0.55), 0.3)]);
      parts.ticks.push([lay(at(p2, -width * 0.55), 0.7), lay(p2, 0.7)]);
      parts.ticks.push([lay(p1, 0.5), lay(p2, 0.5)]);
    } else if (id === "picture") {
      for (const f of [0.35, 0.65]) parts.ticks.push([lay(p1, f), lay(p2, f)]);
    } else if (id === "bay") {
      const proj = num(style?.projectionIn, 16) * k;
      const shoulder = Math.min(width * 0.22, proj * 1.2);
      const out = (p, s) => ({ x: p.x + n.x * s, y: p.y + n.y * s });
      parts.bay = [p1, out(at(p1, shoulder), proj), out(at(p2, -shoulder), proj), p2];
      for (const f of [0.35, 0.65]) parts.ticks.push([lay(p1, f), lay(p2, f)]);
    } else {
      for (const f of [0.2, 0.5, 0.8]) parts.ticks.push([lay(p1, f), lay(p2, f)]);
      if (id === "arched") {
        parts.arcs.push({ from: p1, to: p2, radius: width / 2, sweep: n.x * u.y - n.y * u.x > 0 ? 0 : 1 });
      }
    }
  } else if (opening.kind === "garage") {
    parts.ticks.push([lay(p1, 0.5), lay(p2, 0.5)]);
    if (opening.style === "garage-double" || opening.style === "garage-16x7") {
      const mid = at(p1, width / 2);
      parts.ticks.push([lay(mid, 0.1), lay(mid, 0.9)]);
    }
  }
  return parts;
}
/** Nearest wall + offset to a plan point (for the Puerta/Ventana tools). */
export function nearestWallPoint(building, point, k = 1) {
  let best = null;
  for (const wall of buildingWalls(building, k)) {
    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    const len2 = dx * dx + dy * dy || 1;
    const t = clamp(((num(point.x) - wall.x1) * dx + (num(point.y) - wall.y1) * dy) / len2, 0, 1);
    const x = wall.x1 + t * dx;
    const y = wall.y1 + t * dy;
    const dist = Math.hypot(num(point.x) - x, num(point.y) - y);
    if (!best || dist < best.dist) best = { wall: wall.index, offsetIn: t * wall.lengthIn, dist, point: { x, y } };
  }
  return best;
}

export function nearestBuildingWall(geometry, point, k = 1) {
  let best = null;
  for (const building of listBuildings(geometry)) {
    const hit = nearestWallPoint(building, point, k);
    if (hit && (!best || hit.dist < best.dist)) best = { ...hit, building };
  }
  return best;
}

export function findOpeningNear(building, point, slop = 24, k = 1) {
  let best = null;
  for (const opening of building?.openings || []) {
    const frame = openingFrame(building, opening, k);
    if (!frame) continue;
    const dist = Math.hypot(num(point.x) - frame.center.x, num(point.y) - frame.center.y);
    if (dist <= Math.max(slop, num(opening.widthIn) / 2 + 6) && (!best || dist < best.dist)) best = { opening, dist };
  }
  return best?.opening || null;
}

// ───────── editing ─────────

/** Replace footprint points, keeping every opening at the same relative spot on its wall. */
export function withBuildingPoints(building, nextPoints) {
  const before = buildingWalls(building);
  const pts = nextPoints.map((p) => ({ x: num(p.x), y: num(p.y) }));
  const draft = { ...building, points: pts };
  const after = buildingWalls(draft);
  const openings = (building.openings || [])
    .map((opening) => {
      const old = before[opening.wall];
      const now = after[opening.wall];
      if (!old || !now) return null;
      const ratio = old.lengthIn > 0 ? now.lengthIn / old.lengthIn : 1;
      return normalizeOpening({ ...opening, offsetIn: num(opening.offsetIn) * ratio }, after);
    })
    .filter(Boolean);
  return normalizeBuilding({ ...draft, openings });
}

/** Exact width/height of the footprint bounding box (rectangles resize exactly). */
export function resizeBuildingBox(building, widthIn, heightIn) {
  const box = pointsBox(building.points);
  const width = Math.max(24, num(widthIn));
  const height = Math.max(24, num(heightIn));
  const sx = box.width > 0 ? width / box.width : 1;
  const sy = box.height > 0 ? height / box.height : 1;
  return withBuildingPoints(
    building,
    building.points.map((p) => ({ x: box.x + (num(p.x) - box.x) * sx, y: box.y + (num(p.y) - box.y) * sy })),
  );
}

export function buildingStats(building, k = 1) {
  const area = pointsArea(building.points) / (k * k);
  const perimeter = pointsPerimeter(building.points) / k;
  const stories = clamp(Math.round(num(building.stories, 1)), 1, 3);
  const box = pointsBox(building.points);
  return {
    areaSqFt: area / 144,
    perimeterLf: perimeter / 12,
    stories,
    builtAreaSqFt: (area / 144) * stories,
    heightIn: num(building.wallHeightIn, DEFAULT_WALL_HEIGHT_IN) * stories,
    widthIn: box.width / k,
    depthIn: box.height / k,
  };
}

/** Footprint + perimeter + door/window counts. Informational (never estimate geometry). */
export function buildingTakeoffLines(building, k = 1) {
  const stats = buildingStats(building, k);
  const name = building.label || defaultBuildingName(building.buildingType);
  const base = { info: true, layer: "building", sourceShapeIds: [building.id] };
  const lines = [
    { ...base, label: `${name} · huella`, qty: stats.areaSqFt, unit: "sq_ft" },
    { ...base, label: `${name} · perímetro`, qty: stats.perimeterLf, unit: "lf" },
  ];
  if (stats.stories > 1) {
    lines.push({ ...base, label: `${name} · área construida (${stats.stories} pisos)`, qty: stats.builtAreaSqFt, unit: "sq_ft" });
  }
  const doors = (building.openings || []).filter((o) => o.kind === "door" || o.kind === "slider" || o.kind === "garage").length;
  const windows = (building.openings || []).filter((o) => o.kind === "window").length;
  if (doors) lines.push({ ...base, label: `${name} · puertas`, qty: doors, unit: "ea" });
  if (windows) lines.push({ ...base, label: `${name} · ventanas`, qty: windows, unit: "ea" });
  return lines;
}

// ───────── massing for 3D ─────────

/**
 * Wall pieces (full height, below sill, above head) as quads so doors/windows are cut out.
 * Each piece: { points: [4 pts], baseIn, heightIn }.
 */
export function buildingWallPieces(building, k = 1) {
  const walls = buildingWalls(building, k);
  const pieces = [];
  for (const wall of walls) {
    const total = wallHeightTotal(building, wall.index);
    const t = wall.thickness;
    const quad = (s0, s1) => {
      const a = { x: wall.x1 + wall.ux * s0, y: wall.y1 + wall.uy * s0 };
      const b = { x: wall.x1 + wall.ux * s1, y: wall.y1 + wall.uy * s1 };
      return [a, b, { x: b.x - wall.nx * t, y: b.y - wall.ny * t }, { x: a.x - wall.nx * t, y: a.y - wall.ny * t }];
    };
    const cuts = (building.openings || [])
      .filter((o) => o.wall === wall.index)
      .map((o) => ({ s0: num(o.offsetIn) - num(o.widthIn) / 2, s1: num(o.offsetIn) + num(o.widthIn) / 2, o }))
      .sort((a, b) => a.s0 - b.s0);
    let cursor = 0;
    for (const cut of cuts) {
      if (cut.s0 > cursor + 0.5) pieces.push({ wall: wall.index, points: quad(cursor, cut.s0), baseIn: 0, heightIn: total });
      const sill = num(cut.o.sillIn);
      const head = Math.min(total, sill + num(cut.o.heightIn));
      if (sill > 0.5) pieces.push({ wall: wall.index, points: quad(cut.s0, cut.s1), baseIn: 0, heightIn: sill });
      if (total - head > 0.5) pieces.push({ wall: wall.index, points: quad(cut.s0, cut.s1), baseIn: head, heightIn: total - head });
      cursor = Math.max(cursor, cut.s1);
    }
    if (wall.lengthIn - cursor > 0.5) pieces.push({ wall: wall.index, points: quad(cursor, wall.lengthIn), baseIn: 0, heightIn: total });
  }
  return pieces;
}

/**
 * Roof massing. Returns { triangles, rise, eaveY, topY, baseY, rectangular, box, ridgeAlongX, shape, pitch, overhang }.
 * Triangles are world coords { x, y(up, inches), z(plan y) }.
 * Gable/hip: ridge over the longer side of the bounding box. Shed: high side at the top of the plan (min y).
 * Non-rectangular footprints fall back to a hip-style fan toward the centroid — massing only, not a framing model.
 * Pitch is rise per 12 (building.roofPitch); eaves hang `roofOverhangIn` past the walls.
 */
export function buildingRoofModel(building, k = 1) {
  const type = ROOF_SHAPES.some((item) => item.id === building.roofType) ? building.roofType : "gable";
  const pts = building.points || [];
  const model = { triangles: [], rise: 0, eaveY: 0, topY: 0, baseY: 0, rectangular: false, box: pointsBox(pts), ridgeAlongX: true, shape: type, pitch: 0, overhang: 0 };
  if (pts.length < 3) return model;
  const storyH = num(building.wallHeightIn, DEFAULT_WALL_HEIGHT_IN);
  const base = storyH * clamp(Math.round(num(building.stories, 1)), 1, 3);
  const box = model.box;
  const pitch = type === "flat" ? 0 : clamp(num(building.roofPitch, ROOF_SHAPES.find((item) => item.id === type)?.defaultPitch ?? 6), 1, 18);
  const oh = clamp(num(building.roofOverhangIn, 12), 0, 48) * k;
  const run = Math.min(box.width, box.height) / 2;
  const rise = type === "flat" ? 0 : Math.min(240, (type === "shed" ? box.height : run) * (pitch / 12));
  const eave = base - (oh / k) * (pitch / 12);
  Object.assign(model, { rise, eaveY: eave, topY: base + rise, baseY: base, pitch, overhang: oh });
  const tri = model.triangles;
  const P = (x, z, y = base) => ({ x, y, z });
  const push = (a, b, c) => tri.push(a, b, c);
  const rectangular =
    pts.length === 4 &&
    Math.abs(pointsArea(pts) - box.width * box.height) < Math.max(1, box.width * box.height * 0.01);
  model.rectangular = rectangular;
  const x0 = box.x - oh;
  const x1 = box.x + box.width + oh;
  const z0 = box.y - oh;
  const z1 = box.y + box.height + oh;
  const top = base + rise;
  const E = (x, z) => P(x, z, eave);
  if (type === "flat") {
    const cx = pts.reduce((s, p) => s + num(p.x), 0) / pts.length;
    const cy = pts.reduce((s, p) => s + num(p.y), 0) / pts.length;
    const grow = rectangular ? 0 : 1 + (oh * 2) / Math.max(1, Math.max(box.width, box.height));
    const q = (p) => (rectangular ? p : { x: cx + (num(p.x) - cx) * grow, y: cy + (num(p.y) - cy) * grow });
    const source = rectangular ? [{ x: x0, y: z0 }, { x: x1, y: z0 }, { x: x1, y: z1 }, { x: x0, y: z1 }] : pts.map(q);
    const ccx = source.reduce((s, p) => s + p.x, 0) / source.length;
    const ccy = source.reduce((s, p) => s + p.y, 0) / source.length;
    for (let i = 0; i < source.length; i += 1) {
      const a = source[i];
      const b = source[(i + 1) % source.length];
      push(P(a.x, a.y, base + 6), P(b.x, b.y, base + 6), P(ccx, ccy, base + 6));
    }
    model.topY = base + 6;
    return model;
  }
  if (rectangular) {
    const ridgeAlongX = box.width >= box.height;
    model.ridgeAlongX = ridgeAlongX;
    if (type === "shed") {
      // high edge at z0 (top of plan), low edge at z1
      push(P(x0, z0, top), P(x1, z0, top), E(x1, z1));
      push(P(x0, z0, top), E(x1, z1), E(x0, z1));
      push(E(x0, z0), P(x0, z0, top), E(x0, z1));
      push(E(x1, z0), E(x1, z1), P(x1, z0, top));
      push(E(x0, z0), E(x1, z0), P(x1, z0, top));
      push(E(x0, z0), P(x1, z0, top), P(x0, z0, top));
      model.ridgeAlongX = true;
      return model;
    }
    if (type === "gable") {
      if (ridgeAlongX) {
        const zm = (z0 + z1) / 2;
        push(E(x0, z0), E(x1, z0), P(x1, zm, top));
        push(E(x0, z0), P(x1, zm, top), P(x0, zm, top));
        push(E(x0, z1), P(x1, zm, top), E(x1, z1));
        push(E(x0, z1), P(x0, zm, top), P(x1, zm, top));
        push(E(x0, z0), P(x0, zm, top), E(x0, z1));
        push(E(x1, z0), E(x1, z1), P(x1, zm, top));
      } else {
        const xm = (x0 + x1) / 2;
        push(E(x0, z0), P(xm, z0, top), P(xm, z1, top));
        push(E(x0, z0), P(xm, z1, top), E(x0, z1));
        push(E(x1, z0), E(x1, z1), P(xm, z1, top));
        push(E(x1, z0), P(xm, z1, top), P(xm, z0, top));
        push(E(x0, z0), E(x1, z0), P(xm, z0, top));
        push(E(x0, z1), P(xm, z1, top), E(x1, z1));
      }
      return model;
    }
    // hip
    if (ridgeAlongX) {
      const zm = (z0 + z1) / 2;
      const r0 = P(box.x + run, zm, top);
      const r1 = P(box.x + box.width - run, zm, top);
      push(E(x0, z0), E(x1, z0), r1);
      push(E(x0, z0), r1, r0);
      push(E(x1, z1), E(x0, z1), r0);
      push(E(x1, z1), r0, r1);
      push(E(x0, z0), r0, E(x0, z1));
      push(E(x1, z0), E(x1, z1), r1);
    } else {
      const xm = (x0 + x1) / 2;
      const r0 = P(xm, box.y + run, top);
      const r1 = P(xm, box.y + box.height - run, top);
      push(E(x0, z0), r0, r1);
      push(E(x0, z0), r1, E(x0, z1));
      push(E(x1, z0), E(x1, z1), r1);
      push(E(x1, z0), r1, r0);
      push(E(x0, z0), E(x1, z0), r0);
      push(E(x0, z1), r1, E(x1, z1));
    }
    return model;
  }
  const cx = pts.reduce((s, p) => s + num(p.x), 0) / pts.length;
  const cy = pts.reduce((s, p) => s + num(p.y), 0) / pts.length;
  const grow = 1 + (oh * 2) / Math.max(1, Math.max(box.width, box.height));
  const peak = P(cx, cy, top);
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    push(E(cx + (num(a.x) - cx) * grow, cy + (num(a.y) - cy) * grow), E(cx + (num(b.x) - cx) * grow, cy + (num(b.y) - cy) * grow), peak);
  }
  return model;
}

export function buildingRoofTriangles(building, k = 1) {
  return buildingRoofModel(building, k).triangles;
}

/** Height of the roof edge at a plan point. Hip and irregular eaves stay level. Gable ends rise to the ridge. */
export function roofPerimeterHeight(building, x, planY) {
  const model = buildingRoofModel(building);
  if (model.shape === "flat") return model.baseY + 6;
  if (model.shape === "hip" || !model.rectangular) return model.eaveY;
  const box = model.box;
  const oh = model.overhang;
  const x0 = box.x - oh;
  const x1 = box.x + box.width + oh;
  const z0 = box.y - oh;
  const z1 = box.y + box.height + oh;
  const eave = model.eaveY;
  const top = model.topY;
  if (model.shape === "shed") {
    const span = Math.max(1, z1 - z0);
    const t = clamp((num(planY) - z0) / span, 0, 1);
    return eave + (top - eave) * (1 - t);
  }
  if (model.ridgeAlongX) {
    const zm = (z0 + z1) / 2;
    const run = Math.max(1, (z1 - z0) / 2);
    const dist = Math.min(run, Math.abs(num(planY) - zm));
    return top - (top - eave) * (dist / run);
  }
  const xm = (x0 + x1) / 2;
  const run = Math.max(1, (x1 - x0) / 2);
  const dist = Math.min(run, Math.abs(num(x) - xm));
  return top - (top - eave) * (dist / run);
}

/** Ridge segment for a rectangular gable or hip. Shed, flat, and irregular roofs have no straight ridge. */
export function buildingRidgeSegment(building) {
  const model = buildingRoofModel(building);
  if (!model.rectangular || (model.shape !== "gable" && model.shape !== "hip")) return null;
  const box = model.box;
  const oh = model.overhang;
  const x0 = box.x - oh;
  const x1 = box.x + box.width + oh;
  const z0 = box.y - oh;
  const z1 = box.y + box.height + oh;
  const top = model.topY;
  const run = Math.min(box.width, box.height) / 2;
  if (model.shape === "gable") {
    if (model.ridgeAlongX) {
      const zm = (z0 + z1) / 2;
      return [{ x: x0, y: top, z: zm }, { x: x1, y: top, z: zm }];
    }
    const xm = (x0 + x1) / 2;
    return [{ x: xm, y: top, z: z0 }, { x: xm, y: top, z: z1 }];
  }
  if (model.ridgeAlongX) {
    const zm = (z0 + z1) / 2;
    const span = box.width - run * 2;
    if (span < 6) return [{ x: (x0 + x1) / 2, y: top, z: zm }, { x: (x0 + x1) / 2 + 6, y: top, z: zm }];
    return [
      { x: box.x + run, y: top, z: zm },
      { x: box.x + box.width - run, y: top, z: zm },
    ];
  }
  const xm = (x0 + x1) / 2;
  const span = box.height - run * 2;
  if (span < 6) return [{ x: xm, y: top, z: (z0 + z1) / 2 }, { x: xm, y: top, z: (z0 + z1) / 2 + 6 }];
  return [
    { x: xm, y: top, z: box.y + run },
    { x: xm, y: top, z: box.y + box.height - run },
  ];
}

/** Separate roof slopes. Each section keeps its own id and triangle list. */
export function buildingRoofSections(building, k = 1) {
  const model = buildingRoofModel(building, k);
  const tris = model.triangles || [];
  const id = building?.id || "building";
  const pack = (section, start, count) => {
    const triangles = tris.slice(start * 3, (start + count) * 3);
    const ys = triangles.map((vertex) => vertex.y);
    return {
      id: `${id}:roof:${section}`,
      section,
      triangles,
      riseIn: ys.length ? Math.max(...ys) - Math.min(...ys) : 0,
    };
  };
  if (!tris.length) return [];
  const triCount = Math.floor(tris.length / 3);
  if (model.rectangular && (model.shape === "gable" || model.shape === "hip" || model.shape === "shed") && triCount >= 6) {
    return [pack("slope-a", 0, 2), pack("slope-b", 2, 2), pack("end-a", 4, 1), pack("end-b", 5, 1)];
  }
  if (model.shape === "flat") return [pack("deck", 0, triCount)];
  return Array.from({ length: triCount }, (_, index) => pack(`face-${index}`, index, 1));
}

/**
 * Editable parts of one building. Ids stay stable for the same footprint, wall index, and opening id.
 * A part is estimated unless that dimension came from an explicit customer measurement.
 */
export function houseParts(building) {
  if (!building?.id || (building.points || []).length < 3) return [];
  const source = building.geometrySource || "unspecified";
  const footprintEstimated = building.estimated !== false;
  const walls = buildingWalls(building);
  const parts = walls.map((wall) => {
    const heightMeasured = building.heightVerified === true || building.heightVerifiedWalls?.[wall.index] === true;
    return {
      id: `${building.id}:wall:${wall.index}`,
      part: "wall",
      buildingId: building.id,
      wallIndex: wall.index,
      lengthIn: Math.round(wall.lengthIn * 10) / 10,
      heightIn: Math.round(wallHeightTotal(building, wall.index) * 10) / 10,
      thicknessIn: num(building.wallIn, DEFAULT_WALL_IN),
      estimated: footprintEstimated,
      heightEstimated: !heightMeasured,
      geometrySource: source,
    };
  });
  for (const section of buildingRoofSections(building)) {
    parts.push({
      id: section.id,
      part: "roof",
      buildingId: building.id,
      section: section.section,
      pitch: num(building.roofPitch, 0),
      riseIn: Math.round(section.riseIn * 10) / 10,
      estimated: building.roofVerified === true ? false : true,
      geometrySource: source,
    });
  }
  const roofShape = building.roofType || "gable";
  const roofEstimated = building.roofVerified === true ? false : true;
  if (buildingRidgeSegment(building)) {
    parts.push({
      id: `${building.id}:roof:ridge`,
      part: "ridge",
      buildingId: building.id,
      section: "ridge",
      pitch: num(building.roofPitch, 0),
      estimated: roofEstimated,
      geometrySource: source,
    });
  }
  if (roofShape !== "flat") {
    const overhangIn = num(building.roofOverhangIn, 12);
    for (const wall of walls) {
      const common = {
        buildingId: building.id,
        wallIndex: wall.index,
        overhangIn,
        estimated: roofEstimated,
        geometrySource: source,
      };
      parts.push({ id: `${building.id}:roof:eave:${wall.index}`, part: "eave", ...common });
      parts.push({ id: `${building.id}:roof:fascia:${wall.index}`, part: "fascia", ...common });
      parts.push({ id: `${building.id}:roof:soffit:${wall.index}`, part: "soffit", ...common });
    }
  }
  const trim = normalizeTrim(building.trim);
  for (const wall of walls) {
    parts.push({
      id: `${building.id}:trim:corner:${wall.index}`,
      part: "trim",
      member: "corner",
      buildingId: building.id,
      wallIndex: wall.index,
      widthIn: trim.widthIn,
      color: trim.color,
      estimated: footprintEstimated,
      geometrySource: source,
    });
  }
  for (const opening of building.openings || []) {
    const part = opening.kind === "garage" ? "garage" : opening.kind === "window" ? "window" : "door";
    parts.push({
      id: `${building.id}:opening:${opening.id}`,
      part,
      buildingId: building.id,
      openingId: opening.id,
      wallIndex: opening.wall,
      widthIn: opening.widthIn,
      heightIn: opening.heightIn,
      estimated: opening.verified === true ? false : true,
      geometrySource: source,
    });
    parts.push({
      id: `${building.id}:trim:casing:${opening.id}`,
      part: "trim",
      member: "casing",
      buildingId: building.id,
      openingId: opening.id,
      wallIndex: opening.wall,
      widthIn: trim.widthIn,
      color: trim.color,
      estimated: opening.verified === true ? false : true,
      geometrySource: source,
    });
  }
  parts.push({
    id: `${building.id}:section:body`,
    part: "section",
    buildingId: building.id,
    section: building.buildingType || "house",
    estimated: footprintEstimated,
    geometrySource: source,
  });
  if (building.buildingType === "garage" || (building.openings || []).some((opening) => opening.kind === "garage")) {
    parts.push({
      id: `${building.id}:section:garage`,
      part: "garage",
      buildingId: building.id,
      section: "garage",
      estimated: footprintEstimated,
      geometrySource: source,
    });
  }
  return parts;
}