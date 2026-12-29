/**
 * Minimal ASCII DXF (R12 entities only). Not a CAD kernel.
 * Plan Y is stored Y-up so a patio opens right-side up in typical CAD apps.
 */

import { listShapes, shapePoints, wallPolygon } from "./cad-geometry.js";
import { isBuildingShape, openingPlanParts } from "./cad-building.js";
import { deckBoardLines, isDeckShape } from "./cad-outdoor.js";

function num(value) {
  return Number(value || 0).toFixed(4);
}

function yUp(y) {
  return -Number(y || 0);
}

function entity(lines, type, layer, pairs) {
  lines.push("0", type, "8", String(layer || "0").slice(0, 80));
  for (const [code, value] of pairs) lines.push(String(code), String(value));
}

function polyline(lines, shape, points, closed) {
  if (points.length < 2) return;
  entity(lines, "LWPOLYLINE", shape.layerId || "0", [
    [90, points.length],
    [70, closed ? 1 : 0],
  ]);
  for (const point of points) {
    lines.push("10", num(point.x), "20", num(yUp(point.y)));
  }
}

export function geometryToDxf(geometry = {}) {
  const lines = ["0", "SECTION", "2", "ENTITIES"];
  for (const shape of listShapes(geometry)) {
    if (shape.type === "note") {
      entity(lines, "TEXT", shape.layerId, [
        [10, num(shape.x)],
        [20, num(yUp(shape.y))],
        [40, "8"],
        [1, String(shape.text || shape.label || "Nota").slice(0, 200)],
      ]);
      continue;
    }
    if (shape.type === "circle" || shape.type === "block") {
      const cx = shape.type === "circle" ? shape.cx : shape.x;
      const cy = shape.type === "circle" ? shape.cy : shape.y;
      entity(lines, "CIRCLE", shape.layerId, [
        [10, num(cx)],
        [20, num(yUp(cy))],
        [40, num(shape.r || 12)],
      ]);
      continue;
    }
    const points = shape.type === "wall" ? wallPolygon(shape) : shapePoints(shape);
    const closed = Boolean(shape.closed) || shape.type === "rect" || shape.type === "wall";
    if (shape.type === "line" || shape.type === "dimension" || shape.type === "measure") {
      if (points.length >= 2) {
        entity(lines, "LINE", shape.layerId, [
          [10, num(points[0].x)],
          [20, num(yUp(points[0].y))],
          [11, num(points[1].x)],
          [21, num(yUp(points[1].y))],
        ]);
      }
      continue;
    }
    polyline(lines, shape, points, closed && points.length > 2);
    if (isBuildingShape(shape)) {
      // Door / window symbols on their own layers so a CAD user can toggle them.
      const k = geometry.unitSystem === "metric" ? 25.4 : 1;
      for (const opening of shape.openings || []) {
        const parts = openingPlanParts(shape, opening, k);
        if (!parts) continue;
        const layer = opening.kind === "window" ? "WINDOWS" : "DOORS";
        polyline(lines, { layerId: layer }, parts.gap, true);
        for (const leaf of parts.leaves) polyline(lines, { layerId: layer }, leaf, false);
        if (parts.bay) polyline(lines, { layerId: layer }, parts.bay, false);
        for (const tick of parts.ticks) polyline(lines, { layerId: layer }, tick, false);
        for (const swing of parts.swings) {
          const { hinge, from, to } = swing;
          const a0 = Math.atan2(from.y - hinge.y, from.x - hinge.x);
          let delta = Math.atan2(to.y - hinge.y, to.x - hinge.x) - a0;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          const arc = Array.from({ length: 13 }, (_, i) => ({
            x: hinge.x + Math.cos(a0 + (delta * i) / 12) * swing.radius,
            y: hinge.y + Math.sin(a0 + (delta * i) / 12) * swing.radius,
          }));
          polyline(lines, { layerId: layer }, arc, false);
        }
      }
    }
    if (isDeckShape(shape)) {
      for (const [a, b] of deckBoardLines(shape, geometry, 120)) polyline(lines, { layerId: "DECK-BOARDS" }, [a, b], false);
    }
  }
  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\n");
}
