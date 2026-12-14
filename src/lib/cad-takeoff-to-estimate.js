/**
 * Map CAD takeoff / assembly qty lines → estimate service items.
 * NEVER copies geometry polygons into estimates.items — qty/label/unit only.
 */

import { computeTakeoffs, polygonArea, rollupTakeoffs, shapePoints } from "./cad-geometry.js";
import { hardscapeField, hardscapeMembers, listAllShapes } from "./cad-hardscape-design.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return UUID_RE.test(String(value || "").trim());
}

/**
 * Net installed paver SURFACE (field sq ft, no waste) per hardscape group / lone paver area.
 * The assembly stack only carries field "+ waste"; the contractor also prices the installed surface.
 */
export function paverSurfaceLines(geometry = {}) {
  const unitSystem = geometry?.unitSystem === "metric" ? "metric" : "imperial";
  const toQty = (areaSqIn) => (unitSystem === "metric" ? areaSqIn / 1_000_000 : areaSqIn / 144);
  const unit = unitSystem === "metric" ? "m2" : "sq_ft";
  const shapes = listAllShapes(geometry);
  const lines = [];
  const groups = [...new Set(shapes.map((shape) => shape.hardscapeGroupId).filter(Boolean))];
  for (const groupId of groups) {
    const field = hardscapeField(hardscapeMembers(geometry, groupId));
    if (!field) continue;
    const areaSqIn = polygonArea(shapePoints(field));
    if (!(areaSqIn > 0)) continue;
    const name = field.productName || field.label || "Campo pavers";
    lines.push({
      label: `Superficie ${name} (instalada)`,
      qty: toQty(areaSqIn),
      unit,
      layer: "surface",
      productId: field.productId || "",
      sourceShapeIds: [field.id],
      hardscapeGroupId: groupId,
    });
  }
  for (const shape of shapes) {
    if (shape.hardscapeGroupId || shape.kind) continue;
    if (shape.layerId !== "layer-hardscape" || shape.type === "dimension" || shape.type === "note") continue;
    if (!(shape.type === "rect" || (shape.type === "poly" && shape.closed))) continue;
    const areaSqIn = polygonArea(shapePoints(shape));
    if (!(areaSqIn > 0)) continue;
    lines.push({
      label: `Superficie ${shape.productName || shape.label || "Hardscape"} (instalada)`,
      qty: toQty(areaSqIn),
      unit,
      layer: "surface",
      productId: shape.productId || "",
      sourceShapeIds: [shape.id],
    });
  }
  return lines;
}

/**
 * Estimate lines: installed paver surface, then the assembly stack, then deck/garden service lines.
 * Building footprint lines are informational and never go to the estimate.
 */
export function takeoffLinesForEstimate(geometry = {}, { assemblyOnly = false } = {}) {
  const all = rollupTakeoffs(computeTakeoffs(geometry));
  if (assemblyOnly) return all.filter((line) => line.assembly);
  const assembly = all.filter((line) => line.assembly);
  const service = all.filter((line) => line.service && !line.info);
  const surface = rollupTakeoffs(paverSurfaceLines(geometry));
  const combined = [...surface, ...assembly, ...service];
  if (combined.length) return combined;
  return all.filter((line) => !line.assembly && !line.info);
}

export function takeoffLineToServiceItem(line = {}, index = 0) {
  const qty = Math.max(0, Number(line.qty || 0));
  const unit = String(line.unit || "").trim() || "ea";
  const label = String(line.label || "Material").trim().slice(0, 160);
  const name = unit ? `${label} (${unit})` : label;
  return {
    id: `cad-takeoff-${index + 1}-${unit}-${String(line.layer || "surf").slice(0, 24)}`,
    name,
    qty: Number(qty.toFixed(4)),
    unitPrice: 0,
    price: 0,
    unit,
    source: "cad_takeoff",
    cadLayer: line.layer || null,
    // Explicitly omit geometry / points / shape polygons
  };
}

export function buildEstimateServicesFromTakeoffs(geometry, options = {}) {
  const lines = takeoffLinesForEstimate(geometry, options);
  return lines
    .filter((line) => Number(line.qty || 0) > 0)
    .map((line, index) => takeoffLineToServiceItem(line, index));
}

export function mergeCadServicesIntoEstimateItems(existing = [], incoming = [], { replaceCad = true } = {}) {
  const prev = Array.isArray(existing) ? existing : [];
  const nextIncoming = Array.isArray(incoming) ? incoming : [];
  const kept = replaceCad
    ? prev.filter((item) => item?.source !== "cad_takeoff")
    : [...prev];
  return [...kept, ...nextIncoming];
}

export function assertNoGeometryInItems(items = []) {
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    if ("points" in item || "shapes" in item || "layers" in item || "geometry" in item) {
      throw new Error("Estimate items must not include CAD geometry");
    }
  }
  return true;
}
