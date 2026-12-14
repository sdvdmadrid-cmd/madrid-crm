/**
 * Outdoor design anchored to buildings: decks, garden beds, attached patios and walkways.
 *
 * Attachment model (documented rule): an outdoor element (deck, bed, bordered patio/walk group) carries
 * `attach = { buildingId, wall, openingId?, offset, span, depth }` (plan units).
 *   - wall    : index of the building wall (edge i -> i+1 of the footprint)
 *   - openingId: when set, the element is centered on that door/opening and follows it
 *   - offset  : center position along the wall (used when no opening)
 *   - span    : size along the wall, depth: size outward from the wall
 * `resyncBuildingAttachments` rebuilds geometry from the CURRENT building, so moving, resizing or
 * reshaping the house never leaves a gap or overlap. Moving the house translates attached elements;
 * dragging an attached element slides it along its wall; hand-editing vertices detaches it.
 */

import { houseMaterialTakeoffLines } from "./cad-house-takeoff.js";
import { polygonArea, shapePoints } from "./cad-geometry.js";
import {
  applyBorderedLayout,
  createBorderedPatio,
  createWalkway,
  hardscapeGroupIdOf,
  hardscapeMembers,
  hardscapeOuterRect,
  listAllShapes,
  ownedOuterDimensions,
  reattachWalkwaysToGroup,
} from "./cad-hardscape-design.js";
import {
  buildingStats,
  buildingTakeoffLines,
  buildingWalls,
  createBuilding,
  findOpening,
  isBuildingShape,
  listBuildings,
  normalizeBuilding,
  pointsBox,
  rectPoints,
} from "./cad-building.js";
import { cubicYardsFromArea, getCadProduct, productSnapshot } from "./cad-product-library.js";

export const DECK_RISER_IN = 7.5;
export const DECK_TREAD_IN = 11;
export const DECK_POST_SPACING_FT = 8;
export const DECK_JOIST_WASTE = 1.05;
export const DEFAULT_DECK_PRODUCT = "cad-deck-composite";
export const DEFAULT_MULCH_PRODUCT = "cad-mulch-hardwood-3";
export const DEFAULT_SOIL_PRODUCT = "cad-topsoil";
export const DEFAULT_PLANT_PRODUCT = "cad-shrub-boxwood";
export const DEFAULT_EDGING_PRODUCT = "cad-edging-steel";

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const nid = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
const unitK = (geometry) => (geometry?.unitSystem === "metric" ? 25.4 : 1);

export const isDeckShape = (shape) => Boolean(shape && shape.kind === "deck" && Array.isArray(shape.points));
export const isBedShape = (shape) => Boolean(shape && shape.kind === "bed" && Array.isArray(shape.points));
export const isOutdoorShape = (shape) => isDeckShape(shape) || isBedShape(shape) || isBuildingShape(shape);

export function mapShapes(geometry, fn) {
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).map((shape) => fn(shape) || shape),
    })),
  };
}

export function findShape(geometry, shapeId) {
  return listAllShapes(geometry).find((shape) => shape.id === shapeId) || null;
}

/** Append a design pack (hardscape/dims/features/walls/plants) to the right layers. */
export function mergePackInto(geometry, pack = {}) {
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => {
      if (layer.id === "layer-hardscape") return { ...layer, shapes: [...layer.shapes, ...(pack.hardscape || [])] };
      if (layer.id === "layer-dims") return { ...layer, shapes: [...layer.shapes, ...(pack.dimensions || [])] };
      if (layer.id === "layer-site") {
        return { ...layer, shapes: [...layer.shapes, ...(pack.features || []), ...(pack.siteShapes || [])] };
      }
      if (layer.id === "layer-walls") return { ...layer, shapes: [...layer.shapes, ...(pack.walls || [])] };
      if (layer.id === "layer-plants") return { ...layer, shapes: [...layer.shapes, ...(pack.plants || [])] };
      return layer;
    }),
  };
}

// ───────── normalization (save/reopen) ─────────

export function normalizeAttach(input) {
  if (!input || typeof input !== "object" || !input.buildingId) return undefined;
  const out = {
    buildingId: String(input.buildingId),
    wall: Math.max(0, Math.round(num(input.wall, 0))),
    offset: num(input.offset, 0),
    span: Math.max(12, num(input.span, 144)),
    depth: Math.max(12, num(input.depth, 144)),
  };
  if (input.openingId) out.openingId = String(input.openingId);
  return out;
}

