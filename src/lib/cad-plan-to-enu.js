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

/**
 * One vertex for every building part.
 * Plan vertex (planX east, planY south, upInches) → OBJECT_FRAME meters (X west, Y up, Z north).
 */
export function planVertexToEnu(site, planX, planY, upInches = 0) {
  return planToEnuMeters(site, planX, planY, num(upInches) * INCH_TO_M);
}

const CAMERA_VIEWS = {
  front: { phi: Math.PI / 2 - 0.05, turn: 0 },
  rear: { phi: Math.PI / 2 - 0.05, turn: Math.PI },
  left: { phi: Math.PI / 2 - 0.05, turn: Math.PI / 2 },
  right: { phi: Math.PI / 2 - 0.05, turn: -Math.PI / 2 },
  aerial: { phi: 0.7, turn: Math.PI / 5 },
  top: { phi: 0.02, turn: 0 },
};

function unitPlan(vector = {}) {
  const x = num(vector.x);
  const y = num(vector.y);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
}

/** Rotate a plan direction (east, south). π faces the opposite way; +π/2 faces west when front faces south. */
function turnPlan(front, turn) {
  const f = unitPlan(front);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return { x: f.x * c - f.y * s, y: f.x * s + f.y * c };
}

/**
 * Camera pose aimed at a building. `frontPlan` points from the building toward the front facade
 * in plan inches (east, south). `radius` and `targetUpM` are meters. `space: "plan"` keeps
 * the massing view's inch axes (x east, y up, z south).
 */
export function designCameraPose({
  site = {},
  centerPlan = { x: 0, y: 0 },
  frontPlan = { x: 0, y: 1 },
  view = "aerial",
  radius = 28,
  targetUpM = 2.4,
  phi,
  space = "enu",
} = {}) {
  const spec = CAMERA_VIEWS[view] || CAMERA_VIEWS.aerial;
  const dir = turnPlan(frontPlan, spec.turn);
  const distance = Math.max(1, num(radius, 28));
  const requested = Number(phi);
  const polar = Math.min(
    Math.PI / 2 - 0.05,
    Math.max(0.02, Number.isFinite(requested) ? requested : spec.phi),
  );
  const sin = Math.sin(polar);
  const cos = Math.cos(polar);
  const upM = num(targetUpM, 2.4);
  if (space === "plan") {
    const radiusIn = distance / INCH_TO_M;
    const upIn = upM / INCH_TO_M;
    return {
      view: CAMERA_VIEWS[view] ? view : "aerial",
      polar,
      position: {
        x: num(centerPlan.x) + dir.x * radiusIn * sin,
        y: upIn + radiusIn * cos,
        z: num(centerPlan.y) + dir.y * radiusIn * sin,
      },
      target: { x: num(centerPlan.x), y: upIn, z: num(centerPlan.y) },
    };
  }
  const target = planVertexToEnu(site, centerPlan.x, centerPlan.y, upM / INCH_TO_M);
  return {
    view: CAMERA_VIEWS[view] ? view : "aerial",
    polar,
    position: {
      x: target.x - dir.x * distance * sin,
      y: target.y + distance * cos,
      z: target.z - dir.y * distance * sin,
    },
    target,
  };
}

const NAMED_VIEW_RADIUS_CAP_M = 80;
const CORRIDOR_HEIGHT_STEPS = 4;
const AERIAL_PHI = CAMERA_VIEWS.aerial.phi;
export const CORRIDOR_RAY_BUDGET = 30;

/**
 * Named-view candidates. The first pose is the standard view. Up to four poses
 * raise the angle toward the aerial view. One last pose steps outward, and
 * stops at 1.5× the radius or 80 m. Five sight rays per pose stay inside the
 * 30-ray budget. Foundation elevation is not an input.
 */
