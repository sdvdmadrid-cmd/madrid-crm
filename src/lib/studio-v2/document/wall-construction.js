/**
 * Construction quantities for segmental retaining / sitting walls.
 * Counts come from the same layout rules used to build the wall, never from
 * visual LOD meshes, gravel instances, or camera quality.
 */
import { generateRetainingWallUnits } from "../engine/HardscapeLayout.js";
import { CUYD_PER_CUM, FEET_PER_METER } from "./schema.js";

export const WALL_CONSTRUCTION = Object.freeze({
  blockLengthM: 0.406,
  capLengthM: 0.4,
  baseDepthM: 0.1524, // 6 in compacted leveling pad
  baseOverhangM: 0.1524, // 6 in beyond each wall face
  drainWidthM: 0.3048, // 12 in drainage aggregate behind the retained face
  drainFaces: 1, // SRW chimney drain is one retained face, not visual toe gravel
});

export function wallCenterlineLengthM(points = []) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let len = 0;
  for (let i = 0; i < points.length - 1; i++) {
    len += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
  }
  return len;
}

function purchaseUnits(pieces) {
  // Each laid piece is a cut from one nominal unit. Fitted widths vary, so
  // counting pieces is the construction quantity; waste is not applied here.
  return pieces.filter((piece) => Number(piece.w) > 0).length;
}

export function computeWallConstruction(structure) {
  const empty = {
    lengthM: 0,
    lengthFt: 0,
    courses: 0,
    installedBlocks: 0,
    purchaseBlocks: 0,
    installedCaps: 0,
    purchaseCaps: 0,
    cornerCaps: 0,
    baseGravelCuYd: 0,
    drainGravelCuYd: 0,
    gravelCuYd: 0,
  };
  if (!structure || structure.kind === "fence" || structure.kind === "firepit") return empty;

  const lengthM = wallCenterlineLengthM(structure.points);
  if (lengthM < 0.05) return empty;

  const layout = generateRetainingWallUnits(structure);
  const blocks = layout.blocks || [];
  const caps = layout.caps || [];
  const runCaps = caps.filter((cap) => cap.kind === "cap");
  const cornerCaps = caps.filter((cap) => cap.kind === "cap-corner");
  const heightM = layout.heightM || structure.heightM || 0.52;
  const thicknessM = layout.thicknessM || structure.thicknessM || 0.34;

  const baseWidthM = thicknessM + WALL_CONSTRUCTION.baseOverhangM * 2;
  const baseM3 = lengthM * baseWidthM * WALL_CONSTRUCTION.baseDepthM;
  // Centerline length is the construction run. Visual toe-gravel collars are
  // excluded: they change with camera quality and are not a purchase quantity.
  const drainM3 =
    lengthM * WALL_CONSTRUCTION.drainWidthM * WALL_CONSTRUCTION.drainFaces * heightM;
  const baseGravelCuYd = baseM3 * CUYD_PER_CUM;
  const drainGravelCuYd = drainM3 * CUYD_PER_CUM;

  return {
    lengthM,
    lengthFt: lengthM * FEET_PER_METER,
    courses: layout.courses || 0,
    installedBlocks: blocks.length,
    purchaseBlocks: purchaseUnits(blocks),
    installedCaps: caps.length,
    purchaseCaps: purchaseUnits(runCaps) + cornerCaps.length,
    cornerCaps: cornerCaps.length,
    baseGravelCuYd,
    drainGravelCuYd,
    gravelCuYd: baseGravelCuYd + drainGravelCuYd,
    heightM,
    thicknessM,
  };
}
