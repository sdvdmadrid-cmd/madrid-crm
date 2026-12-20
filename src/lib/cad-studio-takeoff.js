/**
 * Choose one quantity source for a saved CAD revision.
 * Studio V2 documents use computeTakeoff exclusively.
 * Drawings without meta.studioV2 keep the existing V1 computeTakeoffs result.
 * Persisted Studio rows are label, qty, and unit only.
 */
import { computeTakeoffs } from "./cad-geometry.js";
import { computeTakeoff } from "./studio-v2/document/takeoff.js";

const GEOMETRY_KEYS = ["points", "shapes", "layers", "geometry", "footprint", "meta", "rings", "polygon"];

export function hasStudioV2Document(geometry) {
  const studio = geometry?.meta?.studioV2;
  return Boolean(studio && typeof studio === "object" && !Array.isArray(studio));
}

export function assertTakeoffRowHasNoGeometry(row) {
  if (!row || typeof row !== "object") {
    throw new Error("Takeoff row must be an object");
  }
  for (const key of GEOMETRY_KEYS) {
    if (key in row) {
      throw new Error("Takeoff rows must not include geometry");
    }
  }
  return true;
}

function studioRows(document) {
  const takeoff = computeTakeoff(document);
  const lines = [...(takeoff.buildingLines || []), ...(takeoff.landscapeLines || [])];
  return lines
    .filter((line) => line && Number.isFinite(Number(line.qty)))
    .map((line) => {
      const row = {
        label: String(line.label || "").trim().slice(0, 240),
        qty: Number(line.qty),
        unit: String(line.unit || "ea").trim().slice(0, 32) || "ea",
      };
      assertTakeoffRowHasNoGeometry(row);
      return row;
    });
}

/**
 * @returns {{ source: "studio-v2" | "v1", rows: object[] }}
 */
export function resolvePersistedTakeoffs(geometry = {}) {
  if (hasStudioV2Document(geometry)) {
    return { source: "studio-v2", rows: studioRows(geometry.meta.studioV2) };
  }
  const rows = computeTakeoffs(geometry);
  return { source: "v1", rows };
}

export function takeoffInsertPayload(row, { source, tenantId, drawingId, revisionId }) {
  if (source === "studio-v2") {
    const payload = {
      tenant_id: tenantId,
      drawing_id: drawingId,
      revision_id: revisionId,
      label: row.label,
      qty: row.qty,
      unit: row.unit,
      waste_pct: 0,
      source_shape_ids: [],
    };
    assertTakeoffRowHasNoGeometry(row);
    return payload;
  }
  return {
    tenant_id: tenantId,
    drawing_id: drawingId,
    revision_id: revisionId,
    label: row.label,
    qty: row.qty,
    unit: row.unit,
    waste_pct: Number(row.wastePct || 0),
    source_shape_ids: row.sourceShapeIds,
  };
}