export function corridorViewPoses({
  site = {},
  centerPlan = { x: 0, y: 0 },
  frontPlan = { x: 0, y: 1 },
  view = "aerial",
  radius = 28,
  targetUpM = 2.4,
  space = "enu",
} = {}) {
  const distance = Math.max(1, Math.min(NAMED_VIEW_RADIUS_CAP_M, num(radius, 28)));
  const shared = { site, centerPlan, frontPlan, view, targetUpM, space };
  const poses = [designCameraPose({ ...shared, radius: distance })];
  const startPhi = poses[0].polar;
  if (startPhi > AERIAL_PHI + 0.02) {
    for (let step = 1; step <= CORRIDOR_HEIGHT_STEPS; step += 1) {
      const phi = startPhi + (AERIAL_PHI - startPhi) * (step / CORRIDOR_HEIGHT_STEPS);
      poses.push(designCameraPose({ ...shared, radius: distance, phi }));
    }
  }
  const farther = Math.min(NAMED_VIEW_RADIUS_CAP_M, distance * 1.5);
  if (farther > distance + 0.25) {
    poses.push(designCameraPose({
      ...shared,
      radius: farther,
      phi: poses[poses.length - 1].polar,
    }));
  }
  return poses;
}

/** Center plus four upper corners. The aim points sit on the building, above the ground. */
export function buildingSightPoints({
  center = { x: 0, y: 0, z: 0 },
  halfWestM = 1,
  halfNorthM = 1,
  massMidY = 1.5,
  massTopY = 3,
} = {}) {
  const hx = Math.max(0.4, num(halfWestM, 1));
  const hz = Math.max(0.4, num(halfNorthM, 1));
  const midY = num(massMidY, num(center.y));
  const topY = num(massTopY, midY);
  const x = num(center.x);
  const z = num(center.z);
  return [
    { role: "center", point: { x, y: midY, z } },
    { role: "corner", point: { x: x + hx, y: topY, z: z + hz } },
    { role: "corner", point: { x: x + hx, y: topY, z: z - hz } },
    { role: "corner", point: { x: x - hx, y: topY, z: z + hz } },
    { role: "corner", point: { x: x - hx, y: topY, z: z - hz } },
  ];
}

/**
 * A sight ray is blocked only by elevated geometry in front of the building.
 * The building surface itself, and ground below the path near the house, are the destination.
 */
export function sightRayBlocked({
  hitDistance,
  buildingDistance,
  hitY,
  aimY,
  foundationY = null,
  foundationKnown = false,
} = {}) {
  if (hitDistance == null || buildingDistance == null) return false;
  const span = num(buildingDistance, NaN);
  const hit = num(hitDistance, NaN);
  if (!Number.isFinite(hit) || !Number.isFinite(span) || span <= 0) return false;
  if (hit >= span - 0.6) return false;
  const belowMass = Number.isFinite(num(hitY, NaN))
    && Number.isFinite(num(aimY, NaN))
    && num(hitY) <= num(aimY) - 1.25;
  if (belowMass && hit >= span * 0.5) return false;
  if (
    foundationKnown
    && Number.isFinite(num(hitY, NaN))
    && Number.isFinite(num(foundationY, NaN))
    && num(hitY) <= num(foundationY) + 0.5
  ) return false;
  return true;
}

/** First clear pose above the canopy wins. A tie keeps the nearer pose. If every pose is under the surface, the highest one wins. */
export function selectCorridorPose(results = []) {
  if (!results.length) return null;
  const open = results.filter((item) => !item?.under);
  const pool = open.length ? open : results;
  const clear = pool.find((item) => !item?.under && num(item?.blocked, 1) === 0);
  const chosen = clear || (open.length
    ? pool.reduce((best, item) => {
      const blocked = num(item?.blocked, Infinity);
      const bestBlocked = num(best?.blocked, Infinity);
      if (blocked < bestBlocked) return item;
      if (blocked > bestBlocked) return best;
      return num(item?.pose?.polar, 99) < num(best?.pose?.polar, 99) - 0.01 ? item : best;
    })
    : results[results.length - 1]);
  const index = results.indexOf(chosen);
  return {
    pose: chosen.pose,
    blocked: num(chosen.blocked, 0),
    clear: !chosen.under && num(chosen.blocked, 1) === 0,
    under: Boolean(chosen.under),
    index,
  };
}

