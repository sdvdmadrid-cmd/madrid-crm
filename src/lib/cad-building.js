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
 * Leaf module: no imports so cad-geometry / cad-hardscape-design can depend on it without cycles.
 */

export const BUILDING_KIND = "building";
export const DEFAULT_WALL_IN = 6;
export const DEFAULT_WALL_HEIGHT_IN = 108;

export const ROOF_TYPES = [
  { id: "gable", label: "A dos aguas" },
  { id: "hip", label: "A cuatro aguas" },
  { id: "flat", label: "Plano" },
];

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
    roofType: ROOF_TYPES.some((item) => item.id === shape.roofType) ? shape.roofType : "gable",
    label: String(shape.label || defaultBuildingName(shape.buildingType)).slice(0, 80),
  };
  if (points.length < 3) return { ...base, openings: [] };
  const walls = buildingWalls(base);
  const openings = (Array.isArray(shape.openings) ? shape.openings : [])
    .slice(0, 64)
    .map((opening) => normalizeOpening(opening, walls))
    .filter(Boolean);
  return { ...base, openings };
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
  const spec = OPENING_KINDS[kind];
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
    label: String(opening.label || spec.label).slice(0, 40),
  };
}

export function createOpening(building, { kind = "door", wall = 0, offsetIn, widthIn, sillIn, heightIn, swing, label } = {}) {
  const walls = buildingWalls(building);
  const w = walls[wall];
  if (!w) return null;
  const spec = OPENING_KINDS[kind] || OPENING_KINDS.door;
  return normalizeOpening(
    {
      id: uid("op"),
      kind: OPENING_KINDS[kind] ? kind : "door",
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

/** Drawable parts for plan view/PDF/DXF. Points only; renderers build paths. */
export function openingPlanParts(building, opening, k = 1) {
  const frame = openingFrame(building, opening, k);
  if (!frame) return null;
  const { p1, p2, n, u, thickness } = frame;
  const t = thickness;
  const inner = (p) => ({ x: p.x - n.x * t, y: p.y - n.y * t });
  const gap = [p1, p2, inner(p2), inner(p1)];
  const parts = { kind: opening.kind, gap, leaf: null, swing: null, ticks: [], center: frame.center };
  const width = num(opening.widthIn);
  if (opening.kind === "door") {
    const dirSign = opening.swing === "out" ? 1 : -1; // inward = -n
    const m = { x: n.x * dirSign, y: n.y * dirSign };
    const hinge = dirSign < 0 ? inner(p1) : p1;
    const closed = { x: hinge.x + u.x * width, y: hinge.y + u.y * width };
    const open = { x: hinge.x + m.x * width, y: hinge.y + m.y * width };
    parts.leaf = [hinge, open];
    const cross = u.x * m.y - u.y * m.x;
    parts.swing = { from: closed, to: open, radius: width, sweep: cross > 0 ? 1 : 0, hinge };
  } else if (opening.kind === "slider") {
    const mid = (p) => ({ x: p.x - n.x * t * 0.35, y: p.y - n.y * t * 0.35 });
    const mid2 = (p) => ({ x: p.x - n.x * t * 0.65, y: p.y - n.y * t * 0.65 });
    parts.ticks.push([mid(p1), mid({ x: p1.x + u.x * width * 0.55, y: p1.y + u.y * width * 0.55 })]);
    parts.ticks.push([mid2({ x: p2.x - u.x * width * 0.55, y: p2.y - u.y * width * 0.55 }), mid2(p2)]);
  } else if (opening.kind === "window") {
    for (const f of [0.2, 0.5, 0.8]) {
      const a = { x: p1.x - n.x * t * f, y: p1.y - n.y * t * f };
      const b = { x: p2.x - n.x * t * f, y: p2.y - n.y * t * f };
      parts.ticks.push([a, b]);
    }
  } else if (opening.kind === "garage") {
    parts.ticks.push([
      { x: p1.x - n.x * t * 0.5, y: p1.y - n.y * t * 0.5 },
      { x: p2.x - n.x * t * 0.5, y: p2.y - n.y * t * 0.5 },
    ]);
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
  const storyH = num(building.wallHeightIn, DEFAULT_WALL_HEIGHT_IN);
  const total = storyH * clamp(Math.round(num(building.stories, 1)), 1, 3);
  const pieces = [];
  for (const wall of walls) {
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
      if (cut.s0 > cursor + 0.5) pieces.push({ points: quad(cursor, cut.s0), baseIn: 0, heightIn: total });
      const sill = num(cut.o.sillIn);
      const head = Math.min(total, sill + num(cut.o.heightIn));
      if (sill > 0.5) pieces.push({ points: quad(cut.s0, cut.s1), baseIn: 0, heightIn: sill });
      if (total - head > 0.5) pieces.push({ points: quad(cut.s0, cut.s1), baseIn: head, heightIn: total - head });
      cursor = Math.max(cursor, cut.s1);
    }
    if (wall.lengthIn - cursor > 0.5) pieces.push({ points: quad(cursor, wall.lengthIn), baseIn: 0, heightIn: total });
  }
  return pieces;
}

/**
 * Simple roof massing as triangles in world coords { x, y(up, inches), z(plan y) }.
 * Gable/hip: ridge over the longer side of the bounding box. Non-rectangular footprints fall back to a
 * hip-style fan toward the centroid — massing only, not a framing model.
 */
export function buildingRoofTriangles(building) {
  const type = building.roofType || "gable";
  const pts = building.points || [];
  if (pts.length < 3) return [];
  const storyH = num(building.wallHeightIn, DEFAULT_WALL_HEIGHT_IN);
  const base = storyH * clamp(Math.round(num(building.stories, 1)), 1, 3);
  const box = pointsBox(pts);
  const run = Math.min(box.width, box.height) / 2;
  const rise = type === "flat" ? 0 : Math.min(96, run * 0.45);
  const tri = [];
  const P = (x, z, y = base) => ({ x, y, z });
  const push = (a, b, c) => tri.push(a, b, c);
  const rectangular =
    pts.length === 4 &&
    Math.abs(pointsArea(pts) - box.width * box.height) < Math.max(1, box.width * box.height * 0.01);
  if (type === "flat") {
    // flat slab cap: fan from centroid
    const cx = pts.reduce((s, p) => s + num(p.x), 0) / pts.length;
    const cy = pts.reduce((s, p) => s + num(p.y), 0) / pts.length;
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      push(P(num(a.x), num(a.y), base + 6), P(num(b.x), num(b.y), base + 6), P(cx, cy, base + 6));
    }
    return tri;
  }
  if (rectangular) {
    const x0 = box.x;
    const x1 = box.x + box.width;
    const z0 = box.y;
    const z1 = box.y + box.height;
    const top = base + rise;
    const ridgeAlongX = box.width >= box.height;
    if (type === "gable") {
      if (ridgeAlongX) {
        const zm = (z0 + z1) / 2;
        push(P(x0, z0), P(x1, z0), P(x1, zm, top));
        push(P(x0, z0), P(x1, zm, top), P(x0, zm, top));
        push(P(x0, z1), P(x1, zm, top), P(x1, z1));
        push(P(x0, z1), P(x0, zm, top), P(x1, zm, top));
        push(P(x0, z0), P(x0, zm, top), P(x0, z1));
        push(P(x1, z0), P(x1, z1), P(x1, zm, top));
      } else {
        const xm = (x0 + x1) / 2;
        push(P(x0, z0), P(xm, z0, top), P(xm, z1, top));
        push(P(x0, z0), P(xm, z1, top), P(x0, z1));
        push(P(x1, z0), P(x1, z1), P(xm, z1, top));
        push(P(x1, z0), P(xm, z1, top), P(xm, z0, top));
        push(P(x0, z0), P(x1, z0), P(xm, z0, top));
        push(P(x0, z1), P(xm, z1, top), P(x1, z1));
      }
      return tri;
    }
    // hip
    const inset = run;
    if (ridgeAlongX) {
      const zm = (z0 + z1) / 2;
      const r0 = P(x0 + inset, zm, top);
      const r1 = P(x1 - inset, zm, top);
      push(P(x0, z0), P(x1, z0), r1);
      push(P(x0, z0), r1, r0);
      push(P(x1, z1), P(x0, z1), r0);
      push(P(x1, z1), r0, r1);
      push(P(x0, z0), r0, P(x0, z1));
      push(P(x1, z0), P(x1, z1), r1);
    } else {
      const xm = (x0 + x1) / 2;
      const r0 = P(xm, z0 + inset, top);
      const r1 = P(xm, z1 - inset, top);
      push(P(x0, z0), r0, r1);
      push(P(x0, z0), r1, P(x0, z1));
      push(P(x1, z0), P(x1, z1), r1);
      push(P(x1, z0), r1, r0);
      push(P(x0, z0), P(x1, z0), r0);
      push(P(x0, z1), r1, P(x1, z1));
    }
    return tri;
  }
  const cx = pts.reduce((s, p) => s + num(p.x), 0) / pts.length;
  const cy = pts.reduce((s, p) => s + num(p.y), 0) / pts.length;
  const peak = P(cx, cy, base + rise);
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    push(P(num(a.x), num(a.y)), P(num(b.x), num(b.y)), peak);
  }
  return tri;
}
