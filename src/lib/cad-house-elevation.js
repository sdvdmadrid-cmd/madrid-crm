/**
 * Elevation model for one exterior wall of a building: pure data in inches (x along the wall as seen from
 * OUTSIDE, y up from the ground) that the SVG preview draws. Not a construction drawing.
 */

import { buildingRoofModel, buildingWalls, wallBySide, wallCompass, wallSiding } from "./cad-building.js";
import { OPENING_STYLES } from "./cad-house-materials.js";

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Which wall index faces the street (front = north side of the plan by convention). */
export function frontWallIndex(building) {
  return wallBySide(building, "front")?.index ?? 0;
}

export function elevationWallOptions(building, northDeg = 0, k = 1) {
  return buildingWalls(building, k).map((wall) => ({
    index: wall.index,
    label: `Pared ${wall.index + 1} · ${wallCompass(wall, northDeg)} · ${Math.round(wall.lengthIn / k / 12 * 10) / 10} ft`,
  }));
}

export function buildingElevation(building, wallIndex, k = 1) {
  const walls = buildingWalls(building, k);
  const wall = walls[wallIndex ?? frontWallIndex(building)];
  if (!wall) return null;
  const L = wall.lengthIn / k;
  const storyH = num(building.wallHeightIn, 108);
  const stories = Math.min(3, Math.max(1, Math.round(num(building.stories, 1))));
  const H = storyH * stories;
  const model = buildingRoofModel(building, k);
  const oh = num(building.roofOverhangIn, 12);
  const pitch = model.pitch;
  const drop = oh * (pitch / 12);
  const rise = model.rise;
  // viewer is outside looking against the outward normal; screen-right = (ny, -nx)
  const flip = !(wall.ux * wall.ny - wall.uy * wall.nx > 0);
  const sx = (s) => (flip ? L - s : s);
  const alongX = Math.abs(wall.ux) >= Math.abs(wall.uy);
  const parallel = model.rectangular ? (model.ridgeAlongX ? alongX : !alongX) : true;

  let roof = [];
  let gable = null; // wall extension polygon above H (siding)
  const eave = H - drop;
  if (model.shape === "flat") {
    roof = [
      { x: -oh, y: H },
      { x: L + oh, y: H },
      { x: L + oh, y: H + 6 },
      { x: -oh, y: H + 6 },
    ];
  } else if (model.shape === "shed" && model.rectangular) {
    if (alongX) {
      const high = wall.ny < -0.5; // wall at the high side of the slope
      const top = H + (high ? rise : 0);
      roof = [
        { x: -oh, y: eave },
        { x: L + oh, y: eave },
        { x: L + oh, y: top },
        { x: -oh, y: top },
      ];
      if (high && rise > 0) {
        gable = [
          { x: 0, y: H },
          { x: L, y: H },
          { x: L, y: H + rise },
          { x: 0, y: H + rise },
        ];
        roof = [
          { x: -oh, y: H + rise },
          { x: L + oh, y: H + rise },
          { x: L + oh, y: H + rise + 5 },
          { x: -oh, y: H + rise + 5 },
        ];
      }
    } else {
      const highAtStart = (wall.y1 < wall.y2) === !flip; // which screen end is the high edge
      const hx = highAtStart ? 0 : L;
      const lx = highAtStart ? L : 0;
      gable = [
        { x: 0, y: H },
        { x: L, y: H },
        { x: hx, y: H + rise },
      ];
      void lx;
      const hOut = highAtStart ? -oh : L + oh;
      const lOut = highAtStart ? L + oh : -oh;
      roof = [
        { x: hOut, y: H + rise },
        { x: lOut, y: eave },
        { x: lOut, y: eave - 3 },
        { x: hOut, y: H + rise - 3 },
      ];
    }
  } else if (parallel) {
    const top = H + rise;
    if (model.shape === "hip" && model.rectangular) {
      const run = Math.min(L / 2, rise > 0 ? (rise * 12) / Math.max(1, pitch) : 0);
      roof = [
        { x: -oh, y: eave },
        { x: L + oh, y: eave },
        { x: L - run, y: top },
        { x: run, y: top },
      ];
    } else {
      roof = [
        { x: -oh, y: eave },
        { x: L + oh, y: eave },
        { x: L + oh, y: top },
        { x: -oh, y: top },
      ];
    }
  } else {
    const top = H + (L / 2) * (pitch / 12);
    roof = [
      { x: -oh, y: eave },
      { x: L + oh, y: eave },
      { x: L / 2, y: top + 4 },
    ];
    if (model.shape === "gable") {
      gable = [
        { x: 0, y: H },
        { x: L, y: H },
        { x: L / 2, y: top },
      ];
    }
  }

  const openings = (building.openings || [])
    .filter((opening) => opening.wall === wall.index)
    .map((opening) => {
      const style = OPENING_STYLES[opening.style] || null;
      const w = num(opening.widthIn) / k;
      const center = sx(num(opening.offsetIn) / k);
      return {
        id: opening.id,
        kind: opening.kind,
        style: opening.style,
        color: opening.color,
        grid: opening.grid || "none",
        x0: center - w / 2,
        x1: center + w / 2,
        y0: num(opening.sillIn),
        y1: num(opening.sillIn) + num(opening.heightIn),
        arched: Boolean(style?.arched),
        bay: Boolean(style?.projectionIn),
        glass: style?.glass || "none",
        panels: Boolean(style?.panels),
        leaves: style?.leaves || 1,
        sash: style?.sash || 1,
      };
    });

  const topY = Math.max(H, ...roof.map((p) => p.y), ...(gable ? gable.map((p) => p.y) : [0]));
  const minX = Math.min(0, ...roof.map((p) => p.x));
  const maxX = Math.max(L, ...roof.map((p) => p.x));
  return {
    wallIndex: wall.index,
    lengthIn: L,
    heightIn: H,
    siding: wallSiding(building, wall.index),
    roof,
    gable,
    openings,
    bounds: { minX, maxX, topY, bottomY: -6 },
  };
}
