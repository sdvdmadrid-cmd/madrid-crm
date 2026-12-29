/**
 * Interactive edits for the inch-based CAD model.
 * Pure functions so move, resize, rotate, and exact dimensions stay testable
 * without a canvas engine.
 */

import {
  GRID_INCHES,
  arcLengthIn,
  normalizeGeometry,
  polygonArea,
  polylineLength,
  shapeBounds,
  shapePoints,
  worldUnit,
} from "./cad-geometry.js";
import {
  applyBorderedLayout,
  hardscapeField,
  hardscapeGroupIdOf,
  hardscapeMembers,
  hardscapeOuterRect,
  listAllShapes,
  ownedOuterDimensions,
  reattachWalkwaysToGroup,
} from "./cad-hardscape-design.js";
import { isBuildingShape, resizeBuildingBox, withBuildingPoints } from "./cad-building.js";
import {
  attachedMoveIds,
  resyncBuildingAttachments,
  setAttachedSize,
  slideAttachment,
} from "./cad-outdoor.js";

export function parseLengthToInches(value, { assume = "feet" } = {}) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return assume === "inches" ? value : value * 12;
  }
  const text = String(value ?? "").trim().toLowerCase().replace(/″/g, '"').replace(/′/g, "'");
  if (!text) return null;
  const feetAndInches = text.match(
    /^(-?\d+(?:\.\d+)?)\s*(?:ft|feet|pies|pie|')\s*(\d+(?:\.\d+)?)?\s*(?:in|inch|inches|pulgadas|")?$/,
  );
  if (feetAndInches) {
    return Number(feetAndInches[1]) * 12 + Number(feetAndInches[2] || 0);
  }
  const onlyInches = text.match(/^(-?\d+(?:\.\d+)?)\s*(?:in|inch|inches|pulgadas|")$/);
  if (onlyInches) return Number(onlyInches[1]);
  const millimeters = text.match(/^(-?\d+(?:\.\d+)?)\s*mm$/);
  if (millimeters) return Number(millimeters[1]) / 25.4;
  const meters = text.match(/^(-?\d+(?:\.\d+)?)\s*m$/);
  if (meters) return Number(meters[1]) * 39.3700787402;
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return null;
  return assume === "inches" ? numeric : numeric * 12;
}

export function inchesToFeetInches(inches) {
  const rounded = Math.round(Number(inches) || 0);
  const sign = rounded < 0 ? -1 : 1;
  const abs = Math.abs(rounded);
  return { feet: sign * Math.floor(abs / 12), inches: abs % 12 };
}

export function feetInchesToInches(feet, inches) {
  return Number(feet || 0) * 12 + Number(inches || 0);
}

export function measureShape(shape = {}) {
  const points = shapePoints(shape);
  const areaSqIn =
    shape.type === "line" ||
    shape.type === "arc" ||
    shape.type === "note" ||
    shape.type === "drainage"
      ? 0
      : polygonArea(points);
  const closing =
    shape.type === "poly" && shape.closed !== false && points.length >= 3
      ? Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y)
      : 0;
  const lengthIn = shape.type === "arc" ? arcLengthIn(shape) : polylineLength(points) + closing;
  const box = shape.type === "rect" && !Number(shape.rotation || 0)
    ? { width: Number(shape.width || 0), height: Number(shape.height || 0) }
    : shapeBounds(shape);
  return {
    areaSqIn,
    areaSqFt: areaSqIn / 144,
    lengthIn,
    lengthFt: lengthIn / 12,
    widthIn: box.width,
    heightIn: box.height,
  };
}

export function handleSizeIn(zoom, unitSystem = "imperial") {
  const unit = worldUnit(unitSystem);
  return 10 / (Math.max(0.02, Number(zoom) || 1) * unit);
}

export function translateShape(shape, dx = 0, dy = 0) {
  const next = { ...shape };
  for (const key of ["x", "y", "cx", "cy", "x1", "y1", "x2", "y2"]) {
    if (next[key] == null || next[key] === "") continue;
    const amount = key === "y" || key === "cy" || key.startsWith("y") ? dy : dx;
    next[key] = Number(next[key]) + amount;
  }
  if (Array.isArray(shape.points)) {
    next.points = shape.points.map((point) => ({
      x: Number(point.x) + dx,
      y: Number(point.y) + dy,
    }));
  }
  return next;
}

export function updateShapeById(geometry, shapeId, updater) {
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).map((shape) => (shape.id === shapeId ? updater(shape) : shape)),
    })),
  };
}

