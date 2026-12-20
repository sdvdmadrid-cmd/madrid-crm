import {
  createBackyardPatio,
  createBorderedPatio,
  createConnectedWalkway,
  createFirePitRing,
  createHouseFromCorners,
  createWalkway,
  hardscapeOuterRect,
  houseCentroid,
  patioAnchor,
  hardscapeGroupIdOf,
  listAllShapes,
} from "./cad-hardscape-design.js";
import { getCadProduct, productSnapshot } from "./cad-product-library.js";
import {
  BUILDING_TYPES,
  addOpening,
  buildingWalls,
  createOpening,
  listBuildings,
  normalizeBuilding,
  pointsBox,
  wallBySide,
} from "./cad-building.js";
import { OPENING_STYLES } from "./cad-house-materials.js";
import {
  createAttachedBed,
  createAttachedDeck,
  createAttachedPatio,
  createAttachedWalk,
  createBed,
  createBuildingPack,
  createDeck,
  mapShapes,
  mergePackInto,
} from "./cad-outdoor.js";

const UNIT_K = (geometry) => (geometry?.unitSystem === "metric" ? 25.4 : 1);

const SURFACE_PRODUCTS = {
  brick: "cad-brick-paver-4x8",
  porcelain: "cad-paver-porcelain-24",
  concrete: "cad-paver-12x12",
  paver: "cad-paver-holland-6x9",
  flagstone: "cad-flagstone-irregular",
};
const PORCELAIN = SURFACE_PRODUCTS.porcelain;
const BRICK = SURFACE_PRODUCTS.brick;
const BELGIAN = "cad-belgian-block";

function paintProduct(shape, productId) {
  const product = getCadProduct(productId);
  if (!product) return shape;
  return {
    ...shape,
    ...productSnapshot(product),
    label: product.name,
    stroke: product.color,
    fill: `${product.color}59`,
  };
}

function retintIds(geometry, ids, productId) {
  if (!ids.size) return geometry;
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).map((shape) => (ids.has(shape.id) ? paintProduct(shape, productId) : shape)),
    })),
  };
}

function hardscapeGroups(geometry) {
  const groups = new Map();
  for (const shape of listAllShapes(geometry)) {
    if (!shape.hardscapeGroupId || shape.layerId !== "layer-hardscape") continue;
    if (!groups.has(shape.hardscapeGroupId)) groups.set(shape.hardscapeGroupId, []);
    groups.get(shape.hardscapeGroupId).push(shape);
  }
  return groups;
}

function walkShapeIds(geometry) {
  const k = UNIT_K(geometry);
  const ids = new Set();
  for (const members of hardscapeGroups(geometry).values()) {
    if (members.some((shape) => shape.designRole === "front-hardscape")) continue;
    const tagged = members.some((shape) => shape.designRole === "walk");
    const outer = hardscapeOuterRect(members);
    const shortIn = outer ? Math.min(outer.width, outer.height) : 0;
    const longIn = outer ? Math.max(outer.width, outer.height) : 0;
    const narrow = shortIn > 0 && longIn / shortIn >= 2.4 && shortIn <= 8 * 12 * k * 1.2;
    if (tagged || narrow) members.forEach((shape) => ids.add(shape.id));
  }
  return ids;
}

function tagPack(pack, role) {
  if (!pack?.hardscape) return pack;
  return { ...pack, hardscape: pack.hardscape.map((shape) => ({ ...shape, designRole: role })) };
}

/** Sidewalk continuing outward from a landing so the two areas do not overlap. */
function walkBeyond(outer, wall, lengthIn, widthIn) {
  const cx = Number(outer.x) + Number(outer.width) / 2;
  const cy = Number(outer.y) + Number(outer.height) / 2;
  if (Math.abs(wall.ny) >= Math.abs(wall.nx)) {
    const y = wall.ny < 0 ? Number(outer.y) - lengthIn : Number(outer.y) + Number(outer.height);
    return { x: cx - widthIn / 2, y, lengthIn: widthIn, widthIn: lengthIn };
  }
  const x = wall.nx < 0 ? Number(outer.x) - lengthIn : Number(outer.x) + Number(outer.width);
  return { x, y: cy - widthIn / 2, lengthIn, widthIn };
}

