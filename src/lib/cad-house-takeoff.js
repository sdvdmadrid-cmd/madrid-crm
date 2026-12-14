/**
 * House material takeoff: siding, roofing squares, door/window counts by type.
 * Quantity lines only (label / qty / unit) — never geometry. Informational by default; they reach the
 * estimate only when the building opts in (`estimateHouse: true`).
 */

import { buildingRoofModel, buildingWalls, wallSiding } from "./cad-building.js";
import {
  OPENING_STYLES,
  colorName,
  openingStyleLabel,
  pitchFactor,
  roofMaterial,
  roofShape,
  roofWastePct,
  sidingType,
} from "./cad-house-materials.js";

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const round2 = (value) => Math.round(value * 100) / 100;

/** Per-wall siding areas in sq ft (wall area − openings + gable/shed extension). */
export function sidingWallAreas(building, k = 1) {
  const walls = buildingWalls(building, k);
  const storyH = num(building.wallHeightIn, 108);
  const stories = Math.min(3, Math.max(1, Math.round(num(building.stories, 1))));
  const height = storyH * stories;
  const model = buildingRoofModel(building, k);
  const rise = model.rise;
  const openings = building.openings || [];
  return walls.map((wall) => {
    const lenIn = wall.lengthIn / k;
    const grossSqFt = (lenIn * height) / 144;
    const openingsSqFt = openings
      .filter((opening) => opening.wall === wall.index)
      .reduce((sum, opening) => sum + ((num(opening.widthIn) / k) * num(opening.heightIn)) / 144, 0);
    let extraSqFt = 0;
    if (model.rectangular && rise > 0) {
      const alongX = Math.abs(wall.ux) >= Math.abs(wall.uy); // wall runs along x
      if (model.shape === "gable") {
        // gable ends are the walls perpendicular to the ridge
        const gableEnd = model.ridgeAlongX ? !alongX : alongX;
        if (gableEnd) extraSqFt = (0.5 * lenIn * rise) / 144;
      } else if (model.shape === "shed") {
        if (!alongX) extraSqFt = (0.5 * lenIn * rise) / 144; // side walls: wedge under the slope
        else if (wall.ny < -0.5) extraSqFt = (lenIn * rise) / 144; // high wall
      }
    }
    const net = Math.max(0, grossSqFt - openingsSqFt + extraSqFt);
    return {
      wall: wall.index,
      grossSqFt,
      openingsSqFt,
      extraSqFt,
      netSqFt: net,
      siding: wallSiding(building, wall.index),
    };
  });
}

/** Siding totals grouped by (type,color). `qty` includes the waste of that siding type. */
export function sidingTakeoff(building, k = 1) {
  const groups = new Map();
  for (const row of sidingWallAreas(building, k)) {
    const key = `${row.siding.type}|${row.siding.color}`;
    const current = groups.get(key) || { type: row.siding.type, color: row.siding.color, netSqFt: 0, walls: [] };
    current.netSqFt += row.netSqFt;
    current.walls.push(row.wall);
    groups.set(key, current);
  }
  return [...groups.values()].map((group) => {
    const spec = sidingType(group.type);
    const wastePct = spec.wastePct;
    return {
      ...group,
      label: spec.label,
      colorLabel: colorName(group.color),
      wastePct,
      withWasteSqFt: group.netSqFt * (1 + wastePct / 100),
    };
  });
}