export function translateShapeById(geometry, shapeId, dx = 0, dy = 0) {
  if (!dx && !dy) return geometry;
  const seed = listAllShapes(geometry).find((shape) => shape.id === shapeId);
  // Attached outdoor elements slide along their wall instead of floating off the house.
  if (seed?.attach?.buildingId) return slideAttachment(geometry, shapeId, dx, dy);
  const groupId = hardscapeGroupIdOf(seed);
  const moveIds = new Set([shapeId]);
  // Moving a building carries everything attached to it (patios, decks, walks, beds).
  if (isBuildingShape(seed)) {
    for (const id of attachedMoveIds(geometry, shapeId)) moveIds.add(id);
  }
  if (groupId) {
    const attachedGroups = new Set();
    for (const shape of listAllShapes(geometry)) {
      if (shape.hardscapeGroupId === groupId) moveIds.add(shape.id);
      if (shape.ownerId === groupId) moveIds.add(shape.id);
      if (shape.attachedToGroupId === groupId && shape.hardscapeGroupId) {
        attachedGroups.add(shape.hardscapeGroupId);
      }
    }
    for (const shape of listAllShapes(geometry)) {
      if (attachedGroups.has(shape.hardscapeGroupId) || attachedGroups.has(shape.ownerId)) {
        moveIds.add(shape.id);
      }
    }
  }
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).map((shape) =>
        moveIds.has(shape.id) || shape.ownerId === shapeId ? translateShape(shape, dx, dy) : shape,
      ),
    })),
  };
}