function mainBuilding(geometry) {
  const all = listBuildings(geometry);
  return all.find((b) => b.buildingType === "house") || all[0] || null;
}

function replaceBuilding(geometry, building) {
  return mapShapes(geometry, (shape) => (shape.id === building.id ? building : null));
}

/** Door/slider/garage opening on the wall that faces `side` (null when none). */
export function doorOnSide(building, side = "back") {
  const wall = wallBySide(building, side);
  if (!wall) return null;
  return (
    (building.openings || []).find((o) => o.wall === wall.index && (o.kind === "door" || o.kind === "slider")) || null
  );
}

/** Find or create a door on the wall facing `side`; returns the updated geometry/building. */
export function ensureDoor(geometry, building, side = "back", kind = "door") {
  const existing = doorOnSide(building, side);
  if (existing) return { geometry, building, opening: existing, created: false };
  const wall = wallBySide(building, side);
  if (!wall) return { geometry, building, opening: null, created: false };
  const out = addOpening(building, { kind, wall: wall.index });
  if (!out.opening) return { geometry, building, opening: null, created: false };
  return { geometry: replaceBuilding(geometry, out.building), building: out.building, opening: out.opening, created: true };
}

function removeAttachedPatios(geometry, buildingId, wallIndex) {
  const groups = new Set(
    listAllShapes(geometry)
      .filter((s) => s.attach?.buildingId === buildingId && s.attach.wall === wallIndex && s.hardscapeGroupId && s.hardscapeRole === "field")
      .map((s) => s.hardscapeGroupId),
  );
  if (!groups.size) return geometry;
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).filter((s) => !groups.has(s.hardscapeGroupId) && !groups.has(s.ownerId)),
    })),
  };
}

function nextBuildingName(geometry, type) {
  const label = BUILDING_TYPES.find((t) => t.id === type)?.label || "Casa";
  const count = listBuildings(geometry).filter((b) => b.buildingType === type).length;
  return count ? `${label} ${count + 1}` : label;
}

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const yi = ring[i].y;
    const yj = ring[j].y;
    const xi = ring[i].x;
    const xj = ring[j].x;
    const cross = yi > point.y !== yj > point.y && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (cross) inside = !inside;
  }
  return inside;
}