export function normalizeOutdoorShape(shape = {}) {
  if (!shape || typeof shape !== "object") return shape;
  let next = shape;
  if (shape.attach !== undefined) {
    const attach = normalizeAttach(shape.attach);
    next = { ...next };
    if (attach) next.attach = attach;
    else delete next.attach;
  }
  if (next.kind === "building") return normalizeBuilding(next);
  if (next.kind === "deck" && Array.isArray(next.points)) {
    return {
      ...next,
      type: "poly",
      closed: true,
      points: next.points.slice(0, 64).map((p) => ({ x: num(p?.x), y: num(p?.y) })),
      deckHeightIn: clamp(num(next.deckHeightIn, 24), 0, 120),
      boardDir: next.boardDir === "y" ? "y" : "x",
      joistSpacingIn: [12, 16, 24].includes(Number(next.joistSpacingIn)) ? Number(next.joistSpacingIn) : 16,
      stairs: {
        enabled: next.stairs?.enabled !== false,
        widthIn: clamp(num(next.stairs?.widthIn, 48), 24, 144),
      },
    };
  }
  if (next.kind === "bed" && Array.isArray(next.points)) {
    return {
      ...next,
      type: "poly",
      closed: true,
      points: next.points.slice(0, 64).map((p) => ({ x: num(p?.x), y: num(p?.y) })),
      mulchDepthIn: clamp(num(next.mulchDepthIn, 3), 0, 12),
      soilDepthIn: clamp(num(next.soilDepthIn, 0), 0, 24),
      plantSpacingIn: clamp(num(next.plantSpacingIn, 24), 6, 120),
      edging: next.edging !== false,
    };
  }
  return next;
}

// ───────── attachment frame ─────────

export function attachFrame(building, attach, k = 1) {
  if (!building || !attach) return null;
  const wall = buildingWalls(building, k)[attach.wall];
  if (!wall) return null;
  const opening = attach.openingId ? findOpening(building, attach.openingId) : null;
  const len = wall.lengthIn;
  const span = clamp(num(attach.span, 144), Math.min(12, len), Math.max(12, len));
  const depth = Math.max(12, num(attach.depth, 144));
  const rawCenter = opening ? num(opening.offsetIn) : attach.offset != null ? num(attach.offset) : len / 2;
  const center = span >= len ? len / 2 : clamp(rawCenter, span / 2, len - span / 2);
  const at = (s, d = 0) => ({
    x: wall.x1 + wall.ux * s + wall.nx * d,
    y: wall.y1 + wall.uy * s + wall.ny * d,
  });
  const corners = [at(center - span / 2), at(center + span / 2), at(center + span / 2, depth), at(center - span / 2, depth)];
  const box = pointsBox(corners);
  return {
    wall,
    opening,
    span,
    depth,
    center,
    corners,
    box,
    axisAligned: Math.min(Math.abs(wall.ux), Math.abs(wall.uy)) < 0.02,
  };
}

function buildAttach(geometry, { buildingId, wall, openingId, span, depth, offset }) {
  const building = listBuildings(geometry).find((item) => item.id === buildingId);
  if (!building) return null;
  const opening = openingId ? findOpening(building, openingId) : null;
  const wallIndex = opening ? opening.wall : Math.max(0, Math.round(num(wall, 0)));
  const w = buildingWalls(building, unitK(geometry))[wallIndex];
  if (!w) return null;
  const attach = {
    buildingId,
    wall: wallIndex,
    offset: opening ? num(opening.offsetIn) : offset != null ? num(offset) : w.lengthIn / 2,
    span: Math.max(12, Math.min(num(span, 192), w.lengthIn)),
    depth: Math.max(12, num(depth, 144)),
  };
  if (opening) attach.openingId = opening.id;
  return { attach, building, wall: w };
}

// ───────── building pack ─────────

export function buildingDimensions(building) {
  const box = pointsBox(building.points);
  return ownedOuterDimensions(building.id, box);
}

export function createBuildingPack(options = {}) {
  const building = createBuilding(options);
  return { building, siteShapes: [building], dimensions: buildingDimensions(building) };
}

// ───────── deck ─────────

export function createDeck({
  points,
  x = 96,
  y = 96,
  widthIn = 192,
  heightIn = 144,
  deckHeightIn = 24,
  boardDir = "x",
  productId = DEFAULT_DECK_PRODUCT,
  joistSpacingIn = 16,
  stairs = { enabled: true, widthIn: 48 },
  attach,
  name = "Deck",
  id = "",
} = {}) {
  const product = getCadProduct(productId) || getCadProduct(DEFAULT_DECK_PRODUCT);
  const pts = Array.isArray(points) && points.length >= 3
    ? points.map((p) => ({ x: num(p.x), y: num(p.y) }))
    : rectPoints(num(x), num(y), Math.max(24, num(widthIn)), Math.max(24, num(heightIn)));
  return normalizeOutdoorShape({
    id: id || nid("deck"),
    type: "poly",
    kind: "deck",
    layerId: "layer-hardscape",
    points: pts,
    closed: true,
    label: name,
    deckHeightIn,
    boardDir,
    joistSpacingIn,
    stairs,
    ...productSnapshot(product),
    stroke: product?.color || "#c48a54",
    fill: `${product?.color || "#c48a54"}66`,
    ...(attach ? { attach } : {}),
  });
}

