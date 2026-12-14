/**
 * Hardscape installation assembly takeoffs (Phase 4).
 *
 * UNIT CONVENTIONS
 * ----------------
 * Model coordinates: inches (imperial) or mm (metric) — same as cad-geometry.
 * Display / takeoff quantities:
 *   - Areas: sq_ft (imperial) or m2 (metric)
 *   - Linear: lf (imperial) or m (metric)
 *   - Volumes: cy (cubic yards) = area_sq_ft * depth_in / 324
 *   - Bedding sand may also report tons using SAND_TONS_PER_CY (rule of thumb).
 * Geometry polygons are NEVER written into estimates.items — only qty lines.
 */

import { cubicYardsFromArea } from "./cad-product-library.js";
import {
  hardscapeField,
  hardscapeMembers,
  hardscapeOuterRect,
  listAllShapes,
  soldierBorderLf,
} from "./cad-hardscape-design.js";

/** Local area helper — avoid importing cad-geometry (circular with computeTakeoffs). */
function polygonArea(points = []) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += Number(a.x || 0) * Number(b.y || 0) - Number(b.x || 0) * Number(a.y || 0);
  }
  return Math.abs(sum) / 2;
}

function shapeAreaSqIn(shape = {}) {
  if (!shape) return 0;
  if (shape.type === "rect" && !Number(shape.rotation || 0)) {
    return Math.max(0, Number(shape.width || 0) * Number(shape.height || 0));
  }
  if (shape.type === "circle") {
    const r = Number(shape.r || 0);
    return Math.PI * r * r;
  }
  if (Array.isArray(shape.points) && shape.points.length >= 3) {
    return polygonArea(shape.points);
  }
  return 0;
}

/** Damp bedding-sand bulk density rule of thumb (~1.35 ton / cy). */
export const SAND_TONS_PER_CY = 1.35;

export const DEFAULT_ASSEMBLY_PROFILE = Object.freeze({
  excavationDepthIn: 9,
  baseDepthIn: 6,
  sandDepthIn: 1,
  fieldWastePct: 10,
  borderWastePct: 5,
  cutsWastePct: 0,
  edgeRestraint: true,
  sandUnit: "tons",
});

export const CAD_UNIT_CONVENTIONS = Object.freeze({
  model: "inches (imperial) or mm (metric)",
  area: "sq_ft / m2",
  linear: "lf / m",
  volume: "cy = sq_ft * depth_in / 324",
  sandTons: `tons ≈ cy * ${SAND_TONS_PER_CY}`,
});

function clampDepth(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(36, n);
}

function clampPct(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(100, n);
}

/** Normalize assembly settings stored on geometry.meta.assembly. */
export function normalizeAssemblyProfile(input = {}) {
  const src = input && typeof input === "object" ? input : {};
  const sandUnit = src.sandUnit === "cy" ? "cy" : "tons";
  return {
    excavationDepthIn: clampDepth(src.excavationDepthIn, DEFAULT_ASSEMBLY_PROFILE.excavationDepthIn),
    baseDepthIn: clampDepth(src.baseDepthIn, DEFAULT_ASSEMBLY_PROFILE.baseDepthIn),
    sandDepthIn: clampDepth(src.sandDepthIn, DEFAULT_ASSEMBLY_PROFILE.sandDepthIn),
    fieldWastePct: clampPct(src.fieldWastePct, DEFAULT_ASSEMBLY_PROFILE.fieldWastePct),
    borderWastePct: clampPct(src.borderWastePct, DEFAULT_ASSEMBLY_PROFILE.borderWastePct),
    cutsWastePct: clampPct(src.cutsWastePct, DEFAULT_ASSEMBLY_PROFILE.cutsWastePct),
    edgeRestraint: src.edgeRestraint !== false,
    sandUnit,
  };
}

export function assemblyProfileOf(geometry = {}) {
  return normalizeAssemblyProfile(geometry?.meta?.assembly || {});
}

/** Per-group override map stored on geometry.meta.assembliesByGroupId. */
export function normalizeAssembliesByGroupId(input = {}) {
  const src = input && typeof input === "object" ? input : {};
  const out = {};
  for (const [key, value] of Object.entries(src)) {
    const id = String(key || "").trim();
    if (!id || !value || typeof value !== "object") continue;
    out[id] = normalizeAssemblyProfile(value);
  }
  return out;
}