export function rotateShape(shape, degrees = 0) {
  const delta = Number(degrees) || 0;
  if (!delta) return shape;
  if (shape.type === "line" || shape.type === "wall" || shape.type === "dimension" || shape.type === "measure") {
    const origin = {
      x: (Number(shape.x1) + Number(shape.x2)) / 2,
      y: (Number(shape.y1) + Number(shape.y2)) / 2,
    };
    const rad = (delta * Math.PI) / 180;
    const spin = (point) => {
      const dx = point.x - origin.x;
      const dy = point.y - origin.y;
      return {
        x: origin.x + dx * Math.cos(rad) - dy * Math.sin(rad),
        y: origin.y + dx * Math.sin(rad) + dy * Math.cos(rad),
      };
    };
    const a = spin({ x: Number(shape.x1), y: Number(shape.y1) });
    const b = spin({ x: Number(shape.x2), y: Number(shape.y2) });
    return { ...shape, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  }
  if (
    (shape.type === "poly" || shape.type === "drainage") &&
    Array.isArray(shape.points) &&
    shape.points.length
  ) {
    const box = shapeBounds(shape);
    const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const rad = (delta * Math.PI) / 180;
    return {
      ...shape,
      points: shape.points.map((point) => {
        const dx = Number(point.x) - origin.x;
        const dy = Number(point.y) - origin.y;
        return {
          x: origin.x + dx * Math.cos(rad) - dy * Math.sin(rad),
          y: origin.y + dx * Math.sin(rad) + dy * Math.cos(rad),
        };
      }),
    };
  }
  return { ...shape, rotation: ((Number(shape.rotation || 0) + delta) % 360 + 360) % 360 };
}

export function resizeRectByHandle(shape, handleId, point, minIn = GRID_INCHES) {
  let x = Number(shape.x || 0);
  let y = Number(shape.y || 0);
  let width = Number(shape.width || 0);
  let height = Number(shape.height || 0);
  const right = x + width;
  const bottom = y + height;
  const id = String(handleId || "");
  if (id.includes("e")) width = Number(point.x) - x;
  if (id.includes("w")) {
    x = Number(point.x);
    width = right - x;
  }
  if (id.includes("s")) height = Number(point.y) - y;
  if (id.includes("n")) {
    y = Number(point.y);
    height = bottom - y;
  }
  if (width < 0) {
    x += width;
    width = -width;
  }
  if (height < 0) {
    y += height;
    height = -height;
  }
  return {
    ...shape,
    x,
    y,
    width: Math.max(minIn, width),
    height: Math.max(minIn, height),
  };
}

export function moveLineEnd(shape, which, point) {
  if (which === "p1") return { ...shape, x1: point.x, y1: point.y };
  return { ...shape, x2: point.x, y2: point.y };
}

export function movePolyVertex(shape, index, point) {
  const points = (shape.points || []).map((vertex, vertexIndex) =>
    vertexIndex === index ? { x: point.x, y: point.y } : { ...vertex },
  );
  // Buildings keep doors/windows at the same relative spot on their walls.
  if (isBuildingShape(shape)) return withBuildingPoints(shape, points);
  // Hand-editing a vertex of an attached deck/bed releases it from the wall (documented rule).
  if (shape.attach) {
    const { attach, ...rest } = shape;
    void attach;
    return { ...rest, points };
  }
  return { ...shape, points };
}

export function setShapeSize(shape, widthIn, heightIn) {
  const width = Math.max(1, Number(widthIn) || 0);
  const height = Math.max(1, Number(heightIn) || 0);
  if (shape.type === "rect") {
    return { ...shape, width, height };
  }
  if (shape.type === "poly" && Array.isArray(shape.points) && shape.points.length >= 3) {
    const box = shapeBounds(shape);
    const sx = width / (box.width || 1);
    const sy = height / (box.height || 1);
    return {
      ...shape,
      points: shape.points.map((point) => ({
        x: box.x + (Number(point.x) - box.x) * sx,
        y: box.y + (Number(point.y) - box.y) * sy,
      })),
    };
  }
  return shape;
}

export function shapeHandles(shape) {
  if (!shape) return [];
  if (
    (shape.type === "line" || shape.type === "wall" || shape.type === "dimension" || shape.type === "measure") &&
    shape.x1 != null
  ) {
    return [
      { id: "p1", x: Number(shape.x1), y: Number(shape.y1) },
      { id: "p2", x: Number(shape.x2), y: Number(shape.y2) },
    ];
  }
  if (
    (shape.type === "poly" || shape.type === "drainage") &&
    Array.isArray(shape.points)
  ) {
    return shape.points.map((point, index) => ({
      id: `v${index}`,
      index,
      x: Number(point.x),
      y: Number(point.y),
    }));
  }
  if (shape.type === "rect" && !Number(shape.rotation || 0)) {
    const x = Number(shape.x || 0);
    const y = Number(shape.y || 0);
    const width = Number(shape.width || 0);
    const height = Number(shape.height || 0);
    return [
      { id: "nw", x, y },
      { id: "ne", x: x + width, y },
      { id: "se", x: x + width, y: y + height },
      { id: "sw", x, y: y + height },
    ];
  }
  return [];
}

export function hitHandle(handles = [], point, slop = 8) {
  let best = null;
  let bestDist = Number(slop);
  for (const handle of handles) {
    const dist = Math.hypot(Number(handle.x) - Number(point.x), Number(handle.y) - Number(point.y));
    if (dist <= bestDist) {
      best = handle;
      bestDist = dist;
    }
  }
  return best;
}

export function ownedDimensionsForRect(rect) {
  const gap = 18;
  const x = Number(rect.x || 0);
  const y = Number(rect.y || 0);
  const width = Number(rect.width || 0);
  const height = Number(rect.height || 0);
  return [
    {
      id: `dimw-${rect.id}`,
      type: "dimension",
      layerId: "layer-dims",
      ownerId: rect.id,
      role: "width",
      x1: x,
      y1: y - gap,
      x2: x + width,
      y2: y - gap,
      label: "",
      stroke: "#fbbf24",
      fill: "none",
    },
    {
      id: `dimh-${rect.id}`,
      type: "dimension",
      layerId: "layer-dims",
      ownerId: rect.id,
      role: "height",
      x1: x - gap,
      y1: y,
      x2: x - gap,
      y2: y + height,
      label: "",
      stroke: "#fbbf24",
      fill: "none",
    },
  ];
}

export function withSyncedDimensions(geometry, rectId) {
  const layers = geometry.layers || [];
  const rect = layers.flatMap((layer) => layer.shapes || []).find((shape) => shape.id === rectId);
  if (!rect || rect.type !== "rect" || Number(rect.rotation || 0)) return geometry;
  if (hardscapeGroupIdOf(rect)) return withSyncedHardscapeDimensions(geometry, hardscapeGroupIdOf(rect));
  const dims = ownedDimensionsForRect(rect);
  const have = new Set(layers.flatMap((layer) => (layer.shapes || []).map((shape) => shape.id)));
  return {
    ...geometry,
    layers: layers.map((layer) => {
      let shapes = (layer.shapes || []).map((shape) => {
        const next = dims.find((dim) => dim.id === shape.id);
        return next ? { ...shape, ...next, label: "" } : shape;
      });
      if (layer.id === "layer-dims") {
        for (const dim of dims) {
          if (!have.has(dim.id)) shapes = [...shapes, dim];
        }
      }
      return { ...layer, shapes };
    }),
  };
}

export function withSyncedHardscapeDimensions(geometry, groupId) {
  const members = hardscapeMembers(geometry, groupId);
  if (!members.length) return geometry;
  const outer = hardscapeOuterRect(members);
  const dims = ownedOuterDimensions(groupId, outer);
  const have = new Set(listAllShapes(geometry).map((shape) => shape.id));
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => {
      let shapes = (layer.shapes || []).map((shape) => {
        const next = dims.find((dim) => dim.id === shape.id);
        return next ? { ...shape, ...next, label: "" } : shape;
      });
      if (layer.id === "layer-dims") {
        for (const dim of dims) {
          if (!have.has(dim.id)) shapes = [...shapes, dim];
        }
      }
      return { ...layer, shapes };
    }),
  };
}