function deckExtents(deck, geometry) {
  const k = unitK(geometry);
  const box = pointsBox(deck.points);
  if (deck.attach) {
    const frame = attachFrame(listBuildings(geometry).find((b) => b.id === deck.attach.buildingId), deck.attach, k);
    if (frame) return { spanIn: frame.span / k, depthIn: frame.depth / k, attached: true };
  }
  return { spanIn: box.width / k, depthIn: box.height / k, attached: false };
}

export function deckStairGeometry(deck, geometry) {
  const k = unitK(geometry);
  const height = num(deck.deckHeightIn, 24);
  if (!deck.stairs?.enabled || height <= DECK_RISER_IN) return null;
  const pts = deck.points || [];
  if (pts.length !== 4) return null;
  const risers = Math.ceil(height / DECK_RISER_IN);
  const treads = Math.max(1, risers - 1);
  let dir = { x: 0, y: 1 };
  if (deck.attach) {
    const building = listBuildings(geometry).find((b) => b.id === deck.attach.buildingId);
    const wall = building ? buildingWalls(building, k)[deck.attach.wall] : null;
    if (wall) dir = { x: wall.nx, y: wall.ny };
  }
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  let best = null;
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const out = { x: mx - cx, y: my - cy };
    const len = Math.hypot(out.x, out.y) || 1;
    const score = (out.x * dir.x + out.y * dir.y) / len;
    if (!best || score > best.score) best = { a, b, mx, my, score };
  }
  const edge = { x: best.b.x - best.a.x, y: best.b.y - best.a.y };
  const edgeLen = Math.hypot(edge.x, edge.y) || 1;
  const eu = { x: edge.x / edgeLen, y: edge.y / edgeLen };
  // outward normal of that edge
  let en = { x: eu.y, y: -eu.x };
  if ((best.mx - cx) * en.x + (best.my - cy) * en.y < 0) en = { x: -en.x, y: -en.y };
  const width = Math.min(edgeLen, num(deck.stairs.widthIn, 48) * k);
  const run = treads * DECK_TREAD_IN * k;
  const p1 = { x: best.mx - eu.x * width / 2, y: best.my - eu.y * width / 2 };
  const p2 = { x: best.mx + eu.x * width / 2, y: best.my + eu.y * width / 2 };
  const rect = [p1, p2, { x: p2.x + en.x * run, y: p2.y + en.y * run }, { x: p1.x + en.x * run, y: p1.y + en.y * run }];
  const lines = [];
  for (let i = 1; i < treads; i += 1) {
    const d = i * DECK_TREAD_IN * k;
    lines.push([{ x: p1.x + en.x * d, y: p1.y + en.y * d }, { x: p2.x + en.x * d, y: p2.y + en.y * d }]);
  }
  return { risers, treads, rect, lines, widthIn: width / k };
}

/** Plan board lines for a deck (clipped by the stage). Returns [[p,q],...]. */
export function deckBoardLines(deck, geometry, limit = 160) {
  const k = unitK(geometry);
  const box = pointsBox(deck.points || []);
  const board = Math.max(3, num(deck.boardWidthIn, 5.5) + 0.25) * k;
  const lines = [];
  if (deck.boardDir === "y") {
    for (let x = box.x + board; x < box.x + box.width && lines.length < limit; x += board) {
      lines.push([{ x, y: box.y }, { x, y: box.y + box.height }]);
    }
  } else {
    for (let y = box.y + board; y < box.y + box.height && lines.length < limit; y += board) {
      lines.push([{ x: box.x, y }, { x: box.x + box.width, y }]);
    }
  }
  return lines;
}