function segmentsCross(a, b, c, d) {
  const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function ringsCollide(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length < 3 || b.length < 3) return false;
  const ab = pointsBox(a);
  const bb = pointsBox(b);
  if (ab.x > bb.x + bb.width || bb.x > ab.x + ab.width || ab.y > bb.y + bb.height || bb.y > ab.y + ab.height) return false;
  for (let i = 0; i < a.length; i += 1) {
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j += 1) {
      if (segmentsCross(a[i], a2, b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return pointInRing(a[0], b) || pointInRing(b[0], a);
}

function rectRing(x, y, width, height) {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

/**
 * First building sits on the site center. The next one tries the rear (north), then the
 * sides, with a 4 ft gap, and is refused when every side hits another building or a
 * neighbor footprint kept on the site.
 */
function placeNewBuilding(geometry, widthIn, heightIn) {
  const k = UNIT_K(geometry);
  const existing = listBuildings(geometry);
  if (!existing.length) {
    const site = geometry.site;
    if (site?.widthIn) {
      return {
        x: Number(site.x || 0) + Number(site.widthIn) / 2 - widthIn / 2,
        y: Number(site.y || 0) + Number(site.heightIn) / 2 - heightIn / 2,
      };
    }
    return { x: 120 * k, y: 120 * k };
  }
  const anchor = existing.find((building) => building.buildingType === "house") || existing[0];
  const box = pointsBox(anchor.points);
  const gap = 48 * k;
  const spots = [
    { x: box.x + (box.width - widthIn) / 2, y: box.y - heightIn - gap },
    { x: box.x - widthIn - gap, y: box.y + (box.height - heightIn) / 2 },
    { x: box.x + box.width + gap, y: box.y + (box.height - heightIn) / 2 },
    { x: box.x + (box.width - widthIn) / 2, y: box.y + box.height + gap },
  ];
  const blockers = [
    ...existing.map((building) => building.points),
    ...(Array.isArray(geometry.site?.placementObstacles) ? geometry.site.placementObstacles : []),
  ];
  for (const spot of spots) {
    const ring = rectRing(spot.x, spot.y, widthIn, heightIn);
    if (blockers.some((other) => ringsCollide(ring, other))) continue;
    return spot;
  }
  return null;
}

export function houseCornersFromSite(site = {}) {
  const w = Math.max(240, Number(site.widthIn || 2400));
  const h = Math.max(240, Number(site.heightIn || 1600));
  const x0 = Number(site.x || 0);
  const y0 = Number(site.y || 0);
  const hw = Math.min(480, w * 0.2);
  const hh = Math.min(360, h * 0.16);
  const x = x0 + w / 2 - hw / 2;
  const y = y0 + h / 2 - hh / 2;
  return [
    { x, y },
    { x: x + hw, y },
    { x: x + hw, y: y + hh },
    { x, y: y + hh },
  ];
}

const mergePack = mergePackInto;

function hasHouse(geometry) {
  return (
    listBuildings(geometry).length > 0 ||
    (geometry.layers || []).some((layer) => layer.shapes?.some((shape) => shape.label === "Building"))
  );
}

/** Last patio-like hardscape (not a walkway) that a walkway can attach to. */
function findConnectablePatio(geometry) {
  const shapes = (geometry.layers || []).flatMap((layer) => layer.shapes || []);
  const fields = shapes.filter(
    (shape) => shape.hardscapeRole === "field" && !shape.attachedToGroupId && shape.type === "rect",
  );
  if (fields.length) return fields[fields.length - 1];
  const polys = shapes.filter(
    (shape) => shape.layerId === "layer-hardscape" && shape.type === "poly" && shape.closed,
  );
  return polys.length ? polys[polys.length - 1] : null;
}

/** x position to the right of existing hardscape so a second free patio never overlaps. */
function freePatioOrigin(geometry) {
  const hardscape = (geometry.layers || [])
    .filter((layer) => layer.id === "layer-hardscape")
    .flatMap((layer) => layer.shapes || [])
    .filter((shape) => shape.type === "rect");
  if (!hardscape.length) return null;
  const right = Math.max(...hardscape.map((shape) => Number(shape.x || 0) + Number(shape.width || 0)));
  const top = Math.min(...hardscape.map((shape) => Number(shape.y || 0)));
  return { x: right + 96, y: top };
}

function hardscapeEastEdge(geometry) {
  const rects = (geometry.layers || [])
    .filter((layer) => layer.id === "layer-hardscape")
    .flatMap((layer) => layer.shapes || [])
    .filter((shape) => shape.type === "rect");
  if (!rects.length) return null;
  return {
    x: Math.max(...rects.map((shape) => Number(shape.x || 0) + Number(shape.width || 0))),
    top: Math.min(...rects.map((shape) => Number(shape.y || 0))),
    bottom: Math.max(...rects.map((shape) => Number(shape.y || 0) + Number(shape.height || 0))),
  };
}

function stripPatio(geometry) {
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => {
      if (layer.id !== "layer-hardscape" && layer.id !== "layer-dims") return layer;
      return {
        ...layer,
        shapes: (layer.shapes || []).filter((shape) => !/patio|soldier|herring|beacon|field/i.test(String(shape.label || ""))),
      };
    }),
  };
}

/**
 * Spread `count` windows over the walls (longest free wall first), evenly spaced and clear of doors.
 * Returns the updated building.
 */
export function placeWindows(building, count, { style = "double-hung", color } = {}) {
  const n = Math.max(0, Math.min(24, Math.round(Number(count) || 0)));
  if (!n) return building;
  const walls = buildingWalls(building);
  if (!walls.length) return building;
  const spec = OPENING_STYLES[style] || OPENING_STYLES["double-hung"];
  const perWall = walls.map(() => 0);
  for (let i = 0; i < n; i += 1) {
    let best = 0;
    let bestScore = -1;
    walls.forEach((wall, index) => {
      const free = wall.lengthIn - (building.openings || []).filter((o) => o.wall === index).reduce((s, o) => s + o.widthIn, 0);
      const score = free / (perWall[index] + 1);
      if (score > bestScore) {
        bestScore = score;
        best = index;
      }
    });
    perWall[best] += 1;
  }
  let current = building;
  walls.forEach((wall, index) => {
    const m = perWall[index];
    for (let i = 0; i < m; i += 1) {
      const target = ((i + 1) / (m + 1)) * wall.lengthIn;
      const taken = (current.openings || []).filter((o) => o.wall === index);
      // slide along the wall until the slot is clear of existing openings
      let offset = target;
      for (const delta of [0, 30, -30, 60, -60, 96, -96, 144, -144]) {
        const probe = target + delta;
        if (probe < spec.widthIn / 2 + 8 || probe > wall.lengthIn - spec.widthIn / 2 - 8) continue;
        if (taken.every((o) => Math.abs(o.offsetIn - probe) >= (o.widthIn + spec.widthIn) / 2 + 6)) {
          offset = probe;
          break;
        }
      }
      const opening = createOpening(current, { style, wall: index, offsetIn: offset, color });
      if (opening) current = { ...current, openings: [...(current.openings || []), opening] };
    }
  });
  return current;
}

/** Apply design actions onto a geometry copy. Camera/load are returned as effects. */
export function applyCadActions(geometry, actions = [], options = {}) {
  let next = geometry;
  const effects = [];
  const notes = [];
  for (const action of actions) {
    if (action.type === "load_site") {
      effects.push({ type: "load_site", query: action.query });
      continue;
    }
    if (action.type === "trace_house") {
      // Vision tracing needs the site photo on the client / API — emit an effect.
      effects.push({ type: "trace_house" });
      notes.push("trace_house");
      continue;
    }
    if (action.type === "undo") {
      effects.push({ type: "undo" });
      continue;
    }
    if (action.type === "fit" || action.type === "zoom_in" || action.type === "zoom_out") {
      effects.push({ type: action.type });
      continue;
    }
    if (action.type === "style_house") {
      let building = mainBuilding(next);
      if (!building) {
        const k = UNIT_K(next);
        const widthIn = 480 * k;
        const heightIn = 336 * k;
        const at = placeNewBuilding(next, widthIn, heightIn);
        if (!at) {
          notes.push("no_room");
          continue;
        }
        next = mergePackInto(next, createBuildingPack({ x: at.x, y: at.y, widthIn, heightIn, name: nextBuildingName(next, "house") }));
        building = mainBuilding(next);
        notes.push("house");
      }
      if (!building) continue;
      const patch = {};
      if (action.sidingType || action.sidingColor) {
        patch.siding = {
          type: action.sidingType || building.siding?.type || "vinyl-lap",
          color: action.sidingColor || (action.sidingType && action.sidingType !== building.siding?.type ? "" : building.siding?.color),
        };
        patch.wallFinish = {};
      }
      if (action.roofType) patch.roofType = action.roofType;
      if (action.roofMaterial) patch.roofMaterial = action.roofMaterial;
      if (action.roofColor) patch.roofColor = action.roofColor;
      if (action.roofPitch) patch.roofPitch = action.roofPitch;
      building = normalizeBuilding({ ...building, ...patch });
      if (action.doorColor || action.doorStyle) {
        const front = wallBySide(building, "front");
        let door = (building.openings || []).find((o) => o.wall === front?.index && (o.kind === "door" || o.kind === "slider"));
        if (!door && front) {
          const out = addOpening(building, { style: action.doorStyle || "entry-panel", wall: front.index, color: action.doorColor || undefined });
          building = out.building;
          door = out.opening;
        }
        if (door) {
          const spec = OPENING_STYLES[action.doorStyle];
          building = {
            ...building,
            openings: building.openings.map((o) =>
              o.id === door.id
                ? { ...o, ...(action.doorColor ? { color: action.doorColor } : {}), ...(spec ? { style: action.doorStyle, kind: spec.kind, widthIn: spec.widthIn, heightIn: spec.heightIn, label: spec.label } : {}) }
                : o,
            ),
          };
        }
        building = normalizeBuilding(building);
      }
      if (action.windowCount) {
        building = placeWindows(building, action.windowCount, { style: action.windowStyle || "double-hung", color: action.windowColor || undefined });
      }
      if (action.windowColor) {
        building = { ...building, openings: building.openings.map((o) => (o.kind === "window" ? { ...o, color: action.windowColor } : o)) };
      }
      next = replaceBuilding(next, normalizeBuilding(building));
      notes.push("style_house");
      continue;
    }
    if (action.type === "draw_house") {
      const k = UNIT_K(next);
      if (Number(action.widthFt) > 0 && Number(action.depthFt) > 0) {
        const widthIn = Number(action.widthFt) * 12 * k;
        const heightIn = Number(action.depthFt) * 12 * k;
        const type = BUILDING_TYPES.some((t) => t.id === action.buildingType) ? action.buildingType : "house";
        const at = placeNewBuilding(next, widthIn, heightIn);
        if (!at) {
          notes.push("no_room");
          continue;
        }
        const pack = createBuildingPack({
          x: at.x,
          y: at.y,
          widthIn,
          heightIn,
          buildingType: type,
          stories: action.stories || 1,
          roofType: action.roofType || "gable",
          name: nextBuildingName(next, type),
        });
        next = mergePackInto(next, pack);
        if (action.doorSide) {
          const door = ensureDoor(next, pack.building, action.doorSide, action.doorKind || "door");
          next = door.geometry;
        }
        notes.push("house");
        continue;
      }
      if (hasHouse(next) || !next.site) {
        if (!next.site) notes.push("need_site");
        continue;
      }
      next = mergePackInto(next, createBuildingPack({ points: houseCornersFromSite(next.site), name: "Casa" }));
      notes.push("house");
      continue;
    }
    if (action.type === "add_door") {
      const building = mainBuilding(next);
      if (!building) {
        notes.push("need_house");
        continue;
      }
      const kind = ["door", "slider", "window", "garage"].includes(action.kind) ? action.kind : "door";
      const wall = wallBySide(building, action.side || "back");
      if (!wall) continue;
      const dup = (building.openings || []).some((o) => o.wall === wall.index && o.kind === kind);
      if (dup) {
        notes.push("door_exists");
        continue;
      }
      const out = addOpening(building, {
        kind,
        wall: wall.index,
        widthIn: action.widthFt ? Number(action.widthFt) * 12 * UNIT_K(next) : undefined,
      });
      if (out.opening) next = replaceBuilding(next, out.building);
      notes.push("door");
      continue;
    }
    if (action.type === "add_deck" || action.type === "add_bed") {
      const building = mainBuilding(next);
      const widthIn = Math.max(48, Number(action.widthFt || 16) * 12) * UNIT_K(next);
      const depthIn = Math.max(36, Number(action.depthFt || (action.type === "add_deck" ? 12 : 6)) * 12) * UNIT_K(next);
      if (!building) {
        const at = patioAnchor(next) || { x: 120, y: 120 };
        const shape =
          action.type === "add_deck"
            ? createDeck({ x: at.x, y: at.y, widthIn, heightIn: depthIn, deckHeightIn: action.heightIn ?? 24 })
            : createBed({ x: at.x, y: at.y, widthIn, heightIn: depthIn });
        next = mergePackInto(next, action.type === "add_deck" ? { hardscape: [shape] } : { plants: [shape] });
        notes.push(action.type === "add_deck" ? "deck" : "bed");
        continue;
      }
      const side = action.side || (action.type === "add_deck" ? "back" : "front");
      let opening = null;
      let host = building;
      if (action.type === "add_deck" && (action.atDoor || action.door)) {
        const door = ensureDoor(next, building, side, "door");
        next = door.geometry;
        host = door.building;
        opening = door.opening;
      }
      const wall = opening ? null : wallBySide(host, side);
      const spec = {
        buildingId: host.id,
        openingId: opening?.id,
        wall: wall?.index,
        span: widthIn,
        depth: depthIn,
      };
      const pack =
        action.type === "add_deck"
          ? createAttachedDeck(next, { ...spec, deckHeightIn: action.heightIn ?? 24 })
          : createAttachedBed(next, spec);
      if (pack) next = mergePackInto(next, pack);
      notes.push(action.type === "add_deck" ? "deck" : "bed");
      continue;
    }
    if (action.type === "walk_door") {
      const building = mainBuilding(next);
      if (!building) {
        notes.push("need_house");
        continue;
      }
      const side = action.side || "front";
      const door = ensureDoor(next, building, side, "door");
      next = door.geometry;
      const k = UNIT_K(next);
      const pack = createAttachedWalk(next, {
        buildingId: door.building.id,
        openingId: door.opening?.id,
        wall: door.opening ? undefined : wallBySide(door.building, side)?.index,
        widthIn: Math.max(36, Number(action.widthFt || 4) * 12) * k,
        lengthIn: Number(action.lengthFt) > 0 ? Number(action.lengthFt) * 12 * k : 0,
      });
      if (pack) next = mergePackInto(next, pack);
      notes.push("walk_door");
      continue;
    }
    if (action.type === "patio_back" && mainBuilding(next)) {
      const building = mainBuilding(next);
      const side = action.side || "back";
      const door = doorOnSide(building, side);
      const wall = wallBySide(building, side);
      if (wall) {
        next = removeAttachedPatios(next, building.id, wall.index);
        const k = UNIT_K(next);
        const pack = createAttachedPatio(next, {
          buildingId: building.id,
          openingId: Number(action.widthFt) > 0 && door ? door.id : undefined,
          wall: wall.index,
          span: Number(action.widthFt) > 4 ? Number(action.widthFt) * 12 * k : wall.lengthIn,
          depth: Math.max(72, Number(action.depthFt || 14) * 12) * k,
          fieldProductId: options.fieldProductId,
        });
        if (pack) next = mergePackInto(next, pack);
        notes.push("patio");
      }
      continue;
    }
    if (action.type === "patio_back") {
      if (!hasHouse(next) && next.site) {
        next = mergePack(next, createHouseFromCorners(houseCornersFromSite(next.site)));
      }
      next = stripPatio(next);
      next = mergePack(
        next,
        createBackyardPatio(next, {
          depthIn: Math.max(72, Number(action.depthFt || 14) * 12),
          widthIn: Number(action.widthFt || 0) > 4 ? Number(action.widthFt) * 12 : 0,
          fieldProductId: options.fieldProductId,
        }),
      );
      notes.push("patio");
      continue;
    }
    if (action.type === "patio_free") {
      const widthIn = Math.max(96, Number(action.widthFt || 24) * 12);
      const heightIn = Math.max(96, Number(action.depthFt || 24) * 12);
      const anchor = patioAnchor(next) || houseCentroid(next) || freePatioOrigin(next) || { x: 48, y: 48 };
      next = mergePack(
        next,
        createBorderedPatio({
          x: Number(anchor.x || 48),
          y: Number(anchor.y || 48),
          widthIn,
          heightIn,
          borderIn: 8,
          fieldProductId: options.fieldProductId,
        }),
      );
      notes.push("patio_free");
      continue;
    }
    if (action.type === "fire_pit") {
      const at = patioAnchor(next) || houseCentroid(next) || { x: 180, y: 180 };
      next = mergePack(next, createFirePitRing({ cx: at.x, cy: at.y }));
      notes.push("fire");
      continue;
    }
    if (action.type === "walk") {
      const patio = findConnectablePatio(next);
      if (patio) {
        next = mergePack(
          next,
          createConnectedWalkway(patio, {
            lengthIn: Math.max(96, Number(action.lengthFt || 18) * 12),
            widthIn: Math.max(36, Number(action.widthFt || 4) * 12),
            geometry: next,
          }),
        );
        notes.push("walk");
        continue;
      }
      const house = houseCentroid(next) || { x: 48, y: 48 };
      next = mergePack(
        next,
        createWalkway({
          x: house.x - 24,
          y: house.y + 48,
          lengthIn: Math.max(96, Number(action.lengthFt || 18) * 12),
          widthIn: Math.max(36, Number(action.widthFt || 4) * 12),
        }),
      );
      notes.push("walk");
      continue;
    }
    if (action.type === "show_3d" || action.type === "quote") {
      effects.push({ type: action.type });
      continue;
    }
    if (action.type === "front_modern") {
      const building = mainBuilding(next);
      if (!building) {
        notes.push("need_house");
        continue;
      }
      if (listAllShapes(next).some((shape) => shape.designRole === "front-hardscape")) {
        notes.push("front_exists");
        continue;
      }
      const k = UNIT_K(next);
      const door = ensureDoor(next, building, "front", "door");
      next = door.geometry;
      const host = door.building;
      const wall = wallBySide(host, "front");
      if (!wall) continue;
      const landing = createAttachedPatio(next, {
        buildingId: host.id,
        openingId: door.opening?.id,
        wall: wall.index,
        span: Math.max(8 * 12 * k, Math.min(wall.lengthIn, 20 * 12 * k)),
        depth: 10 * 12 * k,
        fieldProductId: PORCELAIN,
        borderProductId: BELGIAN,
        pattern: "ashlar",
      });
      if (landing) next = mergePackInto(next, tagPack(landing, "front-hardscape"));
      const outer = landing ? hardscapeOuterRect(landing.hardscape) : null;
      const axis = Math.abs(wall.nx) < 0.25 || Math.abs(wall.ny) < 0.25;
      if (outer && axis) {
        const placed = walkBeyond(outer, wall, 16 * 12 * k, 5 * 12 * k);
        const walk = createWalkway({
          ...placed,
          borderIn: 4 * k,
          fieldProductId: PORCELAIN,
          borderProductId: BELGIAN,
          pattern: "ashlar",
        });
        next = mergePackInto(next, tagPack(walk, "walk"));
      }
      for (const side of ["left", "right"]) {
        const sideWall = wallBySide(host, side);
        if (!sideWall) continue;
        const bed = createAttachedBed(next, {
          buildingId: host.id,
          wall: sideWall.index,
          span: 10 * 12 * k,
          depth: 4 * 12 * k,
          name: side === "left" ? "Cama izquierda" : "Cama derecha",
          plantProductId: "cad-per-salvia",
          mulchProductId: "cad-mulch-dyed-brown",
        });
        if (bed) next = mergePackInto(next, bed);
      }
      notes.push("front_modern");
      continue;
    }
    if (action.type === "set_surface") {
      const productId = SURFACE_PRODUCTS[action.material] || BRICK;
      const target = action.target || "walk";
      let ids = target === "walk" ? walkShapeIds(next) : new Set();
      if (target !== "walk") {
        for (const members of hardscapeGroups(next).values()) {
          const isWalk = members.some((shape) => shape.designRole === "walk");
          const isFront = members.some((shape) => shape.designRole === "front-hardscape");
          if (target === "patio" && !isFront) continue;
          if (target === "hardscape" && isWalk) continue;
          members.forEach((shape) => ids.add(shape.id));
        }
      }
      if (!ids.size && target === "walk") {
        const building = mainBuilding(next);
        if (building) {
          const door = ensureDoor(next, building, "front", "door");
          next = door.geometry;
          const pack = createAttachedWalk(next, {
            buildingId: door.building.id,
            openingId: door.opening?.id,
            wall: door.opening ? undefined : wallBySide(door.building, "front")?.index,
            widthIn: 4 * 12 * UNIT_K(next),
          });
          if (pack) next = mergePackInto(next, tagPack(pack, "walk"));
          ids = walkShapeIds(next);
        }
      }
      if (ids.size) {
        next = retintIds(next, ids, productId);
        notes.push("surface");
      }
      continue;
    }
    if (action.type === "tree") {
      const count = Math.min(8, Math.max(1, Number(action.count || 3)));
      const edge = hardscapeEastEdge(next);
      const at = patioAnchor(next) || houseCentroid(next) || { x: 96, y: 96 };
      const plants = Array.from({ length: count }, (_, index) => ({
        id: `tree-${Date.now()}-${index}`,
        type: "block",
        layerId: "layer-plants",
        // Trees go in a row just outside the east edge of the patio, never on top of it.
        x: edge ? edge.x + 60 : at.x + (index - (count - 1) / 2) * 48,
        y: edge ? edge.top + ((index + 0.5) / count) * (edge.bottom - edge.top) : at.y + 72,
        r: 22,
        symbol: "tree",
        label: "Tree",
        stroke: "#16a34a",
      }));
      next = mergePack(next, { plants });
      notes.push("trees");
    }
  }
  return { geometry: next, effects, notes, changed: next !== geometry };
}