function replaceHardscapeMembers(geometry, groupId, nextMembers) {
  const byId = new Map(nextMembers.map((shape) => [shape.id, shape]));
  return {
    ...geometry,
    layers: (geometry.layers || []).map((layer) => ({
      ...layer,
      shapes: (layer.shapes || []).map((shape) => byId.get(shape.id) || shape),
    })),
  };
}

/** Resize a bordered patio as one outer box; regenerates field, soldier strips, dims, walkways. */
export function setHardscapeOuterSize(geometry, groupId, widthIn, heightIn, { anchor = "nw" } = {}) {
  const members = hardscapeMembers(geometry, groupId);
  if (!members.length) return geometry;
  const current = hardscapeOuterRect(members);
  const width = Math.max(current.borderIn * 2 + 12, Number(widthIn) || 0);
  const height = Math.max(current.borderIn * 2 + 12, Number(heightIn) || 0);
  let x = current.x;
  let y = current.y;
  if (anchor === "center") {
    x = current.x + (current.width - width) / 2;
    y = current.y + (current.height - height) / 2;
  }
  const laid = applyBorderedLayout(members, { x, y, width, height }, current.borderIn);
  let next = replaceHardscapeMembers(geometry, groupId, laid.members);
  next = withSyncedHardscapeDimensions(next, groupId);
  return reattachWalkwaysToGroup(next, groupId);
}

/**
 * After a corner drag on any hardscape group member, rebuild strips from the new outer box.
 * Field edits expand/shrink the outer by borderIn; border edits resize the outer directly.
 */
export function syncHardscapeAfterRectEdit(geometry, shapeId, editedShape) {
  const seed = listAllShapes(geometry).find((shape) => shape.id === shapeId) || editedShape;
  const groupId = hardscapeGroupIdOf(seed);
  if (!groupId || !editedShape || editedShape.type !== "rect") {
    return editedShape?.type === "rect" ? withSyncedDimensions(geometry, shapeId) : geometry;
  }
  const members = hardscapeMembers(geometry, groupId);
  const field = hardscapeField(members);
  const borderIn = Number(field?.borderIn || seed.borderIn || 8);
  const role = editedShape.hardscapeRole || seed.hardscapeRole || "";
  let outer;
  if (role === "field" || (!role && editedShape.id === field?.id)) {
    outer = {
      x: Number(editedShape.x) - borderIn,
      y: Number(editedShape.y) - borderIn,
      width: Number(editedShape.width) + borderIn * 2,
      height: Number(editedShape.height) + borderIn * 2,
    };
  } else {
    const before = hardscapeOuterRect(members);
    // Map the edited strip/field rect back onto the shared outer box via union with siblings.
    const tentative = members.map((shape) => (shape.id === shapeId ? editedShape : shape));
    outer = hardscapeOuterRect(tentative);
    // Prefer direct outer resize when a border strip corner moved the shared edge.
    if (role === "border-n" || role === "border-s" || role === "border-w" || role === "border-e") {
      const box = {
        x: Number(editedShape.x || 0),
        y: Number(editedShape.y || 0),
        width: Number(editedShape.width || 0),
        height: Number(editedShape.height || 0),
      };
      if (role === "border-n") {
        const bottom = before.y + before.height;
        outer = {
          x: box.x,
          y: box.y,
          width: box.width,
          height: Math.max(borderIn * 2 + 12, bottom - box.y),
        };
      } else if (role === "border-s") {
        outer = {
          x: box.x,
          y: before.y,
          width: box.width,
          height: Math.max(borderIn * 2 + 12, box.y + box.height - before.y),
        };
      } else if (role === "border-w") {
        const right = before.x + before.width;
        outer = {
          x: box.x,
          y: before.y,
          width: Math.max(borderIn * 2 + 12, right - box.x),
          height: before.height,
        };
      } else if (role === "border-e") {
        outer = {
          x: before.x,
          y: before.y,
          width: Math.max(borderIn * 2 + 12, box.x + box.width - before.x),
          height: before.height,
        };
      }
    }
  }
  const laid = applyBorderedLayout(members, outer, borderIn);
  let next = replaceHardscapeMembers(geometry, groupId, laid.members);
  next = withSyncedHardscapeDimensions(next, groupId);
  return reattachWalkwaysToGroup(next, groupId);
}

