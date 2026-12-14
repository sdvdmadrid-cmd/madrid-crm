/**
 * Convert FieldBase plan inches (site-centered aerial) into a local ENU-ish frame
 * matching 3d-tiles-renderer ReorientationPlugin + OBJECT_FRAME:
 *   X = west, Y = up, Z = north
 * Plan convention: +x east, +y south, origin at site photo top-left.
 */

const INCH_TO_M = 0.0254;

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Site photo center in plan inches. */
export function siteCenterPlan(site = {}) {
  return {
    x: num(site.x) + num(site.widthIn) / 2,
    y: num(site.y) + num(site.heightIn) / 2,
  };
}

/** Plan point (inches) → local meters {x:west, y:up, z:north}. */
export function planToEnuMeters(site, x, y, upM = 0) {
  const c = siteCenterPlan(site);
  const eastM = (num(x) - c.x) * INCH_TO_M;
  const southM = (num(y) - c.y) * INCH_TO_M;
  return {
    x: -eastM, // west
    y: num(upM),
    z: -southM, // north
  };
}

/** Convert a plan polygon (inches) to meters in the ENU frame (y ignored / flat on ground). */
export function planPolygonToEnu(site, points = [], upM = 0) {
  return points.map((p) => planToEnuMeters(site, p.x, p.y, upM));
}

export { INCH_TO_M };