/** Resolve assembly profile for a hardscape group (override → drawing default). */
export function assemblyProfileForGroup(geometry = {}, groupId = "") {
  const id = String(groupId || "").trim();
  const defaults = assemblyProfileOf(geometry);
  if (!id) return defaults;
  const override = geometry?.meta?.assembliesByGroupId?.[id];
  if (!override || typeof override !== "object") return defaults;
  return normalizeAssemblyProfile({ ...defaults, ...override });
}

export function withAssemblyProfile(geometry = {}, patch = {}) {
  const prev = assemblyProfileOf(geometry);
  const next = normalizeAssemblyProfile({ ...prev, ...patch });
  return {
    ...geometry,
    meta: {
      ...(geometry.meta && typeof geometry.meta === "object" ? geometry.meta : {}),
      assembly: next,
    },
  };
}

/** Patch assembly for one patio/group; omit groupId to update drawing-wide default. */
export function withGroupAssemblyProfile(geometry = {}, groupId = "", patch = {}) {
  const id = String(groupId || "").trim();
  if (!id) return withAssemblyProfile(geometry, patch);
  const prev = assemblyProfileForGroup(geometry, id);
  const next = normalizeAssemblyProfile({ ...prev, ...patch });
  const assembliesByGroupId = {
    ...normalizeAssembliesByGroupId(geometry?.meta?.assembliesByGroupId || {}),
    [id]: next,
  };
  return {
    ...geometry,
    meta: {
      ...(geometry.meta && typeof geometry.meta === "object" ? geometry.meta : {}),
      assembliesByGroupId,
    },
  };
}

function wasteFactor(pct) {
  return 1 + Number(pct || 0) / 100;
}

function roundQty(n) {
  return Number(Number(n || 0).toFixed(4));
}

function areaSqFtFromInches(areaSqIn, unitSystem) {
  return unitSystem === "metric" ? areaSqIn / 1_000_000 : areaSqIn / 144;
}

function lengthDisplay(lengthIn, unitSystem) {
  return unitSystem === "metric" ? lengthIn / 1000 : lengthIn / 12;
}

function footprintFromRect(outer) {
  const width = Number(outer?.width || 0);
  const height = Number(outer?.height || 0);
  return {
    areaSqIn: Math.max(0, width * height),
    perimeterIn: Math.max(0, 2 * (width + height)),
    width,
    height,
  };
}

function fieldAreaSqIn(members, outer) {
  const field = hardscapeField(members);
  if (field) return shapeAreaSqIn(field);
  const foot = footprintFromRect(outer);
  const b = Number(outer?.borderIn || 0);
  if (b > 0 && foot.width > b * 2 && foot.height > b * 2) {
    return (foot.width - b * 2) * (foot.height - b * 2);
  }
  return foot.areaSqIn;
}

function pushLine(lines, line) {
  lines.push({
    ...line,
    qty: roundQty(line.qty),
    assembly: true,
    layer: line.layer || "assembly",
  });
}

/**
 * Assembly qty lines for one hardscape group (field + soldier borders).
 * Footprint (outer) drives excavation / base / sand / edge restraint.
 * Field area drives paver field + cuts waste.
 * Outer perimeter drives soldier LF and edge restraint LF.
 */