export function deckTakeoffLines(deck, geometry = {}) {
  const k = unitK(geometry);
  const areaSqFt = polygonArea(deck.points) / (k * k) / 144;
  const perimLf = perimeterOf(deck.points) / k / 12;
  const ext = deckExtents(deck, geometry);
  const spacing = [12, 16, 24].includes(Number(deck.joistSpacingIn)) ? Number(deck.joistSpacingIn) : 16;
  const product = getCadProduct(deck.productId);
  const waste = 1 + num(deck.wastePct ?? product?.wastePct, 10) / 100;
  const name = deck.productName || product?.name || "Decking";
  const base = { service: true, layer: "deck", sourceShapeIds: [deck.id] };
  const spanFt = ext.spanIn / 12;
  const depthFt = ext.depthIn / 12;
  const cols = Math.ceil(spanFt / DECK_POST_SPACING_FT) + 1;
  const rows = ext.attached ? Math.ceil(depthFt / DECK_POST_SPACING_FT) : Math.ceil(depthFt / DECK_POST_SPACING_FT) + 1;
  const posts = Math.max(4, cols * Math.max(1, rows));
  const lines = [
    { ...base, productId: deck.productId, label: `${name} · superficie de deck (+${Math.round((waste - 1) * 100)}% merma)`, qty: areaSqFt * waste, unit: "sq_ft" },
    { ...base, label: `Vigas (joists) @${spacing}" OC · estimado`, qty: ((areaSqFt * 12) / spacing) * DECK_JOIST_WASTE, unit: "lf" },
    { ...base, label: "Viga perimetral (rim) · estimado", qty: perimLf, unit: "lf" },
  ];
  if (ext.attached) lines.push({ ...base, label: "Ledger contra la casa · estimado", qty: spanFt, unit: "lf" });
  lines.push({ ...base, label: `Postes ${Math.round(DECK_POST_SPACING_FT)} ft · estimado`, qty: posts, unit: "ea" });
  lines.push({ ...base, label: "Zapatas / footings · estimado", qty: posts, unit: "ea" });
  const stairs = deckStairGeometry(deck, geometry);
  if (stairs) lines.push({ ...base, label: `Escalera deck (${stairs.risers} contrahuellas, ${Math.round(stairs.widthIn)} in)`, qty: 1, unit: "ea" });
  return lines;
}

function perimeterOf(points = []) {
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(num(b.x) - num(a.x), num(b.y) - num(a.y));
  }
  return total;
}

// ───────── garden bed ─────────

export function createBed({
  points,
  x = 96,
  y = 96,
  widthIn = 240,
  heightIn = 72,
  mulchProductId = DEFAULT_MULCH_PRODUCT,
  mulchDepthIn = 3,
  soilProductId = DEFAULT_SOIL_PRODUCT,
  soilDepthIn = 0,
  plantProductId = DEFAULT_PLANT_PRODUCT,
  plantSpacingIn = 24,
  edging = true,
  edgingProductId = DEFAULT_EDGING_PRODUCT,
  attach,
  name = "Jardín",
  id = "",
} = {}) {
  const pts = Array.isArray(points) && points.length >= 3
    ? points.map((p) => ({ x: num(p.x), y: num(p.y) }))
    : rectPoints(num(x), num(y), Math.max(12, num(widthIn)), Math.max(12, num(heightIn)));
  return normalizeOutdoorShape({
    id: id || nid("bed"),
    type: "poly",
    kind: "bed",
    layerId: "layer-plants",
    points: pts,
    closed: true,
    label: name,
    mulchProductId,
    mulchDepthIn,
    soilProductId,
    soilDepthIn,
    plantProductId,
    plantSpacingIn,
    edging,
    edgingProductId,
    stroke: "#65a30d",
    fill: "rgba(120,72,30,0.38)",
    color: "#78350f",
    ...(attach ? { attach } : {}),
  });
}

function pointInPoly(point, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (yi > point.y !== yj > point.y && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi || Number.EPSILON) + xi) inside = !inside;
  }
  return inside;
}

/** Plant symbols on a square grid inside the bed (cap keeps huge beds cheap to draw). */
export function bedPlantPoints(bed, geometry, cap = 300) {
  const k = unitK(geometry);
  const spacing = Math.max(6, num(bed.plantSpacingIn, 24)) * k;
  const box = pointsBox(bed.points || []);
  const points = [];
  for (let y = box.y + spacing / 2; y < box.y + box.height && points.length < cap; y += spacing) {
    for (let x = box.x + spacing / 2; x < box.x + box.width && points.length < cap; x += spacing) {
      if (pointInPoly({ x, y }, bed.points)) points.push({ x, y });
    }
  }
  return points;
}

/** Plant count rule: floor(area / spacing²) — square grid, no stagger bonus. */
export function bedPlantCount(bed, geometry) {
  const k = unitK(geometry);
  const areaSqIn = polygonArea(bed.points) / (k * k);
  const spacing = Math.max(6, num(bed.plantSpacingIn, 24));
  return Math.floor(areaSqIn / (spacing * spacing));
}

function stripDepthLabel(name) {
  return String(name || "").replace(/\s*\d+(\.\d+)?\s*in$/i, "").trim();
}