/** Roof area in sq ft and roofing squares (100 sq ft) with waste. */
export function roofTakeoff(building, k = 1) {
  const model = buildingRoofModel(building, k);
  const box = model.box;
  const perimeterIn = building.points?.length
    ? building.points.reduce((sum, p, i, arr) => {
        const q = arr[(i + 1) % arr.length];
        return sum + Math.hypot(num(q.x) - num(p.x), num(q.y) - num(p.y));
      }, 0) / k
    : 0;
  let area = 0;
  const pts = building.points || [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += num(a.x) * num(b.y) - num(b.x) * num(a.y);
  }
  const footprintSqIn = Math.abs(area) / 2 / (k * k);
  const oh = num(building.roofOverhangIn, 12);
  const plan = footprintSqIn + perimeterIn * oh + 4 * oh * oh;
  const factor = model.shape === "flat" ? 1 : pitchFactor(model.pitch);
  const areaSqFt = (plan * factor) / 144;
  const material = roofMaterial(building.roofMaterial);
  const wastePct = roofWastePct(building.roofMaterial, model.shape);
  const squares = (areaSqFt * (1 + wastePct / 100)) / 100;
  return {
    material: material.id,
    materialLabel: material.label,
    color: building.roofColor,
    colorLabel: colorName(building.roofColor),
    shape: model.shape,
    shapeLabel: roofShape(model.shape).label,
    pitch: model.pitch,
    overhangIn: oh,
    pitchFactor: factor,
    areaSqFt,
    wastePct,
    squares,
    widthIn: box.width / k,
  };
}

/** Door and window counts grouped by style + nominal size. */
export function openingCounts(building, k = 1) {
  const groups = new Map();
  for (const opening of building.openings || []) {
    const style = opening.style || "";
    const w = Math.round(num(opening.widthIn) / k);
    const h = Math.round(num(opening.heightIn));
    const key = `${opening.kind}|${style}|${w}x${h}`;
    const current = groups.get(key) || {
      kind: opening.kind === "window" ? "window" : "door",
      structural: opening.kind,
      style,
      label: OPENING_STYLES[style] ? openingStyleLabel(style) : opening.label,
      widthIn: w,
      heightIn: h,
      count: 0,
    };
    current.count += 1;
    groups.set(key, current);
  }
  return [...groups.values()];
}

/** Takeoff lines for the house exterior. Info-only unless the building opts into the estimate. */
export function houseMaterialTakeoffLines(building, k = 1) {
  const name = building.label || "Casa";
  const include = building.estimateHouse === true;
  const base = {
    layer: "house",
    sourceShapeIds: [building.id],
    ...(include ? { service: true } : { info: true }),
  };
  const lines = [];
  for (const group of sidingTakeoff(building, k)) {
    lines.push({
      ...base,
      label: `${name} · siding ${group.label}${group.colorLabel ? ` ${group.colorLabel}` : ""} (+${group.wastePct}% merma)`,
      qty: round2(group.withWasteSqFt),
      unit: "sq_ft",
      houseKind: "siding",
    });
  }
  const roof = roofTakeoff(building, k);
  if (roof.areaSqFt > 0) {
    lines.push({
      ...base,
      label: `${name} · techo ${roof.materialLabel} ${roof.shapeLabel.toLowerCase()} ${roof.pitch ? `${roof.pitch}/12` : "plano"} (+${roof.wastePct}% merma)`,
      qty: round2(roof.squares),
      unit: "sq",
      houseKind: "roof",
    });
  }
  for (const group of openingCounts(building, k)) {
    lines.push({
      ...base,
      label: `${name} · ${group.kind === "window" ? "ventana" : "puerta"} ${group.label} ${group.widthIn}×${group.heightIn} in`,
      qty: group.count,
      unit: "ea",
      houseKind: group.kind,
    });
  }
  return lines;
}

/** Full summary used by the UI panels (not line-oriented). */
export function houseSummary(building, k = 1) {
  const siding = sidingTakeoff(building, k);
  const roof = roofTakeoff(building, k);
  return {
    siding,
    sidingNetSqFt: siding.reduce((s, g) => s + g.netSqFt, 0),
    sidingWithWasteSqFt: siding.reduce((s, g) => s + g.withWasteSqFt, 0),
    roof,
    openings: openingCounts(building, k),
    doors: openingCounts(building, k).filter((g) => g.kind === "door").reduce((s, g) => s + g.count, 0),
    windows: openingCounts(building, k).filter((g) => g.kind === "window").reduce((s, g) => s + g.count, 0),
  };
}