function ringContains(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const ay = num(ring[i].y);
    const by = num(ring[j].y);
    if (ay > y === by > y) continue;
    const ax = num(ring[i].x);
    const bx = num(ring[j].x);
    if (x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/**
 * Exterior samples, one sector per footprint edge, plus a 3×3 interior grid.
 * Caps: 16 exterior, 9 interior.
 */
export function foundationSamplePlan(points = [], { exteriorCap = 16, interiorCap = 9, outwardM = 1.6 } = {}) {
  const ring = (points || []).filter((point) => Number.isFinite(num(point?.x, NaN)) && Number.isFinite(num(point?.y, NaN)));
  if (ring.length < 3) return { exterior: [], interior: [] };
  const edges = ring.map((start, index) => {
    const end = ring[(index + 1) % ring.length];
    return { index, start, end, length: Math.hypot(num(end.x) - num(start.x), num(end.y) - num(start.y)) };
  });
  const counts = edges.map(() => 0);
  const cap = Math.max(1, exteriorCap);
  if (edges.length <= cap) {
    edges.forEach((_, index) => { counts[index] = 1; });
    let left = cap - edges.length;
    const order = edges.map((edge, index) => ({ index, length: edge.length })).sort((a, b) => b.length - a.length);
    let cursor = 0;
    while (left > 0 && order.length) {
      counts[order[cursor % order.length].index] += 1;
      left -= 1;
      cursor += 1;
    }
  } else {
    edges
      .map((edge, index) => ({ index, length: edge.length }))
      .sort((a, b) => b.length - a.length)
      .slice(0, cap)
      .forEach((edge) => { counts[edge.index] = 1; });
  }
  const outwardIn = num(outwardM, 1.6) / INCH_TO_M;
  const exterior = [];
  edges.forEach((edge, edgeIndex) => {
    const count = counts[edgeIndex];
    if (!count) return;
    const dx = num(edge.end.x) - num(edge.start.x);
    const dy = num(edge.end.y) - num(edge.start.y);
    const length = Math.hypot(dx, dy) || 1;
    const px = -dy / length;
    const py = dx / length;
    const midX = (num(edge.start.x) + num(edge.end.x)) / 2;
    const midY = (num(edge.start.y) + num(edge.end.y)) / 2;
    const outside = !ringContains(midX + px * outwardIn, midY + py * outwardIn, ring);
    const sign = outside ? 1 : -1;
    for (let sample = 0; sample < count; sample += 1) {
      const t = (sample + 1) / (count + 1);
      exterior.push({
        x: num(edge.start.x) + dx * t + px * outwardIn * sign,
        y: num(edge.start.y) + dy * t + py * outwardIn * sign,
        sector: edge.index,
      });
    }
  });
  const xs = ring.map((point) => num(point.x));
  const ys = ring.map((point) => num(point.y));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const interior = [];
  const steps = 3;
  for (let row = 0; row < steps; row += 1) {
    for (let col = 0; col < steps; col += 1) {
      if (interior.length >= interiorCap) break;
      const x = minX + ((col + 0.5) / steps) * (maxX - minX);
      const y = minY + ((row + 0.5) / steps) * (maxY - minY);
      if (!ringContains(x, y, ring)) continue;
      interior.push({ x, y });
    }
  }
  return { exterior, interior };
}

function solve3(matrix, rhs) {
  const [a, b, c] = matrix[0];
  const [d, e, f] = matrix[1];
  const [g, h, i] = matrix[2];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-8) return null;
  const detA = rhs[0] * (e * i - f * h) - b * (rhs[1] * i - f * rhs[2]) + c * (rhs[1] * h - e * rhs[2]);
  const detB = a * (rhs[1] * i - f * rhs[2]) - rhs[0] * (d * i - f * g) + c * (d * rhs[2] - rhs[1] * g);
  const detC = a * (e * rhs[2] - rhs[1] * h) - b * (d * rhs[2] - rhs[1] * g) + rhs[0] * (d * h - e * g);
  return [detA / det, detB / det, detC / det];
}

function fitPlane(points, center) {
  let sxx = 0;
  let szz = 0;
  let sxz = 0;
  let sx = 0;
  let sz = 0;
  let s1 = 0;
  let sxy = 0;
  let szy = 0;
  let sy = 0;
  for (const point of points) {
    const dx = num(point.x) - center.x;
    const dz = num(point.z) - center.z;
    const y = num(point.y);
    sxx += dx * dx;
    szz += dz * dz;
    sxz += dx * dz;
    sx += dx;
    sz += dz;
    s1 += 1;
    sxy += dx * y;
    szy += dz * y;
    sy += y;
  }
  const solved = solve3(
    [
      [sxx, sxz, sx],
      [sxz, szz, sz],
      [sx, sz, s1],
    ],
    [sxy, szy, sy],
  );
  if (!solved) return null;
  return { a: solved[0], b: solved[1], c: solved[2] };
}

function planeHeight(plane, point, center) {
  return plane.a * (num(point.x) - center.x) + plane.b * (num(point.z) - center.z) + plane.c;
}

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function lowResult(reason) {
  return { confidence: "low", elevation: null, estimated: true, reason, sectors: 0 };
}

/**
 * One foundation height at the footprint center, or no height.
 * Agreement inside 1.2 m is not terrain. A high result needs three perimeter
 * sides, a gentle slope, and an interior mass sitting above that surface.
 */
export function assessFoundation({ samples = [], interior = [], center = { x: 0, z: 0 } } = {}) {
  const origin = { x: num(center.x), z: num(center.z) };
  const usable = (samples || []).filter((sample) => (
    Number.isFinite(num(sample?.y, NaN))
    && Number.isFinite(num(sample?.x, NaN))
    && Number.isFinite(num(sample?.z, NaN))
    && sample.sector !== undefined
    && sample.sector !== null
  ));
  if (usable.length < 4) return lowResult("sparse");
  const bySector = new Map();
  for (const sample of usable) {
    const key = String(sample.sector);
    if (!bySector.has(key)) bySector.set(key, []);
    bySector.get(key).push(sample);
  }
  const lowered = [];
  const sectorGroups = [];
  for (const group of bySector.values()) {
    const floor = Math.min(...group.map((sample) => num(sample.y)));
    const kept = group.filter((sample) => num(sample.y) <= floor + 2.5);
    if (!kept.length) continue;
    sectorGroups.push(kept);
  }
  const sectorFloors = sectorGroups.map((group) => median(group.map((sample) => num(sample.y)))).filter((value) => value != null);
  const lowestSide = sectorFloors.length ? Math.min(...sectorFloors) : null;
  for (const group of sectorGroups) {
    const side = median(group.map((sample) => num(sample.y)));
    if (lowestSide != null && side > lowestSide + 2.5) continue;
    lowered.push(...group);
  }
  if (lowered.length < 4) return lowResult("elevated");
  let plane = fitPlane(lowered, origin);
  if (!plane) return lowResult("plane");
  let inliers = lowered.filter((sample) => Math.abs(num(sample.y) - planeHeight(plane, sample, origin)) <= 1.2);
  if (inliers.length < 4) return lowResult("outliers");
  const refit = fitPlane(inliers, origin);
  if (!refit) return lowResult("plane");
  plane = refit;
  inliers = inliers.filter((sample) => Math.abs(num(sample.y) - planeHeight(plane, sample, origin)) <= 0.6);
  if (inliers.length < 4) return lowResult("rough");
  const slope = Math.hypot(plane.a, plane.b);
  if (slope > 0.2) return lowResult("slope");
  const counts = new Map();
  for (const sample of inliers) {
    const key = String(sample.sector);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const sectors = counts.size;
  if (sectors < 3) return { ...lowResult("sectors"), sectors };
  const most = Math.max(...counts.values());
  if (most >= inliers.length) return { ...lowResult("single-side"), sectors };
  const interiorMedian = median((interior || []).map((sample) => num(sample?.y, NaN)));
  const interiorCount = (interior || []).filter((sample) => Number.isFinite(num(sample?.y, NaN))).length;
  if (interiorCount < 4 || interiorMedian === null) return { ...lowResult("interior"), sectors };
  const gap = interiorMedian - plane.c;
  if (gap < 2) return { ...lowResult(gap < -0.5 ? "interior-below" : "agreement"), sectors };
  return {
    confidence: "high",
    elevation: plane.c + 0.08,
    estimated: false,
    reason: "high",
    sectors,
  };
}

function cleanRing(points) {
  const ring = [];
  for (const point of points || []) {
    const x = num(point?.x, NaN);
    const z = num(point?.z, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const prev = ring[ring.length - 1];
    if (prev && Math.hypot(prev.x - x, prev.z - z) < 1e-6) continue;
    ring.push({ x, z });
  }
  if (ring.length > 2) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < 1e-6) ring.pop();
  }
  return ring;
}

function ringArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

function isConvexRing(points) {
  if (!points || points.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const c = points[(i + 2) % points.length];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) < 1e-8) continue;
    const next = Math.sign(cross);
    if (sign === 0) sign = next;
    else if (next !== sign) return false;
  }
  return sign !== 0;
}