export function bedTakeoffLines(bed, geometry = {}) {
  const k = unitK(geometry);
  const areaSqFt = polygonArea(bed.points) / (k * k) / 144;
  const perimLf = perimeterOf(bed.points) / k / 12;
  const base = { layer: "bed", sourceShapeIds: [bed.id] };
  const label = bed.label || "Jardín";
  const lines = [{ ...base, info: true, label: `${label} · área`, qty: areaSqFt, unit: "sq_ft" }];
  const mulch = getCadProduct(bed.mulchProductId);
  if (num(bed.mulchDepthIn) > 0 && mulch) {
    const waste = 1 + num(mulch.wastePct, 12) / 100;
    lines.push({
      ...base,
      service: true,
      productId: mulch.id,
      label: `Mulch · ${stripDepthLabel(mulch.name)} (${num(bed.mulchDepthIn)} in)`,
      qty: cubicYardsFromArea(areaSqFt, num(bed.mulchDepthIn)) * waste,
      unit: "cy",
    });
  }
  const soil = getCadProduct(bed.soilProductId);
  if (num(bed.soilDepthIn) > 0 && soil) {
    const waste = 1 + num(soil.wastePct, 15) / 100;
    lines.push({
      ...base,
      service: true,
      productId: soil.id,
      label: `Tierra · ${stripDepthLabel(soil.name)} (${num(bed.soilDepthIn)} in)`,
      qty: cubicYardsFromArea(areaSqFt, num(bed.soilDepthIn)) * waste,
      unit: "cy",
    });
  }
  const plant = getCadProduct(bed.plantProductId);
  const count = bedPlantCount(bed, geometry);
  if (plant && count > 0) {
    lines.push({
      ...base,
      service: true,
      productId: plant.id,
      label: `Plantas · ${plant.name} @${num(bed.plantSpacingIn)} in`,
      qty: count,
      unit: "ea",
    });
  }
  if (bed.edging !== false) {
    const edge = getCadProduct(bed.edgingProductId);
    lines.push({
      ...base,
      service: true,
      productId: edge?.id,
      label: `Borde de jardín · ${edge?.name || "edging"}`,
      qty: perimLf,
      unit: "lf",
    });
  }
  return lines;
}

/** All takeoff lines owned by new outdoor shape kinds (used by computeTakeoffs). */
export function outdoorTakeoffLines(shape, geometry = {}) {
  if (isBuildingShape(shape)) return [...buildingTakeoffLines(shape, unitK(geometry)), ...houseMaterialTakeoffLines(shape, unitK(geometry))];
  if (isDeckShape(shape)) return deckTakeoffLines(shape, geometry);
  if (isBedShape(shape)) return bedTakeoffLines(shape, geometry);
  return null;
}

// ───────── attached element creation ─────────

function withAttach(shapes, attach) {
  return shapes.map((shape) => ({ ...shape, attach: { ...attach } }));
}

export function createAttachedDeck(geometry, opts = {}) {
  const info = buildAttach(geometry, opts);
  if (!info) return null;
  const frame = attachFrame(info.building, info.attach, unitK(geometry));
  const wallHorizontal = Math.abs(info.wall.ux) >= Math.abs(info.wall.uy);
  const deck = createDeck({
    points: frame.corners,
    deckHeightIn: opts.deckHeightIn ?? 24,
    productId: opts.productId || DEFAULT_DECK_PRODUCT,
    boardDir: opts.boardDir || (wallHorizontal ? "x" : "y"),
    stairs: opts.stairs || { enabled: true, widthIn: 48 },
    attach: info.attach,
    name: opts.name || "Deck",
  });
  return { hardscape: [deck], dimensions: [], deck };
}

export function createAttachedBed(geometry, opts = {}) {
  const info = buildAttach(geometry, opts);
  if (!info) return null;
  const frame = attachFrame(info.building, info.attach, unitK(geometry));
  const bed = createBed({
    points: frame.corners,
    attach: info.attach,
    name: opts.name || "Jardín",
    mulchDepthIn: opts.mulchDepthIn ?? 3,
    soilDepthIn: opts.soilDepthIn ?? 0,
    plantSpacingIn: opts.plantSpacingIn ?? 24,
    plantProductId: opts.plantProductId || DEFAULT_PLANT_PRODUCT,
    mulchProductId: opts.mulchProductId || DEFAULT_MULCH_PRODUCT,
  });
  return { plants: [bed], dimensions: [], bed };
}

export function createAttachedPatio(geometry, opts = {}) {
  const info = buildAttach(geometry, opts);
  if (!info) return null;
  const frame = attachFrame(info.building, info.attach, unitK(geometry));
  const pack = createBorderedPatio({
    x: frame.box.x,
    y: frame.box.y,
    widthIn: frame.box.width,
    heightIn: frame.box.height,
    borderIn: opts.borderIn ?? 8,
    fieldProductId: opts.fieldProductId,
    borderProductId: opts.borderProductId,
    pattern: opts.pattern || "herringbone",
  });
  return { ...pack, hardscape: withAttach(pack.hardscape, info.attach), attach: info.attach };
}