export function assemblyLinesForGroup(geometry, groupId, profileInput) {
  const unitSystem = geometry?.unitSystem === "metric" ? "metric" : "imperial";
  const profile = normalizeAssemblyProfile(profileInput || assemblyProfileOf(geometry));
  const members = hardscapeMembers(geometry, groupId);
  if (!members.length) return [];

  const outer = hardscapeOuterRect(members);
  const foot = footprintFromRect(outer);
  const areaSqFt = areaSqFtFromInches(foot.areaSqIn, unitSystem);
  const fieldSqIn = fieldAreaSqIn(members, outer);
  const fieldSqFt = areaSqFtFromInches(fieldSqIn, unitSystem);
  const borderLf = unitSystem === "metric"
    ? (foot.perimeterIn / 1000)
    : soldierBorderLf(outer);
  const sourceShapeIds = members.map((shape) => shape.id).filter(Boolean);
  const field = hardscapeField(members);
  const fieldName = field?.productName || field?.label || "Campo pavers";
  const borderMember = members.find((shape) => String(shape.hardscapeRole || "").startsWith("border"));
  const borderName = borderMember?.productName || borderMember?.label || "Borde soldado";
  const lines = [];

  if (profile.excavationDepthIn > 0 && areaSqFt > 0) {
    pushLine(lines, {
      label: `Excavación (${profile.excavationDepthIn} in)`,
      qty: cubicYardsFromArea(areaSqFt, profile.excavationDepthIn),
      unit: "cy",
      layer: "excavation",
      sourceShapeIds,
      hardscapeGroupId: groupId,
      wastePct: 0,
    });
  }

  if (profile.baseDepthIn > 0 && areaSqFt > 0) {
    pushLine(lines, {
      label: `Base agregado (${profile.baseDepthIn} in)`,
      qty: cubicYardsFromArea(areaSqFt, profile.baseDepthIn),
      unit: "cy",
      layer: "base",
      sourceShapeIds,
      hardscapeGroupId: groupId,
      wastePct: 0,
    });
  }

  if (profile.sandDepthIn > 0 && areaSqFt > 0) {
    const sandCy = cubicYardsFromArea(areaSqFt, profile.sandDepthIn);
    if (profile.sandUnit === "cy") {
      pushLine(lines, {
        label: `Arena asiento (${profile.sandDepthIn} in)`,
        qty: sandCy,
        unit: "cy",
        layer: "bedding",
        sourceShapeIds,
        hardscapeGroupId: groupId,
        wastePct: 0,
      });
    } else {
      pushLine(lines, {
        label: `Arena asiento (${profile.sandDepthIn} in)`,
        qty: sandCy * SAND_TONS_PER_CY,
        unit: "tons",
        layer: "bedding",
        sourceShapeIds,
        hardscapeGroupId: groupId,
        wastePct: 0,
      });
    }
  }

  // fieldWastePct covers typical edge cuts; cutsWastePct is an optional extra adder.
  const combinedFieldFactor = wasteFactor(profile.fieldWastePct) * wasteFactor(profile.cutsWastePct);

  if (fieldSqFt > 0) {
    pushLine(lines, {
      label: `${fieldName} + waste`,
      qty: fieldSqFt * combinedFieldFactor,
      unit: unitSystem === "metric" ? "m2" : "sq_ft",
      layer: "field",
      productId: field?.productId || "",
      sourceShapeIds: field?.id ? [field.id] : sourceShapeIds,
      hardscapeGroupId: groupId,
      wastePct: profile.fieldWastePct + profile.cutsWastePct,
    });
    const pcs = Number(field?.pcsPerSqFt || 0);
    if (pcs > 0) {
      pushLine(lines, {
        label: `${fieldName} (pcs + waste)`,
        qty: fieldSqFt * pcs * combinedFieldFactor,
        unit: "ea",
        layer: "field",
        productId: field?.productId || "",
        sourceShapeIds: field?.id ? [field.id] : sourceShapeIds,
        hardscapeGroupId: groupId,
        wastePct: profile.fieldWastePct + profile.cutsWastePct,
      });
    }
  }

  if (borderLf > 0) {
    pushLine(lines, {
      label: `${borderName} + waste`,
      qty: borderLf * wasteFactor(profile.borderWastePct),
      unit: unitSystem === "metric" ? "m" : "lf",
      layer: "border",
      productId: borderMember?.productId || "",
      sourceShapeIds: members
        .filter((shape) => String(shape.hardscapeRole || "").startsWith("border"))
        .map((shape) => shape.id),
      hardscapeGroupId: groupId,
      wastePct: profile.borderWastePct,
    });
  }

  if (profile.edgeRestraint && borderLf > 0) {
    pushLine(lines, {
      label: "Restricción de borde",
      qty: borderLf,
      unit: unitSystem === "metric" ? "m" : "lf",
      layer: "edge_restraint",
      sourceShapeIds,
      hardscapeGroupId: groupId,
      wastePct: 0,
    });
  }

  return lines;
}

function standaloneHardscapeShapes(geometry) {
  return listAllShapes(geometry).filter((shape) => {
    if (shape.hardscapeGroupId) return false;
    if (shape.kind === "deck" || shape.kind === "bed" || shape.kind === "building") return false;
    if (shape.layerId && shape.layerId !== "layer-hardscape") return false;
    if (shape.type === "dimension" || shape.type === "measure" || shape.type === "note") return false;
    if (shape.type === "block" || shape.type === "line" || shape.type === "wall" || shape.type === "arc") {
      return false;
    }
    if (shape.type === "rect" || shape.type === "circle") return true;
    if (shape.type === "poly" && shape.closed) return true;
    return false;
  });
}

