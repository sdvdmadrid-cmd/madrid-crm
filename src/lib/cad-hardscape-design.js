/**
 * Hardscape design helpers (patio field + soldier border, walk, fire pit).
 * FieldBase workflow inspired by contractor outdoor design — not a clone of Uvision.
 */

import { createDimension, polygonArea, shapeBounds } from "./cad-geometry.js";
import { getCadProduct, productSnapshot } from "./cad-product-library.js";
import { buildingWalls as derivedBuildingWalls, isBuildingShape } from "./cad-building.js";

function dimPair(x, y, width, height, labelW, labelH) {
  return [
    createDimension({
      x1: x,
      y1: y - 18,
      x2: x + width,
      y2: y - 18,
      label: labelW,
    }),
    createDimension({
      x1: x - 18,
      y1: y,
      x2: x - 18,
      y2: y + height,
      label: labelH,
    }),
  ];
}

export const PAVER_PATTERNS = [
  { id: "running", label: "Running bond" },
  { id: "herringbone", label: "Herringbone 45°" },
  { id: "soldier", label: "Soldier course" },
  { id: "ashlar", label: "Ashlar" },
  { id: "modular", label: "Modular" },
  { id: "basketweave", label: "Basketweave" },
];

export const HARDSCAPE_ROLES = Object.freeze({
  FIELD: "field",
  BORDER_N: "border-n",
  BORDER_S: "border-s",
  BORDER_W: "border-w",
  BORDER_E: "border-e",
});

