import {
  createBackyardPatio,
  createBorderedPatio,
  createConnectedWalkway,
  createFirePitRing,
  createHouseFromCorners,
  createWalkway,
  houseCentroid,
  patioAnchor,
} from "./cad-hardscape-design.js";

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

function mergePack(geometry, pack = {}) {
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => {
      if (layer.id === "layer-hardscape") {
        return { ...layer, shapes: [...layer.shapes, ...(pack.hardscape || [])] };
      }
      if (layer.id === "layer-dims") {
        return { ...layer, shapes: [...layer.shapes, ...(pack.dimensions || [])] };
      }
      if (layer.id === "layer-site") {
        return { ...layer, shapes: [...layer.shapes, ...(pack.features || []), ...(pack.siteShapes || [])] };
      }
      if (layer.id === "layer-walls") {
        return { ...layer, shapes: [...layer.shapes, ...(pack.walls || [])] };
      }
      if (layer.id === "layer-plants" && pack.plants) {
        return { ...layer, shapes: [...layer.shapes, ...pack.plants] };
      }
      return layer;
    }),
  };
}

function hasHouse(geometry) {
  return (geometry.layers || []).some((layer) => layer.shapes?.some((shape) => shape.label === "Building"));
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
    if (action.type === "undo") {
      effects.push({ type: "undo" });
      continue;
    }
    if (action.type === "fit" || action.type === "zoom_in" || action.type === "zoom_out") {
      effects.push({ type: action.type });
      continue;
    }
    if (action.type === "draw_house") {
      if (hasHouse(next) || !next.site) {
        if (!next.site) notes.push("need_site");
        continue;
      }
      next = mergePack(next, createHouseFromCorners(houseCornersFromSite(next.site)));
      notes.push("house");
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