/** Assembly lines for a lone hardscape area (no bordered group). */
export function assemblyLinesForShape(geometry, shape, profileInput) {
  const unitSystem = geometry?.unitSystem === "metric" ? "metric" : "imperial";
  const profile = normalizeAssemblyProfile(profileInput || assemblyProfileOf(geometry));
  const areaSqIn = shapeAreaSqIn(shape);
  if (!(areaSqIn > 0)) return [];
  const areaSqFt = areaSqFtFromInches(areaSqIn, unitSystem);
  let perimeterIn = 0;
  if (shape.type === "rect" && !Number(shape.rotation || 0)) {
    perimeterIn = 2 * (Number(shape.width || 0) + Number(shape.height || 0));
  } else if (shape.type === "circle") {
    perimeterIn = 2 * Math.PI * Number(shape.r || 0);
  } else if (Array.isArray(shape.points) && shape.points.length >= 2) {
    const pts = shape.points;
    for (let i = 1; i < pts.length; i += 1) {
      perimeterIn += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    if (shape.closed) {
      perimeterIn += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
    }
  }
  const periLf = lengthDisplay(perimeterIn, unitSystem);
  const name = shape.productName || shape.label || "Hardscape";
  const sourceShapeIds = [shape.id].filter(Boolean);
  const groupTag = shape.hardscapeGroupId || undefined;
  const lines = [];
  const combinedFieldFactor = wasteFactor(profile.fieldWastePct) * wasteFactor(profile.cutsWastePct);

  if (profile.excavationDepthIn > 0) {
    pushLine(lines, {
      label: `Excavación (${profile.excavationDepthIn} in)`,
      qty: cubicYardsFromArea(areaSqFt, profile.excavationDepthIn),
      unit: "cy",
      layer: "excavation",
      sourceShapeIds,
      hardscapeGroupId: groupTag,
      wastePct: 0,
    });
  }
  if (profile.baseDepthIn > 0) {
    pushLine(lines, {
      label: `Base agregado (${profile.baseDepthIn} in)`,
      qty: cubicYardsFromArea(areaSqFt, profile.baseDepthIn),
      unit: "cy",
      layer: "base",
      sourceShapeIds,
      hardscapeGroupId: groupTag,
      wastePct: 0,
    });
  }
  if (profile.sandDepthIn > 0) {
    const sandCy = cubicYardsFromArea(areaSqFt, profile.sandDepthIn);
    pushLine(lines, {
      label: `Arena asiento (${profile.sandDepthIn} in)`,
      qty: profile.sandUnit === "cy" ? sandCy : sandCy * SAND_TONS_PER_CY,
      unit: profile.sandUnit === "cy" ? "cy" : "tons",
      layer: "bedding",
      sourceShapeIds,
      hardscapeGroupId: groupTag,
      wastePct: 0,
    });
  }
  pushLine(lines, {
    label: `${name} + waste`,
    qty: areaSqFt * combinedFieldFactor,
    unit: unitSystem === "metric" ? "m2" : "sq_ft",
    layer: "field",
    productId: shape.productId || "",
    sourceShapeIds,
    hardscapeGroupId: shape.hardscapeGroupId || undefined,
    wastePct: profile.fieldWastePct + profile.cutsWastePct,
  });
  if (profile.edgeRestraint && periLf > 0) {
    pushLine(lines, {
      label: "Restricción de borde",
      qty: periLf,
      unit: unitSystem === "metric" ? "m" : "lf",
      layer: "edge_restraint",
      sourceShapeIds,
      hardscapeGroupId: shape.hardscapeGroupId || undefined,
      wastePct: 0,
    });
  }
  return lines;
}

/** All assembly takeoff lines for the drawing (groups + lone hardscape areas). */
export function computeAssemblyTakeoffs(geometry = {}) {
  const defaultProfile = assemblyProfileOf(geometry);
  const shapes = listAllShapes(geometry);
  const groupIds = [
    ...new Set(shapes.map((shape) => shape.hardscapeGroupId).filter(Boolean).map(String)),
  ];
  const lines = [];
  for (const groupId of groupIds) {
    lines.push(...assemblyLinesForGroup(geometry, groupId, assemblyProfileForGroup(geometry, groupId)));
  }
  for (const shape of standaloneHardscapeShapes(geometry)) {
    lines.push(...assemblyLinesForShape(geometry, shape, defaultProfile));
  }
  return lines;
}

export function findAssemblyLine(lines, { layer, unit } = {}) {
  return (lines || []).find(
    (line) =>
      (!layer || line.layer === layer) && (!unit || line.unit === unit) && line.assembly,
  );
}