/**
 * A dragged rectangle that touches (or nearly touches) a wall's exterior face becomes attached to it.
 * Returns attach params or null when the rectangle is away from every wall.
 */
export function suggestAttachment(geometry, rect) {
  const k = unitK(geometry);
  const corners = rectPoints(num(rect.x), num(rect.y), num(rect.width), num(rect.height));
  let best = null;
  for (const building of listBuildings(geometry)) {
    for (const wall of buildingWalls(building, k)) {
      const proj = corners.map((p) => ({
        s: (p.x - wall.x1) * wall.ux + (p.y - wall.y1) * wall.uy,
        d: (p.x - wall.x1) * wall.nx + (p.y - wall.y1) * wall.ny,
      }));
      const minD = Math.min(...proj.map((p) => p.d));
      const maxD = Math.max(...proj.map((p) => p.d));
      const lo = Math.max(0, Math.min(...proj.map((p) => p.s)));
      const hi = Math.min(wall.lengthIn, Math.max(...proj.map((p) => p.s)));
      if (minD < -18 * k || minD > 30 * k) continue;
      if (hi - lo < 24 * k || maxD - minD < 24 * k) continue;
      const score = Math.abs(minD);
      if (!best || score < best.score) {
        best = { score, buildingId: building.id, wall: wall.index, offset: (lo + hi) / 2, span: hi - lo, depth: Math.max(12 * k, maxD) };
      }
    }
  }
  if (!best) return null;
  const { score, ...attach } = best;
  void score;
  return attach;
}

/** Distance from a point along a direction to the nearest property line / site edge (plan units). */
export function distanceToBoundary(geometry, origin, dir, fallback) {
  let best = Infinity;
  const hit = (a, b) => {
    const rx = dir.x;
    const ry = dir.y;
    const sx = b.x - a.x;
    const sy = b.y - a.y;
    const denom = rx * sy - ry * sx;
    if (Math.abs(denom) < 1e-9) return;
    const t = ((a.x - origin.x) * sy - (a.y - origin.y) * sx) / denom;
    const u = ((a.x - origin.x) * ry - (a.y - origin.y) * rx) / denom;
    if (t > 1 && u >= 0 && u <= 1) best = Math.min(best, t);
  };
  for (const shape of listAllShapes(geometry)) {
    if (shape.siteRole !== "property" || !Array.isArray(shape.points)) continue;
    const pts = shape.points;
    for (let i = 0; i < pts.length; i += 1) hit(pts[i], pts[(i + 1) % pts.length]);
  }
  if (!Number.isFinite(best) && geometry.site?.widthIn) {
    const s = geometry.site;
    const box = rectPoints(num(s.x), num(s.y), num(s.widthIn), num(s.heightIn));
    for (let i = 0; i < 4; i += 1) hit(box[i], box[(i + 1) % 4]);
  }
  return Number.isFinite(best) ? best : fallback;
}

/** Walkway starting at a door (or wall center) running outward to the property line/street. */
export function createAttachedWalk(geometry, opts = {}) {
  const info = buildAttach(geometry, { ...opts, span: opts.widthIn || 48 * unitK(geometry), depth: opts.lengthIn || 240 });
  if (!info) return null;
  const k = unitK(geometry);
  let length = opts.lengthIn;
  if (!(length > 0)) {
    const frame = attachFrame(info.building, { ...info.attach, depth: 24 }, k);
    const start = { x: (frame.corners[0].x + frame.corners[1].x) / 2, y: (frame.corners[0].y + frame.corners[1].y) / 2 };
    const dist = distanceToBoundary(geometry, start, { x: info.wall.nx, y: info.wall.ny }, 240 * k);
    length = clamp(dist, 48 * k, 1200 * k);
  }
  info.attach.depth = Math.max(36 * k, length);
  info.attach.span = Math.max(24 * k, Math.min(info.attach.span, info.wall.lengthIn));
  const frame = attachFrame(info.building, info.attach, k);
  const pack = createWalkway({
    x: frame.box.x,
    y: frame.box.y,
    lengthIn: frame.box.width,
    widthIn: frame.box.height,
    borderIn: 4 * k,
  });
  return { ...pack, hardscape: withAttach(pack.hardscape, info.attach), attach: info.attach, lengthIn: length };
}

// ───────── re-sync ─────────

function upsertDimensions(geometry, dims) {
  const have = new Set(listAllShapes(geometry).map((shape) => shape.id));
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => {
      let shapes = (layer.shapes || []).map((shape) => {
        const next = dims.find((dim) => dim.id === shape.id);
        return next ? { ...shape, ...next, label: "" } : shape;
      });
      if (layer.id === "layer-dims") {
        for (const dim of dims) if (!have.has(dim.id)) shapes = [...shapes, dim];
      }
      return { ...layer, shapes };
    }),
  };
}

