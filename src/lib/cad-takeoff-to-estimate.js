/**
 * Map CAD takeoff / assembly qty lines → estimate service items.
 * NEVER copies geometry polygons into estimates.items — qty/label/unit only.
 */

import { computeTakeoffs, rollupTakeoffs } from "./cad-geometry.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return UUID_RE.test(String(value || "").trim());
}

/** Prefer assembly stack; fall back to surface takeoffs. */
export function takeoffLinesForEstimate(geometry = {}, { assemblyOnly = false } = {}) {
  const all = rollupTakeoffs(computeTakeoffs(geometry));
  if (assemblyOnly) return all.filter((line) => line.assembly);
  const assembly = all.filter((line) => line.assembly);
  if (assembly.length) return assembly;
  return all.filter((line) => !line.assembly);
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