function nid(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function paint(product, fallbackLabel) {
  if (!product) {
    return { label: fallbackLabel, stroke: "#2dd4bf" };
  }
  return {
    ...productSnapshot(product),
    label: product.name,
    stroke: product.color,
    fill: `${product.color}59`,
  };
}

/** Outer patio box with soldier thickness. Width/height are overall (field + borders). */
export function borderedPatioLayout(x, y, widthIn, heightIn, borderIn = 8) {
  const b = Math.max(4, Number(borderIn) || 8);
  const width = Math.max(b * 2 + 12, Number(widthIn) || 0);
  const height = Math.max(b * 2 + 12, Number(heightIn) || 0);
  const innerW = Math.max(12, width - b * 2);
  const innerH = Math.max(12, height - b * 2);
  return {
    borderIn: b,
    outer: { x: Number(x) || 0, y: Number(y) || 0, width, height },
    field: {
      x: Number(x) + b,
      y: Number(y) + b,
      width: innerW,
      height: innerH,
    },
    strips: {
      [HARDSCAPE_ROLES.BORDER_N]: { x: Number(x), y: Number(y), width, height: b },
      [HARDSCAPE_ROLES.BORDER_S]: { x: Number(x), y: Number(y) + height - b, width, height: b },
      [HARDSCAPE_ROLES.BORDER_W]: { x: Number(x), y: Number(y) + b, width: b, height: innerH },
      [HARDSCAPE_ROLES.BORDER_E]: {
        x: Number(x) + width - b,
        y: Number(y) + b,
        width: b,
        height: innerH,
      },
    },
  };
}

export function ownedOuterDimensions(ownerId, outer) {
  const gap = 18;
  const x = Number(outer.x || 0);
  const y = Number(outer.y || 0);
  const width = Number(outer.width || 0);
  const height = Number(outer.height || 0);
  return [
    {
      id: `dimw-${ownerId}`,
      type: "dimension",
      layerId: "layer-dims",
      ownerId,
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
      id: `dimh-${ownerId}`,
      type: "dimension",
      layerId: "layer-dims",
      ownerId,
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

/** Perimeter linear feet of the soldier course (outer rectangle). */
export function soldierBorderLf(outer) {
  const width = Number(outer?.width || 0);
  const height = Number(outer?.height || 0);
  return (2 * (width + height)) / 12;
}

export function createBorderedPatio({
  x = 48,
  y = 48,
  widthIn = 192,
  heightIn = 192,
  borderIn = 8,
  fieldProductId = "cad-unilock-beacon-hill-alpine-grey",
  borderProductId = "cad-unilock-copthorne-burnt-clay",
  pattern = "herringbone",
  hardscapeGroupId = "",
  attachedToGroupId = "",
  attachEdge = "",
} = {}) {
  const fieldProduct = getCadProduct(fieldProductId);
  const borderProduct = getCadProduct(borderProductId);
  const groupId = hardscapeGroupId || nid("hg");
  const layout = borderedPatioLayout(x, y, widthIn, heightIn, borderIn);
  const attachMeta = attachedToGroupId
    ? { attachedToGroupId, attachEdge: attachEdge || "s" }
    : {};

  const field = {
    id: nid("field"),
    type: "rect",
    layerId: "layer-hardscape",
    ...layout.field,
    ...paint(fieldProduct, "Patio field"),
    pattern,
    hardscapeGroupId: groupId,
    hardscapeRole: HARDSCAPE_ROLES.FIELD,
    borderIn: layout.borderIn,
    ...attachMeta,
  };

  const strips = Object.entries(layout.strips).map(([role, box]) => ({
    id: nid(role),
    type: "rect",
    layerId: "layer-hardscape",
    ...box,
    ...paint(borderProduct, "Soldier border"),
    pattern: "soldier",
    hardscapeGroupId: groupId,
    hardscapeRole: role,
    borderIn: layout.borderIn,
    ...attachMeta,
  }));

  return {
    hardscapeGroupId: groupId,
    hardscape: [field, ...strips],
    dimensions: ownedOuterDimensions(groupId, layout.outer),
    outer: layout.outer,
    borderIn: layout.borderIn,
  };
}

export function listAllShapes(geometry = {}) {
  return (geometry.layers || []).flatMap((layer) =>
    Array.isArray(layer.shapes) ? layer.shapes : [],
  );
}

export function hardscapeGroupIdOf(shape) {
  return shape?.hardscapeGroupId ? String(shape.hardscapeGroupId) : "";
}

export function hardscapeMembers(geometry, groupId) {
  const id = String(groupId || "");
  if (!id) return [];
  return listAllShapes(geometry).filter((shape) => shape.hardscapeGroupId === id);
}

export function hardscapeField(members = []) {
  return members.find((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.FIELD) || null;
}

/** Outer bounds for a bordered patio group (field + soldier thickness). */
export function hardscapeOuterRect(members = []) {
  const field = hardscapeField(members);
  const b = Math.max(
    4,
    Number(field?.borderIn) ||
      Number(members.find((shape) => String(shape.hardscapeRole || "").startsWith("border"))?.borderIn) ||
      Number(members.find((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.BORDER_N)?.height) ||
      8,
  );
  if (field && field.type === "rect" && !Number(field.rotation || 0)) {
    return {
      x: Number(field.x) - b,
      y: Number(field.y) - b,
      width: Number(field.width) + b * 2,
      height: Number(field.height) + b * 2,
      borderIn: b,
    };
  }
  const north = members.find((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.BORDER_N);
  const south = members.find((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.BORDER_S);
  if (north && south) {
    return {
      x: Number(north.x || 0),
      y: Number(north.y || 0),
      width: Number(north.width || 0),
      height: Number(south.y || 0) + Number(south.height || 0) - Number(north.y || 0),
      borderIn: b,
    };
  }
  if (!members.length) return { x: 0, y: 0, width: 0, height: 0, borderIn: b };
  const boxes = members.map((shape) => shapeBounds(shape));
  const minX = Math.min(...boxes.map((box) => box.x));
  const minY = Math.min(...boxes.map((box) => box.y));
  const maxX = Math.max(...boxes.map((box) => box.x + box.width));
  const maxY = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY, borderIn: b };
}

/** Apply layout boxes onto existing field/border templates (keeps ids/products/hatch). */
export function applyBorderedLayout(members, outer, borderIn) {
  const layout = borderedPatioLayout(outer.x, outer.y, outer.width, outer.height, borderIn);
  const byRole = new Map(members.map((shape) => [shape.hardscapeRole, shape]));
  const next = [];
  const fieldTemplate = byRole.get(HARDSCAPE_ROLES.FIELD) || members[0];
  if (fieldTemplate) {
    next.push({
      ...fieldTemplate,
      type: "rect",
      ...layout.field,
      hardscapeRole: HARDSCAPE_ROLES.FIELD,
      hardscapeGroupId: fieldTemplate.hardscapeGroupId || members[0]?.hardscapeGroupId,
      borderIn: layout.borderIn,
      rotation: 0,
    });
  }
  for (const role of [
    HARDSCAPE_ROLES.BORDER_N,
    HARDSCAPE_ROLES.BORDER_S,
    HARDSCAPE_ROLES.BORDER_W,
    HARDSCAPE_ROLES.BORDER_E,
  ]) {
    const template = byRole.get(role);
    if (!template) continue;
    next.push({
      ...template,
      type: "rect",
      ...layout.strips[role],
      hardscapeRole: role,
      hardscapeGroupId: template.hardscapeGroupId || fieldTemplate?.hardscapeGroupId,
      borderIn: layout.borderIn,
      pattern: template.pattern || "soldier",
      rotation: 0,
    });
  }
  return { members: next, outer: layout.outer, borderIn: layout.borderIn };
}

export function shapeAnchorBox(shape, geometry) {
  if (!shape) return { x: 0, y: 0, width: 0, height: 0 };
  const groupId = hardscapeGroupIdOf(shape);
  if (groupId && geometry) {
    const members = hardscapeMembers(geometry, groupId);
    if (members.length) {
      const outer = hardscapeOuterRect(members);
      return { x: outer.x, y: outer.y, width: outer.width, height: outer.height };
    }
  }
  if (shape.type === "rect" && !Number(shape.rotation || 0)) {
    return {
      x: Number(shape.x || 0),
      y: Number(shape.y || 0),
      width: Number(shape.width || 0),
      height: Number(shape.height || 0),
    };
  }
  return shapeBounds(shape);
}

/** Walkway whose top edge sits on the bottom edge of a patio or polygon. */
export function createConnectedWalkway(shape, { lengthIn = 144, widthIn = 48, geometry } = {}) {
  const box = shapeAnchorBox(shape, geometry);
  const walkW = Math.max(12, Number(widthIn) || 48);
  const walkL = Math.max(12, Number(lengthIn) || 144);
  const attachTo = hardscapeGroupIdOf(shape) || shape?.id || "";
  return createWalkway({
    x: box.x + Math.max(0, (box.width - walkW) / 2),
    y: box.y + box.height,
    lengthIn: walkW,
    widthIn: walkL,
    attachedToGroupId: attachTo,
    attachEdge: "s",
  });
}

export function createWalkway({
  x = 48,
  y = 48,
  lengthIn = 240,
  widthIn = 48,
  borderIn = 4,
  fieldProductId = "cad-unilock-series3000-natural",
  borderProductId = "cad-unilock-copthorne-burnt-clay",
  pattern = "running",
  attachedToGroupId = "",
  attachEdge = "",
  hardscapeGroupId = "",
} = {}) {
  return createBorderedPatio({
    x,
    y,
    widthIn: lengthIn,
    heightIn: widthIn,
    borderIn,
    fieldProductId,
    borderProductId,
    pattern,
    attachedToGroupId,
    attachEdge,
    hardscapeGroupId,
  });
}

/** Keep walkways that declare attachEdge=s seated on the patio south edge after resize. */
export function reattachWalkwaysToGroup(geometry, patioGroupId) {
  const patioId = String(patioGroupId || "");
  if (!patioId) return geometry;
  const patioMembers = hardscapeMembers(geometry, patioId);
  if (!patioMembers.length) return geometry;
  const patioOuter = hardscapeOuterRect(patioMembers);
  const walkGroupIds = [
    ...new Set(
      listAllShapes(geometry)
        .filter((shape) => shape.attachedToGroupId === patioId && shape.hardscapeGroupId && shape.hardscapeGroupId !== patioId)
        .map((shape) => shape.hardscapeGroupId),
    ),
  ];
  let next = geometry;
  for (const walkId of walkGroupIds) {
    const walkMembers = hardscapeMembers(next, walkId);
    if (!walkMembers.length) continue;
    const walkOuter = hardscapeOuterRect(walkMembers);
    const edge = walkMembers.find((shape) => shape.attachEdge)?.attachEdge || "s";
    let x = walkOuter.x;
    let y = walkOuter.y;
    if (edge === "s") {
      x = patioOuter.x + Math.max(0, (patioOuter.width - walkOuter.width) / 2);
      y = patioOuter.y + patioOuter.height;
    } else if (edge === "n") {
      x = patioOuter.x + Math.max(0, (patioOuter.width - walkOuter.width) / 2);
      y = patioOuter.y - walkOuter.height;
    } else if (edge === "e") {
      x = patioOuter.x + patioOuter.width;
      y = patioOuter.y + Math.max(0, (patioOuter.height - walkOuter.height) / 2);
    } else if (edge === "w") {
      x = patioOuter.x - walkOuter.width;
      y = patioOuter.y + Math.max(0, (patioOuter.height - walkOuter.height) / 2);
    }
    const laid = applyBorderedLayout(walkMembers, { x, y, width: walkOuter.width, height: walkOuter.height }, walkOuter.borderIn);
    const byId = new Map(laid.members.map((shape) => [shape.id, shape]));
    const dims = ownedOuterDimensions(walkId, laid.outer);
    next = {
      ...next,
      layers: (next.layers || []).map((layer) => {
        let shapes = (layer.shapes || []).map((shape) => byId.get(shape.id) || shape);
        if (layer.id === "layer-dims") {
          const have = new Set(shapes.map((shape) => shape.id));
          shapes = shapes.map((shape) => {
            const dim = dims.find((item) => item.id === shape.id);
            return dim ? { ...shape, ...dim, label: "" } : shape;
          });
          for (const dim of dims) {
            if (!have.has(dim.id)) shapes = [...shapes, dim];
          }
        }
        return { ...layer, shapes };
      }),
    };
  }
  return next;
}

export function createFirePitRing({
  cx = 180,
  cy = 180,
  pitR = 24,
  bandIn = 18,
  pitProductId = "cad-feat-firepit",
  bandProductId = "cad-unilock-brussels-granite",
} = {}) {
  const bandProduct = getCadProduct(bandProductId);
  const pitProduct = getCadProduct(pitProductId);
  return {
    hardscape: [
      {
        id: nid("band"),
        type: "circle",
        layerId: "layer-hardscape",
        cx,
        cy,
        r: pitR + bandIn,
        pattern: "running",
        ...paint(bandProduct, "Fire pit band"),
      },
    ],
    features: [
      {
        id: nid("pit"),
        type: "block",
        layerId: "layer-site",
        x: cx,
        y: cy,
        r: pitR,
        symbol: "fire",
        ...paint(pitProduct, "Fire pit"),
        productKind: "point",
      },
    ],
  };
}

export function createHouseFootprint({
  x = 96,
  y = 96,
  widthIn = 384,
  heightIn = 288,
  wallIn = 8,
} = {}) {
  const width = Number(widthIn);
  const height = Number(heightIn);
  const t = Number(wallIn);
  const floor = {
    id: nid("bldg"),
    type: "rect",
    layerId: "layer-site",
    x,
    y,
    width,
    height,
    label: "Building",
    fill: "rgba(148,163,184,0.28)",
    stroke: "#94a3b8",
  };
  const walls = [
    { x1: x, y1: y, x2: x + width, y2: y },
    { x1: x + width, y1: y, x2: x + width, y2: y + height },
    { x1: x + width, y1: y + height, x2: x, y2: y + height },
    { x1: x, y1: y + height, x2: x, y2: y },
  ].map((seg) => ({
    id: nid("bwall"),
    type: "wall",
    layerId: "layer-walls",
    ...seg,
    thickness: t,
    label: "Building wall",
    stroke: "#94a3b8",
  }));
  return {
    siteShapes: [floor],
    walls,
    dimensions: dimPair(x, y, width, height, `${Math.round(width / 12)} ft`, `${Math.round(height / 12)} ft`),
  };
}

function centroidOf(points = []) {
  const n = points.length || 1;
  return {
    x: points.reduce((sum, p) => sum + Number(p.x || 0), 0) / n,
    y: points.reduce((sum, p) => sum + Number(p.y || 0), 0) / n,
  };
}

function wallNormalOut(seg, inward) {
  const dx = Number(seg.x2) - Number(seg.x1);
  const dy = Number(seg.y2) - Number(seg.y1);
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  const mx = (Number(seg.x1) + Number(seg.x2)) / 2;
  const my = (Number(seg.y1) + Number(seg.y2)) / 2;
  if ((inward.x - mx) * nx + (inward.y - my) * ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  return { nx, ny, len };
}

export function createHouseFromCorners(points = [], { wallIn = 8 } = {}) {
  const verts = (Array.isArray(points) ? points : []).map((p) => ({ x: Number(p.x), y: Number(p.y) }));
  if (verts.length < 3) return { siteShapes: [], walls: [], dimensions: [] };
  const floor = {
    id: nid("bldg"),
    type: "poly",
    layerId: "layer-site",
    points: verts,
    closed: true,
    label: "Building",
    fill: "rgba(15,23,42,0.14)",
    stroke: "#e2e8f0",
  };
  const walls = verts.map((a, i) => {
    const b = verts[(i + 1) % verts.length];
    return {
      id: nid("bwall"),
      type: "wall",
      layerId: "layer-walls",
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      thickness: Number(wallIn),
      label: "Building wall",
      stroke: "#94a3b8",
    };
  });
  const ranked = [...walls].sort(
    (a, b) => Math.hypot(b.x2 - b.x1, b.y2 - b.y1) - Math.hypot(a.x2 - a.x1, a.y2 - a.y1),
  );
  const dimensions = ranked.slice(0, 2).map((wall) =>
    createDimension({
      x1: wall.x1,
      y1: wall.y1,
      x2: wall.x2,
      y2: wall.y2,
      label: `${Math.round(Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) / 12)} ft`,
    }),
  );
  return { siteShapes: [floor], walls, dimensions, areaSqIn: polygonArea(verts) };
}

/** True when wall is nearly axis-aligned (Phase 2 bordered patio feasible). */
export function isAxisAlignedWall(wall, toleranceDeg = 8) {
  if (!wall) return false;
  const dx = Number(wall.x2) - Number(wall.x1);
  const dy = Number(wall.y2) - Number(wall.y1);
  const len = Math.hypot(dx, dy);
  if (!(len > 1)) return false;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snapped = ((angle % 90) + 90) % 90;
  return snapped <= toleranceDeg || snapped >= 90 - toleranceDeg;
}

/**
 * Axis-aligned wall-hug → full soldier-strip bordered patio (createBorderedPatio).
 * Falls back to legacy poly+line when the wall is rotated.
 */
export function createPatioFromWall({
  wall,
  depthIn = 144,
  widthIn = 0,
  borderIn = 8,
  fieldProductId = "cad-unilock-beacon-hill-alpine-grey",
  borderProductId = "cad-unilock-copthorne-burnt-clay",
  pattern = "herringbone",
  inwardPoint,
  hardscapeGroupId = "",
} = {}) {
  if (!wall) return { hardscape: [], dimensions: [] };
  const inward = inwardPoint || { x: (Number(wall.x1) + Number(wall.x2)) / 2, y: (Number(wall.y1) + Number(wall.y2)) / 2 };
  const { nx, ny, len } = wallNormalOut(wall, inward);
  const depth = Math.max(24, Number(depthIn || 144));
  const ax = Number(wall.x1);
  const ay = Number(wall.y1);
  const bx = Number(wall.x2);
  const by = Number(wall.y2);
  const ux = (bx - ax) / (len || 1);
  const uy = (by - ay) / (len || 1);
  const span = Number(widthIn) > 24 ? Math.min(len, Number(widthIn)) : len;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const half = span / 2;
  const a = { x: mx - ux * half, y: my - uy * half };
  const b = { x: mx + ux * half, y: my + uy * half };
  const c = { x: b.x + nx * depth, y: b.y + ny * depth };
  const d = { x: a.x + nx * depth, y: a.y + ny * depth };
  const groupId = hardscapeGroupId || nid("hg");

  if (isAxisAlignedWall(wall)) {
    const xs = [a.x, b.x, c.x, d.x];
    const ys = [a.y, b.y, c.y, d.y];
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const width = Math.max(...xs) - x;
    const height = Math.max(...ys) - y;
    const pack = createBorderedPatio({
      x,
      y,
      widthIn: width,
      heightIn: height,
      borderIn,
      fieldProductId,
      borderProductId,
      pattern,
      hardscapeGroupId: groupId,
    });
    return {
      ...pack,
      wallHug: true,
      bordered: true,
      wallId: wall.id || "",
    };
  }

  const fieldProduct = getCadProduct(fieldProductId);
  const borderProduct = getCadProduct(borderProductId);
  const field = {
    id: nid("field"),
    type: "poly",
    layerId: "layer-hardscape",
    points: [a, b, c, d],
    closed: true,
    pattern: pattern || "herringbone",
    ...paint(fieldProduct, "Patio field"),
    hardscapeGroupId: groupId,
    hardscapeRole: HARDSCAPE_ROLES.FIELD,
    borderIn: Math.max(4, Number(borderIn) || 8),
  };
  const border = {
    id: nid("border"),
    type: "line",
    layerId: "layer-hardscape",
    x1: a.x,
    y1: a.y,
    x2: b.x,
    y2: b.y,
    ...paint(borderProduct, "Soldier course"),
    fill: "none",
    productKind: "linear",
    hardscapeGroupId: groupId,
    hardscapeRole: "border",
    borderIn: Math.max(4, Number(borderIn) || 8),
  };
  return {
    hardscapeGroupId: groupId,
    hardscape: [field, border],
    dimensions: [
      createDimension({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        label: `${Math.round(span / 12)} ft`,
      }),
      createDimension({
        x1: b.x,
        y1: b.y,
        x2: c.x,
        y2: c.y,
        label: `${Math.round(depth / 12)} ft`,
      }),
    ],
    wallHug: true,
    bordered: false,
    wallId: wall.id || "",
  };
}

/**
 * Upgrade a legacy wall-hug poly+line group to Phase 2 soldier strips when AABB is feasible.
 * Returns null when the group is already bordered or geometry is not rectangular enough.
 */
export function upgradeWallHugGroupToBordered(geometry = {}, groupId = "", { borderIn = 8 } = {}) {
  const id = String(groupId || "");
  if (!id) return null;
  const members = hardscapeMembers(geometry, id);
  if (!members.length) return null;
  const hasStrips = members.some((shape) =>
    [HARDSCAPE_ROLES.BORDER_N, HARDSCAPE_ROLES.BORDER_S, HARDSCAPE_ROLES.BORDER_W, HARDSCAPE_ROLES.BORDER_E].includes(
      shape.hardscapeRole,
    ),
  );
  if (hasStrips) return null;
  const field = hardscapeField(members);
  if (!field) return null;
  const outer = hardscapeOuterRect(members);
  if (!(outer.width > 24 && outer.height > 24)) return null;
  const aspect = Math.max(outer.width, outer.height) / Math.min(outer.width, outer.height);
  if (aspect > 8) return null;
  const b = Math.max(4, Number(borderIn) || Number(field.borderIn) || 8);
  const pack = createBorderedPatio({
    x: outer.x,
    y: outer.y,
    widthIn: outer.width,
    heightIn: outer.height,
    borderIn: b,
    fieldProductId: field.productId,
    borderProductId:
      members.find((shape) => String(shape.hardscapeRole || "").startsWith("border"))?.productId ||
      "cad-unilock-copthorne-burnt-clay",
    pattern: field.pattern || "herringbone",
    hardscapeGroupId: id,
  });
  const memberIds = new Set(members.map((shape) => shape.id));
  const dimIds = new Set(
    listAllShapes(geometry)
      .filter((shape) => shape.type === "dimension" && shape.ownerId === id)
      .map((shape) => shape.id),
  );
  const layers = (geometry.layers || []).map((layer) => {
    const kept = (layer.shapes || []).filter((shape) => !memberIds.has(shape.id) && !dimIds.has(shape.id));
    if (layer.id === "layer-hardscape") {
      return { ...layer, shapes: [...kept, ...pack.hardscape] };
    }
    if (layer.id === "layer-dims") {
      return { ...layer, shapes: [...kept, ...(pack.dimensions || [])] };
    }
    return { ...layer, shapes: kept };
  });
  return { ...geometry, layers };
}

export function buildingWalls(geometry = {}) {
  const shapes = (geometry.layers || []).flatMap((layer) => layer.shapes || []);
  const k = geometry.unitSystem === "metric" ? 25.4 : 1;
  const legacy = shapes.filter(
    (shape) => shape.type === "wall" && String(shape.label || "").toLowerCase().includes("building"),
  );
  // Walls derived from `kind: "building"` footprints (houses first so the back-yard picker prefers them).
  const buildings = shapes
    .filter(isBuildingShape)
    .sort((a, b) => Number(b.buildingType === "house") - Number(a.buildingType === "house"));
  return [...buildings.flatMap((building) => derivedBuildingWalls(building, k)), ...legacy];
}

export function pickBackYardWall(geometry = {}) {
  const house = houseCentroid(geometry);
  const walls = buildingWalls(geometry);
  const site = geometry.site || {};
  const minX = Number(site.x || 0);
  const minY = Number(site.y || 0);
  const maxX = minX + Number(site.widthIn || 1e6);
  const maxY = minY + Number(site.heightIn || 1e6);
  let best = null;
  for (const wall of walls) {
    if (!house) break;
    const { nx, ny, len } = wallNormalOut(wall, house);
    const mx = (Number(wall.x1) + Number(wall.x2)) / 2;
    const my = (Number(wall.y1) + Number(wall.y2)) / 2;
    let room = 1e6;
    if (nx > 0.02) room = Math.min(room, (maxX - mx) / nx);
    if (nx < -0.02) room = Math.min(room, (minX - mx) / nx);
    if (ny > 0.02) room = Math.min(room, (maxY - my) / ny);
    if (ny < -0.02) room = Math.min(room, (minY - my) / ny);
    const south = Math.max(0, ny);
    const score = Math.max(24, room) * len * (1 + south);
    if (!best || score > best.score) best = { wall, score };
  }
  return best?.wall || walls[0] || null;
}

export function createBackyardPatio(geometry, options = {}) {
  const wall = pickBackYardWall(geometry);
  if (!wall) return { hardscape: [], dimensions: [] };
  return createPatioFromWall({
    wall,
    depthIn: Number(options.depthIn || 168),
    widthIn: Number(options.widthIn || 0),
    borderIn: Number(options.borderIn || 8),
    pattern: options.pattern || "herringbone",
    inwardPoint: houseCentroid(geometry),
    fieldProductId: options.fieldProductId,
    borderProductId: options.borderProductId,
    hardscapeGroupId: options.hardscapeGroupId,
  });
}

export function patioAnchor(geometry = {}) {
  const patio = (geometry.layers || [])
    .flatMap((layer) => layer.shapes || [])
    .find((shape) => shape.closed && (shape.label || "").toLowerCase().includes("patio"));
  if (patio?.points?.length) return centroidOf(patio.points);
  const house = houseCentroid(geometry);
  const wall = pickBackYardWall(geometry);
  if (house && wall) {
    const { nx, ny } = wallNormalOut(wall, house);
    const mx = (Number(wall.x1) + Number(wall.x2)) / 2;
    const my = (Number(wall.y1) + Number(wall.y2)) / 2;
    return { x: mx + nx * 84, y: my + ny * 84 };
  }
  return house;
}

export function houseCentroid(geometry = {}) {
  const all = (geometry.layers || []).flatMap((layer) => layer.shapes || []);
  const modern = all.filter(isBuildingShape);
  const pick = modern.find((shape) => shape.buildingType === "house") || modern[0];
  if (pick) return centroidOf(pick.points);
  const building = all.find((shape) => shape.label === "Building");
  if (!building) return null;
  if (building.type === "rect") {
    return { x: building.x + building.width / 2, y: building.y + building.height / 2 };
  }
  if (building.points?.length) return centroidOf(building.points);
  return null;
}

const AREA_CATS = new Set(["pavers", "brick", "decks", "stone", "turf", "mulch"]);

export function fieldProductOptions(products = []) {
  const seen = new Set();
  const out = [];
  const ranked = [...products].sort((a, b) => Number(Boolean(b.brand)) - Number(Boolean(a.brand)));
  for (const item of ranked) {
    if (item.kind !== "area" || !AREA_CATS.has(item.category)) continue;
    const key = `${item.brand || "generic"}|${item.series || item.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= 32) break;
  }
  return out;
}

export function borderProductOptions(products = []) {
  return fieldProductOptions(products).filter((item) => item.category === "pavers" || item.category === "brick");
}

export function unilockFieldOptions() {
  return fieldProductOptions(
    [
      "cad-unilock-beacon-hill-alpine-grey",
      "cad-unilock-beacon-hill-sierra",
      "cad-unilock-umbriano-winter-marvel",
      "cad-unilock-ilcampo-slate",
      "cad-unilock-brussels-limestone",
      "cad-unilock-series3000-natural",
    ]
      .map((id) => getCadProduct(id))
      .filter(Boolean),
  );
}

export function unilockBorderOptions() {
  return borderProductOptions(
    [
      "cad-unilock-copthorne-burnt-clay",
      "cad-unilock-copthorne-autumn",
      "cad-unilock-series3000-charcoal",
      "cad-unilock-brussels-granite",
    ]
      .map((id) => getCadProduct(id))
      .filter(Boolean),
  );
}