export function syncBuildingDimensions(geometry, buildingId) {
  const building = listBuildings(geometry).find((item) => item.id === buildingId);
  if (!building) return geometry;
  return upsertDimensions(geometry, buildingDimensions(building));
}

export function attachedShapes(geometry, buildingId) {
  return listAllShapes(geometry).filter((shape) => shape.attach?.buildingId === buildingId);
}

/** Rebuild every element attached to a building from the building's CURRENT walls/doors. */
export function resyncBuildingAttachments(geometry, buildingId) {
  const building = listBuildings(geometry).find((item) => item.id === buildingId);
  const k = unitK(geometry);
  let next = geometry;
  if (!building) {
    // building deleted → keep geometry, drop dangling attach
    return mapShapes(geometry, (shape) => {
      if (shape.attach?.buildingId !== buildingId) return null;
      const { attach, ...rest } = shape;
      void attach;
      return rest;
    });
  }
  next = syncBuildingDimensions(next, buildingId);
  const groups = new Map();
  for (const shape of attachedShapes(next, buildingId)) {
    const key = hardscapeGroupIdOf(shape) || shape.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(shape);
  }
  const patioGroups = [];
  for (const [key, members] of groups) {
    const attach = members[0].attach;
    const frame = attachFrame(building, attach, k);
    if (!frame) continue;
    const groupId = hardscapeGroupIdOf(members[0]);
    if (groupId) {
      const all = hardscapeMembers(next, groupId);
      const hasRectField = all.some((shape) => shape.hardscapeRole === "field" && shape.type === "rect");
      if (!hasRectField || !frame.axisAligned) continue;
      const outer = hardscapeOuterRect(all);
      const laid = applyBorderedLayout(all, frame.box, outer.borderIn);
      const byId = new Map(laid.members.map((shape) => [shape.id, { ...shape, attach: { ...attach } }]));
      next = mapShapes(next, (shape) => byId.get(shape.id) || null);
      next = upsertDimensions(next, ownedOuterDimensions(groupId, laid.outer));
      patioGroups.push(groupId);
    } else {
      const shape = members[0];
      if ((shape.kind === "deck" || shape.kind === "bed") && Array.isArray(shape.points)) {
        next = mapShapes(next, (item) => (item.id === shape.id ? { ...item, points: frame.corners.map((p) => ({ ...p })) } : null));
      }
    }
  }
  for (const groupId of patioGroups) next = reattachWalkwaysToGroup(next, groupId);
  return next;
}

function currentBounds(geometry, shape) {
  const groupId = hardscapeGroupIdOf(shape);
  if (groupId) {
    const members = hardscapeMembers(geometry, groupId);
    const outer = hardscapeOuterRect(members);
    return { box: outer, members };
  }
  return { box: pointsBox(shapePoints(shape)), members: [shape] };
}

function setAttachOn(geometry, members, attach) {
  const ids = new Set(members.map((shape) => shape.id));
  return mapShapes(geometry, (shape) => (ids.has(shape.id) ? { ...shape, attach: { ...attach } } : null));
}

/** Re-measure an attached element after a manual edit (resize/size input) and keep it attached. */
export function updateAttachFromCurrent(geometry, shapeId) {
  const shape = findShape(geometry, shapeId);
  if (!shape?.attach) return geometry;
  const building = listBuildings(geometry).find((item) => item.id === shape.attach.buildingId);
  if (!building) return geometry;
  const wall = buildingWalls(building, unitK(geometry))[shape.attach.wall];
  if (!wall) return geometry;
  const { box, members } = currentBounds(geometry, shape);
  const corners = rectPoints(box.x, box.y, box.width, box.height);
  const proj = corners.map((p) => ({
    s: (p.x - wall.x1) * wall.ux + (p.y - wall.y1) * wall.uy,
    d: (p.x - wall.x1) * wall.nx + (p.y - wall.y1) * wall.ny,
  }));
  const minS = Math.min(...proj.map((p) => p.s));
  const maxS = Math.max(...proj.map((p) => p.s));
  const maxD = Math.max(...proj.map((p) => p.d));
  const attach = {
    ...shape.attach,
    offset: (minS + maxS) / 2,
    span: Math.max(12, maxS - minS),
    depth: Math.max(12, maxD),
  };
  const opening = attach.openingId ? findOpening(building, attach.openingId) : null;
  if (opening && Math.abs(num(opening.offsetIn) - attach.offset) > 1) delete attach.openingId;
  return setAttachOn(geometry, members, attach);
}