function convexHull(points) {
  const unique = [];
  for (const point of points) {
    if (!unique.some((item) => Math.hypot(item.x - point.x, item.z - point.z) < 1e-6)) unique.push(point);
  }
  unique.sort((a, b) => a.x - b.x || a.z - b.z);
  if (unique.length < 3) return unique;
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower = [];
  for (const point of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (let i = unique.length - 1; i >= 0; i -= 1) {
    const point = unique[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function outwardNormal(start, end, cx, cz) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz) || 1;
  let nx = -dz / length;
  let nz = dx / length;
  const midX = (start.x + end.x) / 2;
  const midZ = (start.z + end.z) / 2;
  if (nx * (midX - cx) + nz * (midZ - cz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { nx, nz, dx: dx / length, dz: dz / length, midX, midZ };
}

function offsetConvex(points, margin) {
  const distance = Math.max(0, num(margin, 0));
  if (distance === 0 || points.length < 3) return points.map((point) => ({ x: point.x, z: point.z }));
  const cx = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const cz = points.reduce((sum, point) => sum + point.z, 0) / points.length;
  const lines = points.map((start, index) => {
    const end = points[(index + 1) % points.length];
    const edge = outwardNormal(start, end, cx, cz);
    return {
      px: edge.midX + edge.nx * distance,
      pz: edge.midZ + edge.nz * distance,
      dx: edge.dx,
      dz: edge.dz,
    };
  });
  const vertices = [];
  for (let i = 0; i < lines.length; i += 1) {
    const a = lines[i];
    const b = lines[(i + 1) % lines.length];
    const det = a.dx * b.dz - a.dz * b.dx;
    if (Math.abs(det) < 1e-8) continue;
    const t = ((b.px - a.px) * b.dz - (b.pz - a.pz) * b.dx) / det;
    vertices.push({ x: a.px + a.dx * t, z: a.pz + a.dz * t });
  }
  return vertices.length >= 3 ? vertices : points.map((point) => ({ x: point.x, z: point.z }));
}

function sidePlanes(points) {
  const cx = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const cz = points.reduce((sum, point) => sum + point.z, 0) / points.length;
  const planes = [];
  for (let i = 0; i < points.length; i += 1) {
    const start = points[i];
    const end = points[(i + 1) % points.length];
    const edge = outwardNormal(start, end, cx, cz);
    planes.push({
      normal: { x: edge.nx, y: 0, z: edge.nz },
      constant: -(edge.nx * edge.midX + edge.nz * edge.midZ),
    });
  }
  return planes;
}

/**
 * Convex footprint prism for tile clipping. A concave ring returns no planes:
 * a hull would fill the notch and can hide a neighboring property.
 * Distance is negative inside the prism (the half-space Three.js discards
 * when clipIntersection is on). The bottom plane faces down, so ground below
 * the foundation stays outside the prism.
 */
export function footprintClipPrism({
  rings = [],
  foundationY = 0,
  marginM = 0.6,
  groundClearanceM = 0.15,
  maxHullRatio = 1.5,
} = {}) {
  const cleaned = (rings || []).map(cleanRing).filter((ring) => ring.length >= 3);
  if (!cleaned.length) return { ok: false, reason: "degenerate", planes: null };
  if (cleaned.some((ring) => !isConvexRing(ring))) {
    return { ok: false, reason: "concave", planes: null };
  }
  let shape = cleaned[0];
  let reason = "convex";
  if (cleaned.length > 1) {
    const hull = convexHull(cleaned.flat());
    const base = cleaned.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0);
    const hullArea = Math.abs(ringArea(hull));
    if (base > 0 && hullArea / base <= maxHullRatio && isConvexRing(hull)) {
      shape = hull;
      reason = "combined";
    } else {
      shape = cleaned.reduce((best, ring) => (
        Math.abs(ringArea(ring)) > Math.abs(ringArea(best)) ? ring : best
      ));
      reason = "largest";
    }
  }
  const padded = offsetConvex(shape, marginM);
  if (!isConvexRing(padded)) return { ok: false, reason: "concave", planes: null };
  const planes = sidePlanes(padded);
  const floor = num(foundationY, 0) + num(groundClearanceM, 0.15);
  planes.push({ normal: { x: 0, y: -1, z: 0 }, constant: floor });
  return { ok: true, reason, planes };
}

export function clipPrismContains(planes, point) {
  if (!planes?.length || !point) return false;
  const x = num(point.x, NaN);
  const y = num(point.y, NaN);
  const z = num(point.z, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
  return planes.every((plane) => (
    plane.normal.x * x + plane.normal.y * y + plane.normal.z * z + plane.constant < -1e-6
  ));
}

/** Copy plane values into an existing list so materials keep the same objects. */
export function writeClipPlanes(target, descriptions) {
  const next = descriptions || [];
  target.length = next.length;
  for (let i = 0; i < next.length; i += 1) {
    const plane = target[i] || { normal: { x: 0, y: 0, z: 0 }, constant: 0 };
    plane.normal.x = next[i].normal.x;
    plane.normal.y = next[i].normal.y;
    plane.normal.z = next[i].normal.z;
    plane.constant = next[i].constant;
    target[i] = plane;
  }
  return target;
}

export function assignClipMaterial(material, planes, intersection, store) {
  if (!material || material.userData?.sceneRole === "design") return false;
  if (!store.has(material)) {
    store.set(material, {
      clippingPlanes: material.clippingPlanes ?? null,
      clipIntersection: material.clipIntersection === true,
    });
  }
  material.clippingPlanes = planes;
  material.clipIntersection = intersection === true;
  return true;
}

export function applyGeographicClip(entries, planes, store) {
  let applied = 0;
  const seen = new Set();
  for (const entry of entries || []) {
    if (!entry || entry.design) continue;
    if (seen.has(entry.material)) continue;
    seen.add(entry.material);
    if (assignClipMaterial(entry.material, planes, true, store)) applied += 1;
  }
  return applied;
}

export function restoreClipMaterials(store) {
  for (const [material, prev] of store) {
    material.clippingPlanes = prev.clippingPlanes;
    material.clipIntersection = prev.clipIntersection;
  }
  store.clear();
}

export const DESIGN_CLEARANCE_M = 0.45;
export const DESIGN_CLEARANCE_MAX_M = 1.5;
export const DESIGN_CLEARANCE_CAP_M = 8;
export const DESIGN_GROUND_CLEARANCE_M = 0.15;
export const ISO_CACHE_SUFFIX = "fieldbase-iso-v1";

function pointDistance(a, b) {
  return Math.hypot(num(a?.x) - num(b?.x), num(a?.y) - num(b?.y), num(a?.z) - num(b?.z));
}

/** Horizontal distance outside the architectural shell. Zero when the point is inside. */
export function shellDistance(planes, point) {
  if (!point) return Infinity;
  let outside = 0;
  let seen = false;
  for (const plane of planes || []) {
    if (!plane?.normal || Math.abs(num(plane.normal.y)) > 0.5) continue;
    seen = true;
    const distance = plane.normal.x * num(point.x) + plane.normal.y * num(point.y) + plane.normal.z * num(point.z) + num(plane.constant);
    if (distance > outside) outside = distance;
  }
  return seen ? Math.max(0, outside) : Infinity;
}

/**
 * A geographic fragment is removed only when every condition holds:
 * it covers the design silhouette, it is inside the 8 m cap, it is above
 * the foundation, it is not inside a known neighbor, and it is in front of
 * the design surface within the clearance margin. The cap never grows.
 */
export function discardGeographicFragment({
  camera,
  surface,
  point,
  foundationY = 0,
  shellDistance: distance = Infinity,
  capM = DESIGN_CLEARANCE_CAP_M,
  marginM = DESIGN_CLEARANCE_M,
  groundClearanceM = DESIGN_GROUND_CLEARANCE_M,
  onSilhouette = true,
  insideNeighbor = false,
} = {}) {
  const cap = Math.min(DESIGN_CLEARANCE_CAP_M, num(capM, DESIGN_CLEARANCE_CAP_M));
  const margin = Math.min(DESIGN_CLEARANCE_MAX_M, Math.max(0, num(marginM, DESIGN_CLEARANCE_M)));
  if (!onSilhouette || insideNeighbor || !camera || !surface || !point) return false;
  if (!(num(point.y) > num(foundationY) + num(groundClearanceM, DESIGN_GROUND_CLEARANCE_M))) return false;
  if (!(num(distance, Infinity) <= cap)) return false;
  return pointDistance(camera, point) + 1e-6 < pointDistance(camera, surface) + margin;
}

export function rectsOverlap(a, b) {
  if (!a || !b) return false;
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/** Roof-only depth when a neighbor inside the cap overlaps the design silhouette. */
export function roofOnlyForNeighbors({ designRect, neighbors = [], capM = DESIGN_CLEARANCE_CAP_M } = {}) {
  const cap = Math.min(DESIGN_CLEARANCE_CAP_M, num(capM, DESIGN_CLEARANCE_CAP_M));
  for (const neighbor of neighbors) {
    if (!neighbor?.rect || !(num(neighbor.distance, Infinity) <= cap)) continue;
    if (rectsOverlap(designRect, neighbor.rect)) return true;
  }
  return false;
}

export function chainShaderHook(material, inject) {
  if (!material || material.userData?.sceneRole === "design" || material.userData?.fieldbaseIso) return false;
  if (!material.userData) material.userData = {};
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey;
  material.userData.fieldbaseIso = { previousCompile, previousKey };
  material.onBeforeCompile = function fieldbaseIsoCompile(shader, renderer) {
    if (typeof previousCompile === "function") previousCompile.call(this, shader, renderer);
    inject(shader, renderer);
  };
  material.customProgramCacheKey = function fieldbaseIsoKey() {
    if (typeof previousKey !== "function") return `|${ISO_CACHE_SUFFIX}`;
    const current = this.onBeforeCompile;
    this.onBeforeCompile = previousCompile;
    try {
      return `${previousKey.call(this)}|${ISO_CACHE_SUFFIX}`;
    } finally {
      this.onBeforeCompile = current;
    }
  };
  return true;
}

export function restoreShaderHooks(materials) {
  const list = Array.isArray(materials) ? materials : [];
  for (const material of list) {
    const prev = material?.userData?.fieldbaseIso;
    if (!prev) continue;
    material.onBeforeCompile = prev.previousCompile;
    material.customProgramCacheKey = prev.previousKey;
    delete material.userData.fieldbaseIso;
  }
}

export { INCH_TO_M };