/** Exact feet/inches on a hardscape member applies to the outer patio box. */
export function applySizeToShape(geometry, shapeId, widthIn, heightIn) {
  const shape = listAllShapes(geometry).find((item) => item.id === shapeId);
  if (!shape) return geometry;
  if (isBuildingShape(shape)) {
    const next = updateShapeById(geometry, shapeId, (item) => resizeBuildingBox(item, widthIn, heightIn));
    return resyncBuildingAttachments(next, shapeId);
  }
  if (shape.attach?.buildingId) return setAttachedSize(geometry, shapeId, widthIn, heightIn);
  const groupId = hardscapeGroupIdOf(shape);
  if (groupId) return setHardscapeOuterSize(geometry, groupId, widthIn, heightIn);
  let next = updateShapeById(geometry, shapeId, (item) => setShapeSize(item, widthIn, heightIn));
  const updated = listAllShapes(next).find((item) => item.id === shapeId);
  if (updated?.type === "rect") next = withSyncedDimensions(next, shapeId);
  return next;
}

/** Inspector metrics: outer patio size when the selection is part of a bordered assembly. */
export function inspectorSizeForShape(geometry, shape) {
  if (!shape) return null;
  const groupId = hardscapeGroupIdOf(shape);
  if (groupId) {
    const outer = hardscapeOuterRect(hardscapeMembers(geometry, groupId));
    return {
      widthIn: outer.width,
      heightIn: outer.height,
      areaSqIn: outer.width * outer.height,
      areaSqFt: (outer.width * outer.height) / 144,
      bordered: true,
      borderIn: outer.borderIn,
      hardscapeGroupId: groupId,
    };
  }
  const metrics = measureShape(shape);
  return { ...metrics, bordered: false };
}

function angleDelta(from, to) {
  const turn = Math.PI * 2;
  let delta = to - from;
  delta = ((delta % turn) + turn) % turn;
  return delta;
}

function sweepContains(angle, start, sweep) {
  const along = angleDelta(start, angle);
  const span = Math.abs(sweep);
  if (sweep >= 0) return along <= span + 1e-4 || along >= Math.PI * 2 - 1e-4;
  return angleDelta(angle, start) <= span + 1e-4;
}

export function circleFromThreePoints(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const r = Math.hypot(a.x - cx, a.y - cy);
  if (!(r > 0)) return null;
  return { cx, cy, r };
}

/** Circular arc from start to end that passes through the bulge point. */
export function arcFromThreePoints(start, end, bulge) {
  const circle = circleFromThreePoints(start, end, bulge);
  if (!circle) return null;
  const startAngle = Math.atan2(start.y - circle.cy, start.x - circle.cx);
  const endAngle = Math.atan2(end.y - circle.cy, end.x - circle.cx);
  const midAngle = Math.atan2(bulge.y - circle.cy, bulge.x - circle.cx);
  let sweep = endAngle - startAngle;
  while (sweep <= -Math.PI) sweep += Math.PI * 2;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  if (!sweepContains(midAngle, startAngle, sweep)) {
    sweep = sweep > 0 ? sweep - Math.PI * 2 : sweep + Math.PI * 2;
  }
  return { ...circle, startAngle, sweep };
}

export function setReferenceWidth(geometry, widthIn) {
  const reference = geometry?.reference;
  if (!reference) return geometry;
  const nextWidth = Math.max(12, Number(widthIn) || 0);
  const aspect = Number(reference.heightIn || nextWidth) / Number(reference.widthIn || nextWidth);
  return {
    ...geometry,
    reference: {
      ...reference,
      widthIn: nextWidth,
      heightIn: Math.max(12, nextWidth * (Number.isFinite(aspect) && aspect > 0 ? aspect : 1)),
    },
  };
}

export function persistableGeometry(geometry = {}) {
  const site = geometry.site
    ? {
        ...geometry.site,
        imageUrl: String(geometry.site.imageUrl || "").startsWith("data:image/")
          ? geometry.site.imageUrl
          : "",
      }
    : null;
  return normalizeGeometry({ ...geometry, site });
}