/** Dragging an attached element slides it along its wall (door link is released). */
export function slideAttachment(geometry, shapeId, dx, dy) {
  const shape = findShape(geometry, shapeId);
  if (!shape?.attach) return geometry;
  const building = listBuildings(geometry).find((item) => item.id === shape.attach.buildingId);
  const wall = building ? buildingWalls(building, unitK(geometry))[shape.attach.wall] : null;
  if (!wall) return geometry;
  const frame = attachFrame(building, shape.attach, unitK(geometry));
  const attach = { ...shape.attach, offset: frame.center + (dx * wall.ux + dy * wall.uy) };
  delete attach.openingId;
  const { members } = currentBounds(geometry, shape);
  return resyncBuildingAttachments(setAttachOn(geometry, members, attach), attach.buildingId);
}

/** Exact size typed in the inspector: width/height map to span/depth by wall orientation. */
export function setAttachedSize(geometry, shapeId, widthIn, heightIn) {
  const shape = findShape(geometry, shapeId);
  if (!shape?.attach) return geometry;
  const building = listBuildings(geometry).find((item) => item.id === shape.attach.buildingId);
  const wall = building ? buildingWalls(building, unitK(geometry))[shape.attach.wall] : null;
  if (!wall) return geometry;
  const horizontal = Math.abs(wall.ux) >= Math.abs(wall.uy);
  const attach = {
    ...shape.attach,
    span: Math.max(12, horizontal ? num(widthIn) : num(heightIn)),
    depth: Math.max(12, horizontal ? num(heightIn) : num(widthIn)),
  };
  const { members } = currentBounds(geometry, shape);
  return resyncBuildingAttachments(setAttachOn(geometry, members, attach), attach.buildingId);
}

/** Attach an existing element to a wall or door (keeps its current size). */
export function attachElementTo(geometry, shapeId, { buildingId, wall = 0, openingId } = {}) {
  const shape = findShape(geometry, shapeId);
  if (!shape) return geometry;
  const k = unitK(geometry);
  const { box, members } = currentBounds(geometry, shape);
  const building = listBuildings(geometry).find((item) => item.id === buildingId);
  if (!building) return geometry;
  const opening = openingId ? findOpening(building, openingId) : null;
  const w = buildingWalls(building, k)[opening ? opening.wall : wall];
  if (!w) return geometry;
  const horizontal = Math.abs(w.ux) >= Math.abs(w.uy);
  const attach = {
    buildingId,
    wall: w.index,
    offset: opening ? num(opening.offsetIn) : w.lengthIn / 2,
    span: Math.max(12, Math.min(horizontal ? box.width : box.height, w.lengthIn)),
    depth: Math.max(12, horizontal ? box.height : box.width),
  };
  if (opening) attach.openingId = opening.id;
  return resyncBuildingAttachments(setAttachOn(geometry, members, attach), buildingId);
}

export function detachElement(geometry, shapeId) {
  const shape = findShape(geometry, shapeId);
  if (!shape?.attach) return geometry;
  const { members } = currentBounds(geometry, shape);
  const ids = new Set(members.map((item) => item.id));
  return mapShapes(geometry, (item) => {
    if (!ids.has(item.id)) return null;
    const { attach, ...rest } = item;
    void attach;
    return rest;
  });
}

/** Everything that must translate with a building when it is dragged. */
export function attachedMoveIds(geometry, buildingId) {
  const ids = new Set();
  const groups = new Set();
  for (const shape of attachedShapes(geometry, buildingId)) {
    ids.add(shape.id);
    const groupId = hardscapeGroupIdOf(shape);
    if (groupId) groups.add(groupId);
  }
  if (groups.size) {
    for (const shape of listAllShapes(geometry)) {
      if (groups.has(shape.hardscapeGroupId) || groups.has(shape.ownerId)) ids.add(shape.id);
      if (shape.attachedToGroupId && groups.has(shape.attachedToGroupId) && shape.hardscapeGroupId) {
        for (const other of listAllShapes(geometry)) {
          if (other.hardscapeGroupId === shape.hardscapeGroupId || other.ownerId === shape.hardscapeGroupId) ids.add(other.id);
        }
      }
    }
  }
  return ids;
}

/** After any edit of `shapeId`, re-sync whatever depends on it. */
export function resyncAfterEdit(geometry, shapeId) {
  const shape = findShape(geometry, shapeId);
  if (!shape) return geometry;
  if (isBuildingShape(shape)) {
    const clean = normalizeBuilding(shape);
    const next = mapShapes(geometry, (item) => (item.id === shapeId ? clean : null));
    return resyncBuildingAttachments(next, shapeId);
  }
  if (shape.attach) {
    const fixed = updateAttachFromCurrent(geometry, shapeId);
    return resyncBuildingAttachments(fixed, shape.attach.buildingId);
  }
  return geometry;
}

export { buildingStats };
