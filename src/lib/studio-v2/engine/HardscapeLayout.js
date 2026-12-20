/**
 * Pure layout for individual paver units and segmental retaining-wall blocks.
 * No Three.js dependency — unit tests can assert joints, patterns, and courses.
 */

export const PAVER_PATTERNS = Object.freeze([
  "running-bond",
  "herringbone",
  "basket-weave",
  "stacked",
  "modular",
  "cobble",
  "stone",
]);

const UNIT_MATERIALS = new Set([
  "paver-running-bond",
  "paver-herringbone",
  "paver-cobble",
  "paver-stone",
]);

export function isUnitPaverMaterial(materialId) {
  return UNIT_MATERIALS.has(materialId);
}

export function patternForMaterial(materialId) {
  if (materialId === "paver-herringbone") return "herringbone";
  if (materialId === "paver-cobble") return "cobble";
  if (materialId === "paver-stone") return "stone";
  return "running-bond";
}

export function resolvePaverPattern(hs) {
  const explicit = PAVER_PATTERNS.includes(hs?.pattern) ? hs.pattern : null;
  // Older patios stored the schema default "running-bond" even when the material implied another lay.
  if (explicit && explicit !== "running-bond") return explicit;
  const fromMat = patternForMaterial(hs?.materialId);
  if (fromMat !== "running-bond") return fromMat;
  return explicit || "running-bond";
}

export function resolvePaverSpec(hs) {
  const pattern = resolvePaverPattern(hs);
  const scale = clamp(hs?.patternScale ?? 1, 0.75, 1.75);
  const jointM = pattern === "stone" ? 0.01 : pattern === "cobble" ? 0.006 : 0.004;
  let longM = 0.2 * scale;
  let shortM = 0.1 * scale;
  if (pattern === "stone") {
    longM = 0.45 * scale;
    shortM = 0.3 * scale;
  } else if (pattern === "cobble") {
    longM = 0.16 * scale;
    shortM = 0.12 * scale;
  } else if (pattern === "modular") {
    longM = 0.3 * scale;
    shortM = 0.15 * scale;
  }
  return {
    pattern,
    scale,
    longM,
    shortM,
    jointM,
    thicknessM: clamp(hs?.thicknessM ?? 0.08, 0.04, 0.12, 0.06),
    rotationRad: ((hs?.patternRotationDeg || 0) * Math.PI) / 180,
  };
}

export function generateHardscapeUnits(hs) {
  const pts = hs?.points || [];
  if (pts.length < 3 || !isUnitPaverMaterial(hs.materialId)) {
    return { spec: null, field: [], border: [], cuts: [] };
  }
  const spec = resolvePaverSpec(hs);
  const poly = ensureCcw(pts);
  const centroid = polygonCentroid(poly);
  const borderOn = Boolean(hs.border?.enabled);
  const borderW = borderOn ? clamp(hs.border?.widthM ?? 0.2, 0.08, 0.6, 0.2) : 0;
  const bounds = polygonBounds(poly);
  const border = borderOn ? buildSoldierBorder(poly, spec, borderW) : [];
  const offset = choosePatternOffset(spec, bounds, centroid, poly, borderW);
  const laid = layFieldAndCuts(spec, bounds, centroid, poly, borderW, offset);
  absorbSlivers(laid.field, laid.cuts, spec);
  growShortClosers(laid.field, laid.cuts, spec);
  fillConcavePockets(laid.field, laid.cuts, border, poly, spec, borderW);
  keepCutsOffBorder(laid.cuts, border, spec);
  fillConcaveFieldGaps(laid.field, laid.cuts, border, poly, spec, borderW);
  closeConcaveSoldierJoints(laid.field, laid.cuts, border, poly, spec, borderW);
  fillConcaveFieldGaps(laid.field, laid.cuts, border, poly, spec, borderW);
  if (borderW > 0) {
    const corners = [];
    for (let i = 0; i < poly.length; i++) {
      const prev = poly[(i - 1 + poly.length) % poly.length];
      const cur = poly[i];
      const next = poly[(i + 1) % poly.length];
      if (isConcaveVertex(prev, cur, next)) corners.push(cur);
    }
    if (corners.length) {
      const nearCloser = (unit) => corners.some((corner) => Math.hypot(unit.x - corner.x, unit.z - corner.z) < 0.72);
      mergeStackedConcaveClosers(laid.cuts, laid.field, border, spec.jointM, nearCloser);
      absorbConcaveCornerPlugs(laid.cuts, laid.field, border, spec.jointM, nearCloser);
    }
  }
  keepCutsOffBorder(laid.cuts, border, spec);
  return { spec, field: laid.field, border, cuts: laid.cuts };
}

function layFieldAndCuts(spec, bounds, centroid, poly, borderW, offset) {
  const field = [];
  const cuts = [];
  const candidates = patternCandidates(spec, bounds, centroid);
  const maxUnits = 14000;
  let droppedArea = 0;
  for (const cand of candidates) {
    if (field.length + cuts.length >= maxUnits) break;
    const shifted = offset.x || offset.z ? { ...cand, x: cand.x + offset.x, z: cand.z + offset.z } : cand;
    const world = placeCandidate(shifted, centroid, spec.rotationRad);
    const corners = unitCorners(world);
    const inside = corners.map((c) => inField(c, poly, borderW));
    const insideCount = inside.filter(Boolean).length;
    if (insideCount === 4 && inField(world, poly, borderW)) {
      field.push(stampUnit(world, "field"));
      continue;
    }
    if (insideCount === 0 && !corners.some((c) => pointInPolygon(c, poly)) && !pointInPolygon(world, poly)) continue;
    const rawClips = clipUnitToField(world, poly, borderW);
    if (!rawClips.length) continue;
    // Concave field insets are clipped per triangle. Rejoin fragments of one paver
    // so the installed cut is a single piece instead of a diagonal bedding seam.
    for (const rawClip of mergeClipParts(rawClips)) {
      const clipped = cleanCut(rawClip, world);
      if (!clipped || clipped.length < 3) {
        if (rawClip?.length >= 3) droppedArea += Math.abs(signedArea(rawClip));
        continue;
      }
      if (!inClippedField(polygonCentroid(clipped), poly, borderW * 0.92)) continue;
      const placed = describeCut(clipped, world);
      cuts.push({
        points: clipped,
        role: "cut",
        tone: hash01(world.x, world.z, 3),
        lift: 0,
        x: placed.x,
        z: placed.z,
        rot: placed.rot,
        w: placed.w,
        d: placed.d,
        rectangular: placed.rectangular,
      });
    }
  }
  return { field, cuts, droppedArea };
}

function choosePatternOffset(spec, bounds, centroid, poly, borderW) {
  const stepX = spec.longM + spec.jointM;
  const stepZ = spec.shortM + spec.jointM;
  const samples = 7;
  let best = { x: 0, z: 0 };
  let bestScore = -Infinity;
  for (let ix = 0; ix < samples; ix++) {
    for (let iz = 0; iz < samples; iz++) {
      const offset = { x: (ix / samples) * stepX, z: (iz / samples) * stepZ };
      const laid = layFieldAndCuts(spec, bounds, centroid, poly, borderW, offset);
      // Dropped edge pieces used to leave minSpan at 1, so the search preferred open bedding gaps.
      let minSpan = laid.cuts.length || !(laid.droppedArea > 0.004) ? 1 : 0;
      let small = 0;
      let spanSum = 0;
      for (const cut of laid.cuts) {
        const span = cut.w && cut.d ? Math.min(cut.w, cut.d) : cutSpan(cut.points);
        const width = minCutWidth(cut.points);
        minSpan = Math.min(minSpan, span, width);
        spanSum += Math.min(span, width);
        if (span < 0.078 || width < 0.058) small++;
      }
      const avgSpan = laid.cuts.length ? spanSum / laid.cuts.length : laid.droppedArea > 0.004 ? 0.02 : 0.12;
      let stacked = 0;
      for (let i = 0; i < laid.cuts.length; i++) {
        const a = laid.cuts[i];
        if (Math.min(a.w, a.d) >= 0.086) continue;
        for (let j = i + 1; j < laid.cuts.length; j++) {
          const b = laid.cuts[j];
          if (Math.min(b.w, b.d) >= 0.086) continue;
          if (Math.hypot(a.x - b.x, a.z - b.z) < 0.13) stacked++;
        }
      }
      const score = minSpan * 14 + avgSpan * 3.2 - small * 0.7 - stacked * 1.6 + laid.field.length * 0.0003 - (laid.droppedArea || 0) * 48;
      if (score > bestScore) {
        bestScore = score;
        best = offset;
      }
    }
  }
  return best;
}

function cutSpan(points) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return Math.min(maxX - minX, maxZ - minZ);
}

function minCutWidth(points) {
  if (!points || points.length < 3) return 0;
  let minW = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    let maxD = 0;
    for (const p of points) {
      maxD = Math.max(maxD, Math.abs((p.x - a.x) * nx + (p.z - a.z) * nz));
    }
    minW = Math.min(minW, maxD);
  }
  return minW;
}

export function generateRetainingWallUnits(st) {
  const pts = st?.points || [];
  if (pts.length < 2) return { blocks: [], caps: [], courses: 0, courseHM: 0 };
  const heightM = clamp(st.heightM ?? 0.52, 0.2, 3.6, 0.52);
  const thicknessM = clamp(st.thicknessM ?? 0.34, 0.18, 1.2, 0.34);
  const jointM = 0.005;
  const targetCourse = 0.15;
  const courses = Math.max(1, Math.round(heightM / (targetCourse + jointM)));
  const courseHM = (heightM - jointM * Math.max(0, courses - 1)) / courses;
  const blockLen = 0.406;
  const blocks = [];
  const caps = [];
  const capH = 0.064;
  const capOver = 0.03;

  for (let c = 0; c < courses; c++) {
    const y = c * (courseHM + jointM) + courseHM / 2;
    const odd = c % 2 === 1;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) continue;
      const ux = dx / len;
      const uz = dz / len;
      const rot = -Math.atan2(dz, dx);
      const startInset = i > 0 ? thicknessM * 0.5 + jointM : 0;
      const endInset = i < pts.length - 2 ? thicknessM * 0.5 + jointM : 0;
      const usable = len - startInset - endInset;
      if (usable < 0.08) continue;
      const pieces = [];
      let cursor = 0;
      if (odd && usable > blockLen * 0.85) {
        const half = Math.min(blockLen * 0.5, usable);
        pieces.push(half);
        cursor += half + jointM;
      }
      const remain = usable - cursor;
      if (remain > 0.06) {
        const count = Math.max(1, Math.round((remain + jointM) / (blockLen + jointM)));
        const fitted = (remain - jointM * (count - 1)) / count;
        for (let k = 0; k < count; k++) pieces.push(fitted);
      }
      let along = startInset;
      for (const piece of pieces) {
        const x = a.x + ux * (along + piece / 2);
        const z = a.z + uz * (along + piece / 2);
        blocks.push({
          x,
          z,
          y,
          rot,
          w: Math.max(0.06, piece - 0.002),
          h: courseHM - 0.002,
          d: thicknessM,
          tone: hash01(x, z, c + 1),
          course: c,
          kind: "block",
        });
        along += piece + jointM;
      }
    }

    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const corner = pts[i];
      const next = pts[i + 1];
      const rot = -Math.atan2(corner.z - prev.z, corner.x - prev.x);
      blocks.push({
        x: corner.x,
        z: corner.z,
        y,
        rot,
        w: thicknessM,
        h: courseHM - 0.002,
        d: thicknessM,
        tone: hash01(corner.x, corner.z, c + 4),
        course: c,
        kind: "corner",
      });
    }
  }

  if (st.hasCap !== false) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) continue;
      const ux = dx / len;
      const uz = dz / len;
      const rot = -Math.atan2(dz, dx);
      const capLen = 0.4;
      const startInset = i > 0 ? thicknessM * 0.5 + 0.004 : 0;
      const endInset = i < pts.length - 2 ? thicknessM * 0.5 + 0.004 : 0;
      const usable = len - startInset - endInset;
      if (usable < 0.08) continue;
      const count = Math.max(1, Math.round(usable / capLen));
      const fitted = usable / count;
      const capJoint = 0.014;
      for (let k = 0; k < count; k++) {
        const along = startInset + fitted / 2 + k * fitted;
        caps.push({
          x: a.x + ux * along,
          z: a.z + uz * along,
          y: heightM + capH / 2 + 0.002,
          rot,
          w: Math.max(0.08, fitted - capJoint),
          h: capH,
          d: thicknessM + capOver * 2,
          tone: hash01(a.x + along, a.z, 11),
          kind: "cap",
        });
      }
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const corner = pts[i];
      caps.push({
        x: corner.x,
        z: corner.z,
        y: heightM + capH / 2 + 0.002,
        rot: -Math.atan2(corner.z - prev.z, corner.x - prev.x),
        w: thicknessM + capOver * 2,
        h: capH,
        d: thicknessM + capOver * 2,
        tone: hash01(corner.x, corner.z, 15),
        kind: "cap-corner",
      });
    }
  }

  return { blocks, caps, courses, courseHM, heightM, thicknessM };
}

function patternCandidates(spec, bounds, centroid) {
  const pad = Math.max(spec.longM, spec.shortM) * 3 + 0.4;
  const minX = bounds.minX - pad;
  const maxX = bounds.maxX + pad;
  const minZ = bounds.minZ - pad;
  const maxZ = bounds.maxZ + pad;
  if (spec.pattern === "herringbone") return herringbone(spec, minX, maxX, minZ, maxZ);
  if (spec.pattern === "basket-weave") return basketWeave(spec, minX, maxX, minZ, maxZ);
  if (spec.pattern === "modular") return modular(spec, minX, maxX, minZ, maxZ);
  if (spec.pattern === "stacked") return bond(spec, minX, maxX, minZ, maxZ, 0);
  if (spec.pattern === "stone") return bond(spec, minX, maxX, minZ, maxZ, 0.5);
  if (spec.pattern === "cobble") return cobble(spec, minX, maxX, minZ, maxZ);
  return bond(spec, minX, maxX, minZ, maxZ, 0.5);
}

function bond(spec, minX, maxX, minZ, maxZ, stagger) {
  const stepX = spec.longM + spec.jointM;
  const stepZ = spec.shortM + spec.jointM;
  const units = [];
  const row0 = Math.floor(minZ / stepZ) - 1;
  const row1 = Math.ceil(maxZ / stepZ) + 1;
  for (let row = row0; row <= row1; row++) {
    const z = row * stepZ;
    const offset = (row % 2 === 0 ? 0 : stagger) * stepX;
    const col0 = Math.floor((minX - offset) / stepX) - 1;
    const col1 = Math.ceil((maxX - offset) / stepX) + 1;
    for (let col = col0; col <= col1; col++) {
      units.push({ x: col * stepX + offset, z, rot: 0, w: spec.longM, d: spec.shortM });
    }
  }
  return units;
}

function cobble(spec, minX, maxX, minZ, maxZ) {
  const units = bond(spec, minX, maxX, minZ, maxZ, 0.5);
  for (const u of units) {
    const j = hash01(u.x, u.z, 2);
    u.rot = (j - 0.5) * 0.04;
    u.w *= 0.96 + hash01(u.x, u.z, 5) * 0.06;
    u.d *= 0.96 + hash01(u.x, u.z, 6) * 0.06;
  }
  return units;
}

function herringbone(spec, minX, maxX, minZ, maxZ) {
  // 90° herringbone lattice: origin (L*i - W*j, L*i + W*j), horizontal then vertical.
  const L = spec.longM + spec.jointM;
  const W = spec.shortM + spec.jointM;
  const units = [];
  const span = Math.hypot(maxX - minX, maxZ - minZ) + L * 4;
  const n = Math.ceil(span / Math.min(L, W)) + 4;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const ox = L * i - W * j;
      const oz = L * i + W * j;
      if (ox < minX - L * 2 || ox > maxX + L * 2 || oz < minZ - L * 2 || oz > maxZ + L * 2) continue;
      units.push({
        x: ox + L / 2,
        z: oz + W / 2,
        rot: 0,
        w: spec.longM,
        d: spec.shortM,
      });
      units.push({
        x: ox + L + W / 2,
        z: oz + L / 2,
        rot: Math.PI / 2,
        w: spec.longM,
        d: spec.shortM,
      });
    }
  }
  return units;
}

function basketWeave(spec, minX, maxX, minZ, maxZ) {
  const slot = spec.shortM + spec.jointM;
  const mod = slot * 2;
  const units = [];
  const c0 = Math.floor(minX / mod) - 2;
  const c1 = Math.ceil(maxX / mod) + 2;
  const r0 = Math.floor(minZ / mod) - 2;
  const r1 = Math.ceil(maxZ / mod) + 2;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const ox = c * mod;
      const oz = r * mod;
      const horizontal = ((c + r) & 1) === 0;
      if (horizontal) {
        units.push({ x: ox + spec.longM / 2, z: oz + slot * 0.5, rot: 0, w: spec.longM, d: spec.shortM });
        units.push({ x: ox + spec.longM / 2, z: oz + slot * 1.5, rot: 0, w: spec.longM, d: spec.shortM });
      } else {
        units.push({ x: ox + slot * 0.5, z: oz + spec.longM / 2, rot: Math.PI / 2, w: spec.longM, d: spec.shortM });
        units.push({ x: ox + slot * 1.5, z: oz + spec.longM / 2, rot: Math.PI / 2, w: spec.longM, d: spec.shortM });
      }
    }
  }
  return units;
}

function modular(spec, minX, maxX, minZ, maxZ) {
  const mod = spec.longM + spec.shortM + spec.jointM * 2;
  const units = [];
  const c0 = Math.floor(minX / mod) - 2;
  const c1 = Math.ceil(maxX / mod) + 2;
  const r0 = Math.floor(minZ / mod) - 2;
  const r1 = Math.ceil(maxZ / mod) + 2;
  const j = spec.jointM;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const ox = c * mod;
      const oz = r * mod;
      const flip = ((c + r) & 1) === 1;
      if (!flip) {
        units.push({ x: ox + spec.longM / 2, z: oz + spec.longM / 2, rot: 0, w: spec.longM, d: spec.longM });
        units.push({ x: ox + spec.longM + j + spec.shortM / 2, z: oz + spec.longM / 2, rot: 0, w: spec.shortM, d: spec.longM });
        units.push({ x: ox + spec.longM / 2, z: oz + spec.longM + j + spec.shortM / 2, rot: 0, w: spec.longM, d: spec.shortM });
        units.push({
          x: ox + spec.longM + j + spec.shortM / 2,
          z: oz + spec.longM + j + spec.shortM / 2,
          rot: 0,
          w: spec.shortM,
          d: spec.shortM,
        });
      } else {
        units.push({ x: ox + spec.shortM / 2, z: oz + spec.shortM / 2, rot: 0, w: spec.shortM, d: spec.shortM });
        units.push({ x: ox + spec.shortM + j + spec.longM / 2, z: oz + spec.shortM / 2, rot: 0, w: spec.longM, d: spec.shortM });
        units.push({ x: ox + spec.shortM / 2, z: oz + spec.shortM + j + spec.longM / 2, rot: 0, w: spec.shortM, d: spec.longM });
        units.push({
          x: ox + spec.shortM + j + spec.longM / 2,
          z: oz + spec.shortM + j + spec.longM / 2,
          rot: 0,
          w: spec.longM,
          d: spec.longM,
        });
      }
    }
  }
  return units;
}

function buildSoldierBorder(poly, spec, borderW) {
  const units = [];
  const depth = borderW;
  const along = spec.pattern === "stone" ? Math.min(spec.shortM, 0.22) : spec.shortM;
  const step = along + spec.jointM;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < depth * 1.15) continue;
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const inward = inwardSign(nx, nz, poly, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
    const ix = nx * inward;
    const iz = nz * inward;
    const rot = Math.atan2(-iz, ix);
    const prev = poly[(i - 1 + n) % n];
    const next = poly[(i + 2) % n];
    // Both convex and concave corners reserve a square closer so soldier courses
    // stop cleanly instead of overlapping the re-entrant joint.
    const start = depth + spec.jointM * (isConcaveVertex(prev, a, b) ? 1 : 2);
    const end = len - (depth + spec.jointM * (isConcaveVertex(a, b, next) ? 1 : 2));
    const span = end - start;
    if (span < along * 0.6) continue;
    const count = Math.max(1, Math.floor((span + spec.jointM) / step));
    const fitted = (span - spec.jointM * (count - 1)) / count;
    for (let k = 0; k < count; k++) {
      const t = start + fitted / 2 + k * (fitted + spec.jointM);
      const x = a.x + ux * t + ix * (depth / 2);
      const z = a.z + uz * t + iz * (depth / 2);
      units.push({
        x,
        z,
        rot,
        w: depth - spec.jointM,
        d: fitted,
        role: "border",
        tone: hash01(x, z, 8),
        lift: 0,
      });
    }
  }
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    for (const corner of cornerSquares(prev, cur, next, poly, depth, spec.jointM, isConcaveVertex(prev, cur, next))) {
      units.push(corner);
    }
  }
  return units;
}

function isConcaveVertex(prev, cur, next) {
  const cross = (cur.x - prev.x) * (next.z - cur.z) - (cur.z - prev.z) * (next.x - cur.x);
  return cross < -1e-8;
}

function makeCornerUnit(x, z, rot, depth, jointM) {
  return {
    x,
    z,
    rot,
    w: depth - jointM * 0.5,
    d: depth - jointM * 0.5,
    role: "corner",
    tone: hash01(x, z, 12),
    lift: 0,
  };
}

function cornerSquares(prev, cur, next, poly, depth, jointM, concave = false) {
  const e1x = cur.x - prev.x;
  const e1z = cur.z - prev.z;
  const e2x = next.x - cur.x;
  const e2z = next.z - cur.z;
  const l1 = Math.hypot(e1x, e1z) || 1;
  const l2 = Math.hypot(e2x, e2z) || 1;
  const in1 = inwardNormal(e1x / l1, e1z / l1, poly, cur);
  const in2 = inwardNormal(e2x / l2, e2z / l2, poly, cur);
  const rot = Math.atan2(-in1.z, in1.x);
  const squares = [];
  const inset = depth / 2 - jointM * 0.25;
  const primary = {
    x: cur.x + (in1.x + in2.x) * inset,
    z: cur.z + (in1.z + in2.z) * inset,
  };
  if (pointInPolygon(primary, poly)) squares.push(makeCornerUnit(primary.x, primary.z, rot, depth, jointM));
  if (concave) {
    // A re-entrant corner occupies two interior squares. One diagonal closer leaves a bedding notch.
    const wings = [
      { x: cur.x + in1.x * inset - in2.x * inset, z: cur.z + in1.z * inset - in2.z * inset },
      { x: cur.x + in2.x * inset - in1.x * inset, z: cur.z + in2.z * inset - in1.z * inset },
    ];
    for (const wing of wings) {
      if (!pointInPolygon(wing, poly)) continue;
      if (squares.some((s) => Math.hypot(s.x - wing.x, s.z - wing.z) < 0.04)) continue;
      squares.push(makeCornerUnit(wing.x, wing.z, rot, depth, jointM));
    }
  }
  return squares;
}

function inwardSign(nx, nz, poly, at) {
  const c = polygonCentroid(poly);
  return (c.x - at.x) * nx + (c.z - at.z) * nz >= 0 ? 1 : -1;
}

function inwardNormal(ux, uz, poly, at) {
  const nx = -uz;
  const nz = ux;
  const sign = inwardSign(nx, nz, poly, at);
  return { x: nx * sign, z: nz * sign };
}

function placeCandidate(cand, centroid, rotationRad) {
  if (!rotationRad) return { ...cand };
  const dx = cand.x - centroid.x;
  const dz = cand.z - centroid.z;
  const c = Math.cos(rotationRad);
  const s = Math.sin(rotationRad);
  return {
    ...cand,
    // Match Three.js rotation.y so layout corners agree with the rendered instances.
    x: centroid.x + dx * c + dz * s,
    z: centroid.z - dx * s + dz * c,
    rot: (cand.rot || 0) - rotationRad,
  };
}

function stampUnit(world, role) {
  return {
    x: world.x,
    z: world.z,
    rot: world.rot || 0,
    w: world.w,
    d: world.d,
    role,
    tone: hash01(world.x, world.z, 1),
    lift: (hash01(world.x, world.z, 7) - 0.5) * 0.0015,
  };
}

function unitCorners(u) {
  const hw = u.w / 2;
  const hd = u.d / 2;
  const c = Math.cos(u.rot || 0);
  const s = Math.sin(u.rot || 0);
  const local = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, lz]) => ({
    x: u.x + lx * c + lz * s,
    z: u.z - lx * s + lz * c,
  }));
}

function inField(p, poly, borderW) {
  if (!inClippedField(p, poly, borderW)) return false;
  // Segment distance underestimates the soldier band at a re-entrant corner,
  // which let full field pavers sit in the concave notch.
  return !inConcaveSoldierBand(p, poly, borderW);
}

function inClippedField(p, poly, borderW) {
  if (!pointInPolygon(p, poly)) return false;
  if (borderW <= 0) return true;
  return distToEdges(p, poly) >= borderW + 0.002;
}

function inConcaveSoldierBand(p, poly, borderW) {
  const n = poly.length;
  const limit = borderW + 0.002;
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    if (!isConcaveVertex(prev, cur, next)) continue;
    if (Math.hypot(p.x - cur.x, p.z - cur.z) > borderW * 1.75) continue;
    if (distToLine(p, prev, cur) < limit || distToLine(p, cur, next) < limit) return true;
  }
  return false;
}

function distToLine(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1e-12;
  return Math.abs((p.x - a.x) * dz - (p.z - a.z) * dx) / len;
}

function cleanCut(points, unit) {
  if (!points || points.length < 3) return null;
  let pts = dropCollinear(dedupePoints(points));
  if (pts.length < 3) return null;
  const c = Math.cos(-(unit.rot || 0));
  const s = Math.sin(-(unit.rot || 0));
  const local = pts.map((p) => {
    const dx = p.x - unit.x;
    const dz = p.z - unit.z;
    return { x: dx * c + dz * s, z: -dx * s + dz * c };
  });
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of local) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const area = Math.abs(signedArea(local));
  // Keep short edge closers. Dropping 20 mm remainders left open bedding beside the soldier course.
  if (Math.min(width, depth) < 0.018 || area < 0.0016) return null;
  if (minCutWidth(pts) < 0.016) return null;
  // Snap near-rectangular saw cuts so patio edges read as installed pieces, not shards.
  if (area / Math.max(1e-6, width * depth) >= 0.88) {
    const rect = [
      { x: minX, z: minZ },
      { x: maxX, z: minZ },
      { x: maxX, z: maxZ },
      { x: minX, z: maxZ },
    ];
    const rc = Math.cos(unit.rot || 0);
    const rs = Math.sin(unit.rot || 0);
    return rect.map((p) => ({
      x: unit.x + p.x * rc + p.z * rs,
      z: unit.z - p.x * rs + p.z * rc,
    }));
  }
  return pts;
}

function rectPoints(unit) {
  return unitCorners(unit).map((p) => ({ x: p.x, z: p.z }));
}

function axisAligned(rot) {
  return Math.abs(Math.sin((rot || 0) * 2)) < 0.08;
}

function unitAabb(unit) {
  const corners = unit.points?.length >= 3 ? unit.points : unitCorners(unit);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of corners) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minZ, maxZ, w: maxX - minX, d: maxZ - minZ };
}

function absorbSlivers(field, cuts, spec) {
  const minSpan = 0.058;
  const joint = spec.jointM || 0.004;
  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i];
    if (!axisAligned(cut.rot) || Math.min(cut.w, cut.d) >= minSpan) continue;
    const cutBox = unitAabb(cut);
    const thinX = cutBox.w <= cutBox.d;
    let neighbor = null;
    let neighborKind = null;
    let neighborIndex = -1;
    let neighborDist = Infinity;
    const consider = (unit, kind, index) => {
      if (!unit || unit === cut || !axisAligned(unit.rot)) return;
      const box = unitAabb(unit);
      const overlapBand = thinX
        ? Math.min(box.maxZ, cutBox.maxZ) - Math.max(box.minZ, cutBox.minZ)
        : Math.min(box.maxX, cutBox.maxX) - Math.max(box.minX, cutBox.minX);
      if (overlapBand < 0.04) return;
      const gap = thinX
        ? Math.min(Math.abs(box.maxX - cutBox.minX), Math.abs(cutBox.maxX - box.minX))
        : Math.min(Math.abs(box.maxZ - cutBox.minZ), Math.abs(cutBox.maxZ - box.minZ));
      if (gap > joint + 0.016) return;
      const dist = Math.hypot(unit.x - cut.x, unit.z - cut.z);
      if (dist < neighborDist) {
        neighborDist = dist;
        neighbor = unit;
        neighborKind = kind;
        neighborIndex = index;
      }
    };
    for (let f = 0; f < field.length; f++) consider(field[f], "field", f);
    for (let c = 0; c < cuts.length; c++) consider(cuts[c], "cut", c);
    if (!neighbor) continue;
    const neighborBox = unitAabb(neighbor);
    const neighborSpan = thinX ? neighborBox.w : neighborBox.d;
    const span = thinX ? cutBox.w : cutBox.d;
    if (neighborSpan < 0.07) continue;
    const combined = neighborSpan + joint + span;
    const nextCut = Math.max(minSpan, Math.min((combined - joint) * 0.5, combined - joint - minSpan));
    const nextNeighbor = combined - joint - nextCut;
    if (nextNeighbor + 0.001 < minSpan || nextCut + 0.001 < minSpan) continue;
    const cutOnPositive = thinX ? cutBox.minX >= neighborBox.maxX - 0.002 : cutBox.minZ >= neighborBox.maxZ - 0.002;
    const outerNeighbor = thinX
      ? cutOnPositive
        ? neighborBox.minX
        : neighborBox.maxX
      : cutOnPositive
        ? neighborBox.minZ
        : neighborBox.maxZ;
    const outerCut = thinX ? (cutOnPositive ? cutBox.maxX : cutBox.minX) : cutOnPositive ? cutBox.maxZ : cutBox.minZ;
    const dir = cutOnPositive ? 1 : -1;
    const neighborCenter = outerNeighbor + dir * (nextNeighbor / 2);
    const cutCenter = outerCut - dir * (nextCut / 2);
    const shortened = {
      ...neighbor,
      x: thinX ? neighborCenter : neighbor.x,
      z: thinX ? neighbor.z : neighborCenter,
      w: thinX ? nextNeighbor : neighborBox.w,
      d: thinX ? neighborBox.d : nextNeighbor,
      rot: 0,
    };
    if (neighborKind === "field") {
      field.splice(neighborIndex, 1);
      cuts.push({
        points: rectPoints({ ...shortened, rot: 0 }),
        role: "cut",
        tone: shortened.tone ?? hash01(shortened.x, shortened.z, 3),
        lift: 0,
        x: shortened.x,
        z: shortened.z,
        rot: 0,
        w: shortened.w,
        d: shortened.d,
        rectangular: true,
      });
    } else {
      neighbor.x = shortened.x;
      neighbor.z = shortened.z;
      neighbor.w = shortened.w;
      neighbor.d = shortened.d;
      neighbor.rot = 0;
      neighbor.points = rectPoints({ ...shortened, rot: 0 });
      neighbor.rectangular = true;
    }
    cut.x = thinX ? cutCenter : cut.x;
    cut.z = thinX ? cut.z : cutCenter;
    cut.w = thinX ? nextCut : cutBox.w;
    cut.d = thinX ? cutBox.d : nextCut;
    cut.rot = 0;
    cut.points = rectPoints({ x: cut.x, z: cut.z, w: cut.w, d: cut.d, rot: 0 });
    cut.rectangular = true;
  }
}

function unitCoversPoint(unit, p, pad = 0.003) {
  if (unit.points?.length >= 3) {
    if (pointInPolygon(p, unit.points)) return true;
    return (
      pointInPolygon({ x: p.x + pad, z: p.z }, unit.points) ||
      pointInPolygon({ x: p.x - pad, z: p.z }, unit.points) ||
      pointInPolygon({ x: p.x, z: p.z + pad }, unit.points) ||
      pointInPolygon({ x: p.x, z: p.z - pad }, unit.points)
    );
  }
  const c = Math.cos(unit.rot || 0);
  const s = Math.sin(unit.rot || 0);
  const dx = p.x - unit.x;
  const dz = p.z - unit.z;
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  return Math.abs(lx) <= (unit.w || 0) / 2 + pad && Math.abs(lz) <= (unit.d || 0) / 2 + pad;
}

function fillConcaveFieldGaps(field, cuts, border, poly, spec, borderW) {
  if (borderW <= 0) return;
  const joint = spec.jointM || 0.004;
  const units = () => [...field, ...cuts, ...border];
  for (let i = 0; i < poly.length; i++) {
    const prev = poly[(i - 1 + poly.length) % poly.length];
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    if (!isConcaveVertex(prev, cur, next)) continue;
    const holes = [];
    // The absorbed closer course can leave a pocket past 0.42 m from the re-entrant vertex.
    for (let x = cur.x - 0.78; x <= cur.x + 0.78; x += 0.006) {
      for (let z = cur.z - 0.78; z <= cur.z + 0.78; z += 0.006) {
        const p = { x, z };
        if (!pointInPolygon(p, poly)) continue;
        // Distance-to-edge underestimates the re-entrant pocket, so keep samples
        // that sit outside the soldier units even when they are near a patio edge.
        if (border.some((unit) => unitCoversPoint(unit, p, 0.008))) continue;
        if (units().some((unit) => unitCoversPoint(unit, p, 0.008))) continue;
        holes.push(p);
      }
    }
    if (holes.length < 4) continue;
    const unused = holes.map(() => true);
    for (let h = 0; h < holes.length; h++) {
      if (!unused[h]) continue;
      const cluster = [holes[h]];
      const members = [h];
      unused[h] = false;
      for (let c = 0; c < cluster.length; c++) {
        for (let n = 0; n < holes.length; n++) {
          if (!unused[n]) continue;
          if (Math.hypot(holes[n].x - cluster[c].x, holes[n].z - cluster[c].z) > 0.01) continue;
          unused[n] = false;
          cluster.push(holes[n]);
          members.push(n);
        }
      }
      if (cluster.length < 4) continue;
      let seed = cluster[0];
      let best = -1;
      for (const p of cluster) {
        let nearest = Infinity;
        for (const unit of units()) {
          const box = unitAabb(unit);
          const dx = p.x < box.minX ? box.minX - p.x : p.x > box.maxX ? p.x - box.maxX : 0;
          const dz = p.z < box.minZ ? box.minZ - p.z : p.z > box.maxZ ? p.z - box.maxZ : 0;
          nearest = Math.min(nearest, Math.hypot(dx, dz));
        }
        if (nearest > best) {
          best = nearest;
          seed = p;
        }
      }
      const placed = growCloserFromSeed(seed, units(), joint);
      if (!placed || !cluster.some((p) => unitCoversPoint(placed, p, 0.002))) {
        for (const n of members) unused[n] = true;
        unused[h] = false;
        continue;
      }
      placed.points = rectPoints(placed);
      cuts.push(placed);
    }
  }
}

function growCloserFromSeed(seed, units, joint) {
  const placed = {
    x: seed.x,
    z: seed.z,
    rot: 0,
    w: 0.016,
    d: 0.016,
    role: "cut",
    rectangular: true,
    tone: hash01(seed.x, seed.z, 19),
    lift: 0,
  };
  if (units.some((unit) => aabbOverlap(placed, unit, joint * 0.25))) return null;
  const step = 0.004;
  for (let i = 0; i < 24; i++) {
    let grew = false;
    for (const dir of ["+x", "-x", "+z", "-z"]) {
      const trial = { ...placed };
      if (dir === "+x") {
        trial.w += step;
        trial.x += step / 2;
      } else if (dir === "-x") {
        trial.w += step;
        trial.x -= step / 2;
      } else if (dir === "+z") {
        trial.d += step;
        trial.z += step / 2;
      } else {
        trial.d += step;
        trial.z -= step / 2;
      }
      if (trial.w > 0.16 || trial.d > 0.16) continue;
      if (units.some((unit) => aabbOverlap(trial, unit, joint * 0.2))) continue;
      placed.x = trial.x;
      placed.z = trial.z;
      placed.w = trial.w;
      placed.d = trial.d;
      grew = true;
    }
    if (!grew) break;
  }
  if (placed.w < 0.028 || placed.d < 0.028) return null;
  return placed;
}

function closeConcaveSoldierJoints(field, cuts, border, poly, spec, borderW) {
  if (borderW <= 0) return;
  const joint = spec.jointM || 0.004;
  const corners = [];
  for (let i = 0; i < poly.length; i++) {
    const prev = poly[(i - 1 + poly.length) % poly.length];
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    if (isConcaveVertex(prev, cur, next)) corners.push(cur);
  }
  if (!corners.length) return;
  const nearCorner = (unit) => corners.some((corner) => Math.hypot(unit.x - corner.x, unit.z - corner.z) < 0.46);
  // Grow nearby cuts toward the soldier and neighboring cuts, leaving only the joint.
  for (const cut of cuts) {
    if (!nearCorner(cut) || !axisAligned(cut.rot)) continue;
    growUnitToNeighbors(cut, [...cuts, ...border], joint, 0.05);
    cut.points = rectPoints(cut);
  }
  keepCutsOffBorder(cuts, border, spec);
  absorbCornerPlugs(cuts, field, border, joint, nearCorner);
  snapConcaveClosers(cuts, field, border, joint, nearCorner);
  keepCutsOffBorder(cuts, border, spec);
  settleConcaveCornerCuts(field, cuts, border, joint, nearCorner);
  squareConcaveCloserCourse(field, cuts, border, joint, nearCorner);
  absorbConcaveSoldierSlivers(field, cuts, border, joint, nearCorner);
  const nearCloser = (unit) => corners.some((corner) => Math.hypot(unit.x - corner.x, unit.z - corner.z) < 0.72);
  splitGrownClosersToCourse(cuts, border, joint, nearCloser);
  mergeConcaveCloserPairs(cuts, field, border, joint, nearCloser);
  alignConcaveRemainderCuts(cuts, field, border, joint, nearCloser);
  mergeStackedConcaveClosers(cuts, field, border, joint, nearCloser);
  absorbConcaveCornerPlugs(cuts, field, border, joint, nearCloser);
  keepCutsOffBorder(cuts, border, spec);
}

function mergeStackedConcaveClosers(cuts, field, border, joint, nearCorner) {
  const sides = [
    { axis: "z", sign: 1 },
    { axis: "z", sign: -1 },
    { axis: "x", sign: 1 },
    { axis: "x", sign: -1 },
  ];
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < cuts.length && !merged; i++) {
      const a = cuts[i];
      if (!nearCorner(a) || !axisAligned(a.rot) || Math.min(a.w, a.d) >= 0.09) continue;
      for (let j = i + 1; j < cuts.length; j++) {
        const b = cuts[j];
        if (!nearCorner(b) || !axisAligned(b.rot) || Math.min(b.w, b.d) >= 0.09) continue;
        const stackedZ = Math.abs(a.x - b.x) < 0.014 && Math.abs(a.w - b.w) < 0.024;
        const stackedX = Math.abs(a.z - b.z) < 0.014 && Math.abs(a.d - b.d) < 0.024;
        if (!stackedZ && !stackedX) continue;
        if (aabbGap(a, b) > joint + 0.014) continue;
        const box = unionAabb(a, b);
        if (stackedZ && (box.d > 0.168 || box.w > 0.22)) continue;
        if (stackedX && (box.w > 0.168 || box.d > 0.22)) continue;
        const candidate = {
          x: (box.minX + box.maxX) / 2,
          z: (box.minZ + box.maxZ) / 2,
          w: box.w,
          d: box.d,
          rot: 0,
        };
        const reachesSoldier = sides.some((side) => border.some((unit) => soldierNearSide(candidate, unit, side)));
        if (!reachesSoldier) continue;
        const others = [...field, ...border, ...cuts.filter((unit) => unit !== a && unit !== b)];
        if (others.some((unit) => aabbOverlap(candidate, unit, joint * 0.35))) continue;
        a.x = candidate.x;
        a.z = candidate.z;
        a.w = candidate.w;
        a.d = candidate.d;
        a.rot = 0;
        a.rectangular = true;
        a.points = rectPoints(a);
        cuts.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
}

function absorbConcaveCornerPlugs(cuts, field, border, joint, nearCorner) {
  for (let i = cuts.length - 1; i >= 0; i--) {
    const plug = cuts[i];
    if (!nearCorner(plug) || !axisAligned(plug.rot)) continue;
    if (Math.min(plug.w, plug.d) >= 0.07 || Math.max(plug.w, plug.d) > 0.12) continue;
    let host = null;
    let hostKind = "cut";
    let best = Infinity;
    const consider = (unit, kind) => {
      if (unit === plug || !axisAligned(unit.rot || 0)) return;
      const sameCourse =
        (Math.abs(unit.z - plug.z) < 0.02 && Math.abs((unit.d || 0) - plug.d) < 0.03) ||
        (Math.abs(unit.x - plug.x) < 0.02 && Math.abs((unit.w || 0) - plug.w) < 0.03);
      if (!sameCourse) return;
      const gap = aabbGap(plug, unit);
      if (gap > joint + 0.012 || gap >= best) return;
      host = unit;
      hostKind = kind;
      best = gap;
    };
    for (const cut of cuts) consider(cut, "cut");
    for (const unit of field) consider(unit, "field");
    if (!host) continue;
    const box = unionAabb(plug, host);
    if (box.w > 0.27 || box.d > 0.13 || box.w < 0.08 || box.d < 0.06) continue;
    const candidate = {
      x: (box.minX + box.maxX) / 2,
      z: (box.minZ + box.maxZ) / 2,
      w: box.w,
      d: box.d,
      rot: 0,
    };
    const others = [...field, ...border, ...cuts].filter((unit) => unit !== plug && unit !== host);
    if (others.some((unit) => aabbOverlap(candidate, unit, joint * 0.35))) continue;
    if (hostKind === "field") {
      const index = field.indexOf(host);
      if (index >= 0) field.splice(index, 1);
      cuts.push({
        ...candidate,
        role: "cut",
        rectangular: true,
        tone: host.tone ?? plug.tone ?? 0.5,
        lift: 0,
        points: rectPoints(candidate),
      });
    } else {
      host.x = candidate.x;
      host.z = candidate.z;
      host.w = candidate.w;
      host.d = candidate.d;
      host.rot = 0;
      host.rectangular = true;
      host.points = rectPoints(host);
    }
    cuts.splice(i, 1);
  }
}

function splitGrownClosersToCourse(cuts, border, joint, nearCorner) {
  const sides = [
    { axis: "z", sign: 1 },
    { axis: "z", sign: -1 },
    { axis: "x", sign: 1 },
    { axis: "x", sign: -1 },
  ];
  const additions = [];
  for (const cut of cuts) {
    if (!nearCorner(cut) || !axisAligned(cut.rot)) continue;
    const side = sides.find((candidate) => border.some((unit) => soldierNearSide(cut, unit, candidate)));
    if (!side) continue;
    const box = unitAabb(cut);
    const span = side.axis === "z" ? box.d : box.w;
    if (span < 0.11) continue;
    const course = 0.076;
    let minX = box.minX;
    let maxX = box.maxX;
    let minZ = box.minZ;
    let maxZ = box.maxZ;
    let rest = null;
    if (side.axis === "z" && side.sign > 0 && maxZ - minZ - course > joint + 0.05) {
      rest = { minX, maxX, minZ, maxZ: maxZ - course - joint };
      minZ = rest.maxZ + joint;
    } else if (side.axis === "z" && side.sign < 0 && maxZ - minZ - course > joint + 0.05) {
      rest = { minX, maxX, minZ: minZ + course + joint, maxZ };
      maxZ = rest.minZ - joint;
    } else if (side.axis === "x" && side.sign > 0 && maxX - minX - course > joint + 0.05) {
      rest = { minX, maxX: maxX - course - joint, minZ, maxZ };
      minX = rest.maxX + joint;
    } else if (side.axis === "x" && side.sign < 0 && maxX - minX - course > joint + 0.05) {
      rest = { minX: minX + course + joint, maxX, minZ, maxZ };
      maxX = rest.minX - joint;
    }
    if (!rest) continue;
    const restW = rest.maxX - rest.minX;
    const restD = rest.maxZ - rest.minZ;
    if (restW < 0.05 || restD < 0.05) continue;
    cut.x = (minX + maxX) / 2;
    cut.z = (minZ + maxZ) / 2;
    cut.w = maxX - minX;
    cut.d = maxZ - minZ;
    cut.rot = 0;
    cut.rectangular = true;
    cut.points = rectPoints(cut);
    additions.push({
      x: (rest.minX + rest.maxX) / 2,
      z: (rest.minZ + rest.maxZ) / 2,
      rot: 0,
      w: restW,
      d: restD,
      role: "cut",
      rectangular: true,
      tone: cut.tone ?? 0.5,
      lift: 0,
      points: rectPoints({ x: (rest.minX + rest.maxX) / 2, z: (rest.minZ + rest.maxZ) / 2, w: restW, d: restD, rot: 0 }),
    });
  }
  cuts.push(...additions);
}

function mergeConcaveCloserPairs(cuts, field, border, joint, nearCorner) {
  const sides = [
    { axis: "z", sign: 1 },
    { axis: "z", sign: -1 },
    { axis: "x", sign: 1 },
    { axis: "x", sign: -1 },
  ];
  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i];
    if (!nearCorner(cut) || !axisAligned(cut.rot)) continue;
    const side = sides.find((candidate) => border.some((unit) => soldierNearSide(cut, unit, candidate)));
    if (!side) continue;
    const cutBox = unitAabb(cut);
    const cutThin = side.axis === "x" ? cutBox.w < 0.092 : cutBox.d < 0.092;
    if (!cutThin) continue;
    let partnerIndex = -1;
    for (let j = 0; j < cuts.length; j++) {
      if (j === i) continue;
      const other = cuts[j];
      if (!nearCorner(other) || !axisAligned(other.rot)) continue;
      const otherBox = unitAabb(other);
      const otherThin = side.axis === "x" ? otherBox.w < 0.092 : otherBox.d < 0.092;
      if (!otherThin) continue;
      const sameCourse =
        side.axis === "x"
          ? Math.abs(cut.z - other.z) < 0.02 && Math.abs(cut.d - other.d) < 0.03
          : Math.abs(cut.x - other.x) < 0.02 && Math.abs(cut.w - other.w) < 0.03;
      if (!sameCourse || aabbGap(cut, other) > joint + 0.012) continue;
      partnerIndex = j;
      break;
    }
    if (partnerIndex < 0) continue;
    const partner = cuts[partnerIndex];
    const merged = unionAabb(cut, partner);
    if (merged.w > 0.205 || merged.d > 0.125) continue;
    if (merged.w < 0.09 || merged.d < 0.06) continue;
    const candidate = {
      x: (merged.minX + merged.maxX) / 2,
      z: (merged.minZ + merged.maxZ) / 2,
      w: merged.w,
      d: merged.d,
      rot: 0,
    };
    const mergedReachesSoldier = border.some((unit) => soldierNearSide(candidate, unit, side));
    if (!mergedReachesSoldier) continue;
    const others = [...field, ...border, ...cuts.filter((unit) => unit !== cut && unit !== partner)];
    if (others.some((unit) => aabbOverlap(candidate, unit, joint * 0.35))) continue;
    cut.x = candidate.x;
    cut.z = candidate.z;
    cut.w = candidate.w;
    cut.d = candidate.d;
    cut.rot = 0;
    cut.rectangular = true;
    cut.points = rectPoints(cut);
    cuts.splice(partnerIndex, 1);
    if (partnerIndex < i) i--;
    i--;
  }
}

function alignConcaveRemainderCuts(cuts, field, border, joint, nearCorner) {
  // Split leftover corner plugs onto the closer-course grid, then merge them into that course.
  for (let i = cuts.length - 1; i >= 0; i--) {
    const plug = cuts[i];
    if (!nearCorner(plug) || !axisAligned(plug.rot)) continue;
    if (Math.min(plug.w, plug.d) > 0.082 || Math.max(plug.w, plug.d) > 0.13) continue;
    const plugBox = unitAabb(plug);
    const hosts = cuts.filter((cut) => {
      if (cut === plug || !nearCorner(cut) || !axisAligned(cut.rot)) return false;
      if (Math.min(cut.w, cut.d) < 0.068) return false;
      const gap = aabbGap(plug, cut);
      return gap <= joint + 0.016;
    });
    if (!hosts.length) continue;
    const host = hosts.sort((a, b) => aabbGap(plug, a) - aabbGap(plug, b))[0];
    const hostBox = unitAabb(host);
    const alongX = Math.abs(plug.z - host.z) <= Math.abs(plug.x - host.x);
    const bandMin = alongX ? hostBox.minZ : hostBox.minX;
    const bandMax = alongX ? hostBox.maxZ : hostBox.maxX;
    const plugMin = alongX ? plugBox.minZ : plugBox.minX;
    const plugMax = alongX ? plugBox.maxZ : plugBox.maxX;
    const clippedMin = Math.max(plugMin, bandMin);
    const clippedMax = Math.min(plugMax, bandMax);
    if (clippedMax - clippedMin < 0.04) continue;
    const remnantMin = plugMin;
    const remnantMax = plugMax;
    if (alongX) {
      plug.z = (clippedMin + clippedMax) / 2;
      plug.d = clippedMax - clippedMin;
    } else {
      plug.x = (clippedMin + clippedMax) / 2;
      plug.w = clippedMax - clippedMin;
    }
    plug.rot = 0;
    plug.rectangular = true;
    plug.points = rectPoints(plug);
    const merged = unionAabb(plug, host);
    const candidate = {
      x: (merged.minX + merged.maxX) / 2,
      z: (merged.minZ + merged.maxZ) / 2,
      w: merged.w,
      d: merged.d,
      rot: 0,
    };
    const others = [...field, ...border, ...cuts.filter((unit) => unit !== plug && unit !== host)];
    const canMerge =
      merged.w <= 0.24 &&
      merged.d <= 0.13 &&
      !others.some((unit) => aabbOverlap(candidate, unit, joint * 0.35));
    if (canMerge) {
      host.x = candidate.x;
      host.z = candidate.z;
      host.w = candidate.w;
      host.d = candidate.d;
      host.rot = 0;
      host.rectangular = true;
      host.points = rectPoints(host);
      cuts.splice(i, 1);
    }
    const leftover =
      remnantMin < clippedMin - 0.012
        ? { min: remnantMin, max: clippedMin - joint }
        : remnantMax > clippedMax + 0.012
          ? { min: clippedMax + joint, max: remnantMax }
          : null;
    if (!leftover || leftover.max - leftover.min < 0.036) continue;
    const piece = {
      x: alongX ? plug.x : (leftover.min + leftover.max) / 2,
      z: alongX ? (leftover.min + leftover.max) / 2 : plug.z,
      w: alongX ? plug.w : leftover.max - leftover.min,
      d: alongX ? leftover.max - leftover.min : plug.d,
      rot: 0,
      role: "cut",
      rectangular: true,
      tone: plug.tone ?? 0.5,
      lift: 0,
    };
    piece.points = rectPoints(piece);
    const hostForPiece = cuts.find((cut) => {
      if (cut === host || !nearCorner(cut) || !axisAligned(cut.rot)) return false;
      const sameBand = alongX ? Math.abs(cut.z - piece.z) < 0.03 : Math.abs(cut.x - piece.x) < 0.03;
      return sameBand && aabbGap(piece, cut) <= joint + 0.016;
    });
    if (hostForPiece) {
      const union = unionAabb(piece, hostForPiece);
      const next = {
        x: (union.minX + union.maxX) / 2,
        z: (union.minZ + union.maxZ) / 2,
        w: union.w,
        d: union.d,
        rot: 0,
      };
      const blockers = [...field, ...border, ...cuts.filter((unit) => unit !== hostForPiece)];
      if (union.w <= 0.24 && union.d <= 0.13 && !blockers.some((unit) => aabbOverlap(next, unit, joint * 0.35))) {
        hostForPiece.x = next.x;
        hostForPiece.z = next.z;
        hostForPiece.w = next.w;
        hostForPiece.d = next.d;
        hostForPiece.rot = 0;
        hostForPiece.rectangular = true;
        hostForPiece.points = rectPoints(hostForPiece);
        continue;
      }
    }
    const occupied = [...field, ...border, ...cuts].some((unit) => aabbOverlap(piece, unit, joint * 0.35));
    if (!occupied && piece.w >= 0.05 && piece.d >= 0.036) cuts.push(piece);
  }
}

function snapConcaveClosers(cuts, field, border, joint, nearCorner) {
  const neighbors = () => [...field, ...cuts, ...border];
  for (const cut of cuts) {
    if (!nearCorner(cut) || Math.min(cut.w, cut.d) > 0.1) continue;
    let minX = cut.x - cut.w / 2;
    let maxX = cut.x + cut.w / 2;
    let minZ = cut.z - cut.d / 2;
    let maxZ = cut.z + cut.d / 2;
    for (const unit of neighbors()) {
      if (unit === cut) continue;
      const other = unitAabb(unit);
      const overlapX = Math.min(maxX, other.maxX) - Math.max(minX, other.minX);
      const overlapZ = Math.min(maxZ, other.maxZ) - Math.max(minZ, other.minZ);
      if (overlapX > 0.012 && other.maxZ <= minZ + 0.02 && minZ - other.maxZ < 0.03) minZ = other.maxZ + joint;
      if (overlapX > 0.012 && other.minZ >= maxZ - 0.02 && other.minZ - maxZ < 0.03) maxZ = other.minZ - joint;
      if (overlapZ > 0.012 && other.maxX <= minX + 0.02 && minX - other.maxX < 0.03) minX = other.maxX + joint;
      if (overlapZ > 0.012 && other.minX >= maxX - 0.02 && other.minX - maxX < 0.03) maxX = other.minX - joint;
    }
    if (maxX - minX < 0.028 || maxZ - minZ < 0.028) continue;
    cut.x = (minX + maxX) / 2;
    cut.z = (minZ + maxZ) / 2;
    cut.w = maxX - minX;
    cut.d = maxZ - minZ;
    cut.rot = 0;
    cut.rectangular = true;
    cut.points = rectPoints(cut);
  }
}

function absorbCornerPlugs(cuts, field, border, joint, nearCorner) {
  for (let i = cuts.length - 1; i >= 0; i--) {
    const plug = cuts[i];
    if (!nearCorner(plug) || Math.min(plug.w, plug.d) > 0.09) continue;
    let host = null;
    let hostScore = Infinity;
    for (const cut of cuts) {
      if (cut === plug || !axisAligned(cut.rot)) continue;
      const gap = aabbGap(plug, cut);
      if (gap > joint + 0.012) continue;
      const score = gap + Math.abs(cut.z - plug.z) + Math.abs(cut.x - plug.x);
      if (score < hostScore) {
        host = cut;
        hostScore = score;
      }
    }
    if (!host) continue;
    const merged = unionAabb(host, plug);
    if (merged.w > 0.28 || merged.d > 0.28) continue;
    const candidate = {
      ...host,
      x: (merged.minX + merged.maxX) / 2,
      z: (merged.minZ + merged.maxZ) / 2,
      w: merged.w,
      d: merged.d,
      rot: 0,
      rectangular: true,
    };
    const blocked = [...field, ...border, ...cuts.filter((cut) => cut !== host && cut !== plug)].some((unit) =>
      aabbOverlap(candidate, unit, joint * 0.4),
    );
    if (blocked) continue;
    host.x = candidate.x;
    host.z = candidate.z;
    host.w = candidate.w;
    host.d = candidate.d;
    host.rot = 0;
    host.rectangular = true;
    host.points = rectPoints(host);
    cuts.splice(i, 1);
  }
}

function settleConcaveCornerCuts(field, cuts, border, joint, nearCorner) {
  for (let i = cuts.length - 1; i >= 0; i--) {
    const plug = cuts[i];
    if (!nearCorner(plug) || !axisAligned(plug.rot) || Math.min(plug.w, plug.d) >= 0.055) continue;
    let host = null;
    let best = Infinity;
    for (const cut of cuts) {
      if (cut === plug || !axisAligned(cut.rot)) continue;
      const sameCourse =
        (Math.abs(cut.z - plug.z) < 0.02 && Math.abs(cut.d - plug.d) < 0.03) ||
        (Math.abs(cut.x - plug.x) < 0.02 && Math.abs(cut.w - plug.w) < 0.03);
      if (!sameCourse) continue;
      const gap = aabbGap(plug, cut);
      if (gap > joint + 0.016 || gap >= best) continue;
      host = cut;
      best = gap;
    }
    if (!host) continue;
    const merged = unionAabb(host, plug);
    if (merged.w > 0.28 || merged.d > 0.14) continue;
    const candidate = {
      x: (merged.minX + merged.maxX) / 2,
      z: (merged.minZ + merged.maxZ) / 2,
      w: merged.w,
      d: merged.d,
      rot: 0,
    };
    const others = [...field, ...border, ...cuts.filter((cut) => cut !== host && cut !== plug)];
    const newOverlap = others.some((unit) => aabbOverlap(candidate, unit, joint * 0.35) && !aabbOverlap(host, unit, joint * 0.35));
    if (newOverlap) continue;
    if (candidate.w < 0.06 || candidate.d < 0.04) continue;
    if (!unitCoversPoint({ ...candidate, points: rectPoints(candidate) }, { x: plug.x, z: plug.z }, 0.012)) continue;
    host.x = candidate.x;
    host.z = candidate.z;
    host.w = candidate.w;
    host.d = candidate.d;
    host.rot = 0;
    host.rectangular = true;
    host.points = rectPoints(host);
    cuts.splice(i, 1);
  }
  for (let i = cuts.length - 1; i >= 0; i--) {
    if (cuts[i].w < 0.028 || cuts[i].d < 0.028) cuts.splice(i, 1);
  }
}

function squareConcaveCloserCourse(field, cuts, border, joint, nearCorner) {
  const sides = [
    { axis: "z", sign: 1 },
    { axis: "z", sign: -1 },
    { axis: "x", sign: 1 },
    { axis: "x", sign: -1 },
  ];
  for (const side of sides) {
    if (side.axis !== "z" || side.sign < 0) continue;
    const course = [];
    for (const cut of cuts) {
      if (!nearCorner(cut) || !axisAligned(cut.rot)) continue;
      const soldier = border.find((unit) => soldierOnSide(cut, unit, side, joint));
      if (soldier) course.push({ cut, soldier });
    }
    if (!course.length) continue;
    let inner = side.sign > 0 ? -Infinity : Infinity;
    for (const { cut } of course) {
      const previous = [...field, ...cuts].filter((unit) => unit !== cut && previousCourseUnit(cut, unit, side));
      for (const unit of previous) {
        const box = unitAabb(unit);
        if (side.axis === "z") inner = side.sign > 0 ? Math.max(inner, box.maxZ) : Math.min(inner, box.minZ);
        else inner = side.sign > 0 ? Math.max(inner, box.maxX) : Math.min(inner, box.minX);
      }
    }
    if (!Number.isFinite(inner)) continue;
    const needsSquare = course.some(({ cut }) => {
      const box = unitAabb(cut);
      if (side.axis === "z" && side.sign > 0) return Math.abs(box.minZ - (inner + joint)) > 0.008;
      if (side.axis === "z") return Math.abs(box.maxZ - (inner - joint)) > 0.008;
      if (side.sign > 0) return Math.abs(box.minX - (inner + joint)) > 0.008;
      return Math.abs(box.maxX - (inner - joint)) > 0.008;
    });
    if (!needsSquare) continue;
    for (const { cut } of course) {
      const previous = [...field, ...cuts].filter((unit) => unit !== cut && previousCourseUnit(cut, unit, side));
      for (const unit of previous) {
        if (!axisAligned(unit.rot) || unit.role === "field") continue;
        growPreviousToInner(unit, side, inner, joint, [...field, ...cuts, ...border], cut);
      }
    }
    for (const { cut, soldier } of course) {
      const soldierBox = unitAabb(soldier);
      let minX = cut.x - cut.w / 2;
      let maxX = cut.x + cut.w / 2;
      let minZ = cut.z - cut.d / 2;
      let maxZ = cut.z + cut.d / 2;
      if (side.axis === "z" && side.sign > 0) {
        maxZ = soldierBox.minZ - joint;
        minZ = inner + joint;
      } else if (side.axis === "z") {
        minZ = soldierBox.maxZ + joint;
        maxZ = inner - joint;
      } else if (side.sign > 0) {
        maxX = soldierBox.minX - joint;
        minX = inner + joint;
      } else {
        minX = soldierBox.maxX + joint;
        maxX = inner - joint;
      }
      if (maxX - minX < 0.04 || maxZ - minZ < 0.04) continue;
      cut.x = (minX + maxX) / 2;
      cut.z = (minZ + maxZ) / 2;
      cut.w = maxX - minX;
      cut.d = maxZ - minZ;
      cut.rot = 0;
      cut.rectangular = true;
      cut.points = rectPoints(cut);
    }
  }
}

function absorbConcaveSoldierSlivers(field, cuts, border, joint, nearCorner) {
  const thinLimit = 0.072;
  const maxMerged = 0.22;
  const sides = [
    { axis: "z", sign: 1 },
    { axis: "z", sign: -1 },
    { axis: "x", sign: 1 },
    { axis: "x", sign: -1 },
  ];
  for (const side of sides) {
    const slivers = cuts.filter((cut) => {
      if (!nearCorner(cut) || !axisAligned(cut.rot)) return false;
      const box = unitAabb(cut);
      const thin = side.axis === "z" ? box.d <= box.w && box.d < thinLimit : box.w <= box.d && box.w < thinLimit;
      return thin && border.some((unit) => soldierOnSide(cut, unit, side, joint));
    });
    if (!slivers.length) continue;
    const previous = [];
    for (const sliver of slivers) {
      for (const unit of cuts) {
        if (unit === sliver || slivers.includes(unit) || !axisAligned(unit.rot)) continue;
        if (!previousCourseUnit(sliver, unit, side) || previous.includes(unit)) continue;
        previous.push(unit);
      }
    }
    if (!previous.length) continue;
    let target = side.sign > 0 ? Infinity : -Infinity;
    for (const sliver of slivers) {
      const soldier = border.find((unit) => soldierOnSide(sliver, unit, side, joint));
      if (!soldier) continue;
      const soldierBox = unitAabb(soldier);
      if (side.axis === "z" && side.sign > 0) target = Math.min(target, soldierBox.minZ - joint);
      else if (side.axis === "z") target = Math.max(target, soldierBox.maxZ + joint);
      else if (side.sign > 0) target = Math.min(target, soldierBox.minX - joint);
      else target = Math.max(target, soldierBox.maxX + joint);
    }
    if (!Number.isFinite(target)) continue;
    const grown = [];
    let blocked = false;
    for (const unit of previous) {
      const prev = unitAabb(unit);
      let minX = prev.minX;
      let maxX = prev.maxX;
      let minZ = prev.minZ;
      let maxZ = prev.maxZ;
      if (side.axis === "z" && side.sign > 0) maxZ = Math.max(maxZ, target);
      else if (side.axis === "z") minZ = Math.min(minZ, target);
      else if (side.sign > 0) maxX = Math.max(maxX, target);
      else minX = Math.min(minX, target);
      const next = {
        ...unit,
        x: (minX + maxX) / 2,
        z: (minZ + maxZ) / 2,
        w: maxX - minX,
        d: maxZ - minZ,
        rot: 0,
      };
      next.points = rectPoints(next);
      const mergedSpan = side.axis === "z" ? next.d : next.w;
      if (mergedSpan < 0.08 || mergedSpan > maxMerged) {
        blocked = true;
        break;
      }
      grown.push({ unit, next });
    }
    if (blocked || !grown.length) continue;
    const reserved = new Set([...slivers, ...previous]);
    const others = [...field, ...border, ...cuts.filter((cut) => !reserved.has(cut))];
    for (const entry of grown) {
      for (const other of others) {
        if (!aabbOverlap(entry.next, other, joint * 0.35)) continue;
        const box = unitAabb(entry.next);
        const obstacle = unitAabb(other);
        let minX = box.minX;
        let maxX = box.maxX;
        let minZ = box.minZ;
        let maxZ = box.maxZ;
        if (side.axis === "z") {
          if (entry.next.x < other.x) maxX = Math.min(maxX, obstacle.minX - joint);
          else minX = Math.max(minX, obstacle.maxX + joint);
        } else if (entry.next.z < other.z) maxZ = Math.min(maxZ, obstacle.minZ - joint);
        else minZ = Math.max(minZ, obstacle.maxZ + joint);
        entry.next = {
          ...entry.next,
          x: (minX + maxX) / 2,
          z: (minZ + maxZ) / 2,
          w: maxX - minX,
          d: maxZ - minZ,
          rot: 0,
        };
        entry.next.points = rectPoints(entry.next);
      }
    }
    if (grown.some(({ next }) => next.w < 0.06 || next.d < 0.06 || others.some((other) => aabbOverlap(next, other, joint * 0.35)))) continue;
    if (slivers.some((sliver) => !grown.some(({ next }) => unitCoversPoint(next, { x: sliver.x, z: sliver.z }, 0.012)))) continue;
    for (const { unit, next } of grown) {
      unit.x = next.x;
      unit.z = next.z;
      unit.w = next.w;
      unit.d = next.d;
      unit.rot = 0;
      unit.rectangular = true;
      unit.points = rectPoints(unit);
    }
    for (let i = cuts.length - 1; i >= 0; i--) {
      const sliver = cuts[i];
      if (!slivers.includes(sliver)) continue;
      if (previous.some((unit) => unitCoversPoint(unit, { x: sliver.x, z: sliver.z }, 0.012))) cuts.splice(i, 1);
    }
  }
}

function soldierNearSide(cut, soldier, side) {
  const box = unitAabb(cut);
  const other = unitAabb(soldier);
  if (side.axis === "z") {
    const overlapX = Math.min(box.maxX, other.maxX) - Math.max(box.minX, other.minX);
    if (overlapX < 0.02) return false;
    const gap = side.sign > 0 ? other.minZ - box.maxZ : box.minZ - other.maxZ;
    return gap >= -0.01 && gap <= 0.07;
  }
  const overlapZ = Math.min(box.maxZ, other.maxZ) - Math.max(box.minZ, other.minZ);
  if (overlapZ < 0.02) return false;
  const gap = side.sign > 0 ? other.minX - box.maxX : box.minX - other.maxX;
  return gap >= -0.01 && gap <= 0.07;
}

function soldierOnSide(cut, soldier, side, joint) {
  const box = unitAabb(cut);
  const other = unitAabb(soldier);
  if (side.axis === "z") {
    const overlapX = Math.min(box.maxX, other.maxX) - Math.max(box.minX, other.minX);
    if (overlapX < 0.02) return false;
    const gap = side.sign > 0 ? other.minZ - box.maxZ : box.minZ - other.maxZ;
    return gap >= -0.002 && gap <= joint + 0.02;
  }
  const overlapZ = Math.min(box.maxZ, other.maxZ) - Math.max(box.minZ, other.minZ);
  if (overlapZ < 0.02) return false;
  const gap = side.sign > 0 ? other.minX - box.maxX : box.minX - other.maxX;
  return gap >= -0.002 && gap <= joint + 0.02;
}

function previousCourseUnit(cut, unit, side) {
  const box = unitAabb(cut);
  const other = unitAabb(unit);
  if (side.axis === "z") {
    const overlapX = Math.min(box.maxX, other.maxX) - Math.max(box.minX, other.minX);
    if (overlapX < 0.02) return false;
    return side.sign > 0
      ? other.maxZ <= box.minZ + 0.03 && other.maxZ >= box.minZ - 0.06 && unit.z < cut.z
      : other.minZ >= box.maxZ - 0.03 && other.minZ <= box.maxZ + 0.06 && unit.z > cut.z;
  }
  const overlapZ = Math.min(box.maxZ, other.maxZ) - Math.max(box.minZ, other.minZ);
  if (overlapZ < 0.02) return false;
  return side.sign > 0
    ? other.maxX <= box.minX + 0.03 && other.maxX >= box.minX - 0.06 && unit.x < cut.x
    : other.minX >= box.maxX - 0.03 && other.minX <= box.maxX + 0.06 && unit.x > cut.x;
}

function growPreviousToInner(unit, side, inner, joint, neighbors, cut) {
  if (!(side.axis === "z" && side.sign > 0)) return;
  const box = unitAabb(unit);
  if (inner - box.maxZ > 0.04 || inner <= box.maxZ + 0.0005) return;
  const grown = { ...unit, z: (box.minZ + inner) / 2, d: inner - box.minZ, rot: 0, w: box.w, x: (box.minX + box.maxX) / 2 };
  if (neighbors.some((other) => other !== unit && other !== cut && aabbOverlap(grown, other, joint * 0.3))) return;
  unit.x = grown.x;
  unit.z = grown.z;
  unit.w = grown.w;
  unit.d = grown.d;
  unit.rot = 0;
  unit.points = rectPoints(unit);
}

function trimCutAgainstUnits(cut, units, joint) {
  let minX = cut.x - cut.w / 2;
  let maxX = cut.x + cut.w / 2;
  let minZ = cut.z - cut.d / 2;
  let maxZ = cut.z + cut.d / 2;
  for (const unit of units) {
    if (unit === cut) continue;
    const other = unitAabb(unit);
    const overlapX = Math.min(maxX, other.maxX) - Math.max(minX, other.minX);
    const overlapZ = Math.min(maxZ, other.maxZ) - Math.max(minZ, other.minZ);
    if (overlapX <= 0.001 || overlapZ <= 0.001) continue;
    if (overlapX < overlapZ) {
      if (cut.x < unit.x) maxX = Math.min(maxX, other.minX - joint);
      else minX = Math.max(minX, other.maxX + joint);
    } else if (cut.z < unit.z) {
      maxZ = Math.min(maxZ, other.minZ - joint);
    } else {
      minZ = Math.max(minZ, other.maxZ + joint);
    }
  }
  const w = maxX - minX;
  const d = maxZ - minZ;
  if (w < 0.02 || d < 0.02) {
    cut.w = w;
    cut.d = d;
    return;
  }
  cut.x = (minX + maxX) / 2;
  cut.z = (minZ + maxZ) / 2;
  cut.w = w;
  cut.d = d;
  cut.rot = 0;
  cut.rectangular = true;
  cut.points = rectPoints(cut);
}

function growUnitToNeighbors(unit, neighbors, joint, maxGap) {
  for (const otherUnit of neighbors) {
    if (otherUnit === unit) continue;
    const box = unitAabb(unit);
    const other = unitAabb(otherUnit);
    const gapX = unit.x < otherUnit.x ? other.minX - box.maxX : box.minX - other.maxX;
    const gapZ = unit.z < otherUnit.z ? other.minZ - box.maxZ : box.minZ - other.maxZ;
    const overlapX = Math.min(box.maxX, other.maxX) - Math.max(box.minX, other.minX);
    const overlapZ = Math.min(box.maxZ, other.maxZ) - Math.max(box.minZ, other.minZ);
    if (overlapX > 0.02 && gapZ > joint && gapZ < maxGap) {
      if (unit.z < otherUnit.z) {
        unit.d += gapZ - joint;
        unit.z += (gapZ - joint) / 2;
      } else {
        unit.d += gapZ - joint;
        unit.z -= (gapZ - joint) / 2;
      }
    } else if (overlapZ > 0.02 && gapX > joint && gapX < maxGap) {
      if (unit.x < otherUnit.x) {
        unit.w += gapX - joint;
        unit.x += (gapX - joint) / 2;
      } else {
        unit.w += gapX - joint;
        unit.x -= (gapX - joint) / 2;
      }
    }
  }
}

function aabbGap(a, b) {
  const box = unitAabb(a);
  const other = unitAabb(b);
  const gapX = Math.max(0, Math.max(box.minX, other.minX) - Math.min(box.maxX, other.maxX));
  const gapZ = Math.max(0, Math.max(box.minZ, other.minZ) - Math.min(box.maxZ, other.maxZ));
  if (gapX === 0) return gapZ;
  if (gapZ === 0) return gapX;
  return Math.hypot(gapX, gapZ);
}

function aabbOverlap(a, b, pad = 0) {
  const box = unitAabb(a);
  const other = unitAabb(b);
  return box.minX < other.maxX - pad && box.maxX > other.minX + pad && box.minZ < other.maxZ - pad && box.maxZ > other.minZ + pad;
}

function unionAabb(a, b) {
  const box = unitAabb(a);
  const other = unitAabb(b);
  const minX = Math.min(box.minX, other.minX);
  const maxX = Math.max(box.maxX, other.maxX);
  const minZ = Math.min(box.minZ, other.minZ);
  const maxZ = Math.max(box.maxZ, other.maxZ);
  return { minX, maxX, minZ, maxZ, w: maxX - minX, d: maxZ - minZ };
}

function keepCutsOffBorder(cuts, border, spec) {
  const joint = spec.jointM || 0.004;
  for (let i = cuts.length - 1; i >= 0; i--) {
    const cut = cuts[i];
    const box = unitAabb(cut);
    let minX = box.minX;
    let maxX = box.maxX;
    let minZ = box.minZ;
    let maxZ = box.maxZ;
    for (const unit of border) {
      const other = unitAabb(unit);
      const overlapX = Math.min(maxX, other.maxX) - Math.max(minX, other.minX);
      const overlapZ = Math.min(maxZ, other.maxZ) - Math.max(minZ, other.minZ);
      if (overlapX <= 0.001 || overlapZ <= 0.001) continue;
      if (overlapX < overlapZ) {
        if (cut.x < unit.x) maxX = Math.min(maxX, other.minX - joint);
        else minX = Math.max(minX, other.maxX + joint);
      } else if (cut.z < unit.z) maxZ = Math.min(maxZ, other.minZ - joint);
      else minZ = Math.max(minZ, other.maxZ + joint);
    }
    const w = maxX - minX;
    const d = maxZ - minZ;
    if (w < 0.03 || d < 0.03) {
      cuts.splice(i, 1);
      continue;
    }
    if (Math.abs(w - box.w) < 0.0005 && Math.abs(d - box.d) < 0.0005) continue;
    cut.x = (minX + maxX) / 2;
    cut.z = (minZ + maxZ) / 2;
    cut.w = w;
    cut.d = d;
    cut.rot = 0;
    cut.rectangular = true;
    cut.points = rectPoints({ x: cut.x, z: cut.z, w, d, rot: 0 });
  }
}

function fillConcavePockets(field, cuts, border, poly, spec, borderW) {
  if (borderW <= 0) return;
  const joint = spec.jointM || 0.004;
  const units = () => [...field, ...cuts, ...border];
  for (let i = 0; i < poly.length; i++) {
    const prev = poly[(i - 1 + poly.length) % poly.length];
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    if (!isConcaveVertex(prev, cur, next)) continue;
    const holes = [];
    for (let x = cur.x - 0.34; x <= cur.x + 0.34; x += 0.012) {
      for (let z = cur.z - 0.34; z <= cur.z + 0.34; z += 0.012) {
        const p = { x, z };
        if (!inField(p, poly, borderW)) continue;
        if (units().some((unit) => unitCoversPoint(unit, p))) continue;
        holes.push(p);
      }
    }
    if (holes.length < 8) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of holes) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    minX += joint * 0.5;
    maxX -= joint * 0.5;
    minZ += joint * 0.5;
    maxZ -= joint * 0.5;
    const w = maxX - minX;
    const d = maxZ - minZ;
    if (w < 0.046 || d < 0.046 || w > 0.22 || d > 0.22) continue;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    if (!inField({ x: cx, z: cz }, poly, borderW)) continue;
    if (units().some((unit) => unitCoversPoint(unit, { x: cx, z: cz }, 0.01))) continue;
    cuts.push({
      x: cx,
      z: cz,
      rot: 0,
      w,
      d,
      role: "cut",
      rectangular: true,
      tone: hash01(cx, cz, 19),
      lift: 0,
      points: rectPoints({ x: cx, z: cz, w, d, rot: 0 }),
    });
  }
}

function growShortClosers(field, cuts, spec) {
  const minSpan = 0.058;
  const joint = spec.jointM || 0.004;
  const units = () => [...field, ...cuts];
  for (const cut of cuts) {
    const box = unitAabb(cut);
    const thinX = box.w <= box.d;
    const span = thinX ? box.w : box.d;
    if (span >= minSpan) continue;
    let best = null;
    let bestGap = Infinity;
    let growPositive = false;
    for (const unit of units()) {
      if (unit === cut) continue;
      const other = unitAabb(unit);
      const overlapBand = thinX
        ? Math.min(box.maxZ, other.maxZ) - Math.max(box.minZ, other.minZ)
        : Math.min(box.maxX, other.maxX) - Math.max(box.minX, other.minX);
      if (overlapBand < 0.03) continue;
      const gapPos = thinX ? other.minX - box.maxX : other.minZ - box.maxZ;
      const gapNeg = thinX ? box.minX - other.maxX : box.minZ - other.maxZ;
      if (gapPos >= -0.002 && gapPos < bestGap) {
        bestGap = gapPos;
        best = other;
        growPositive = true;
      }
      if (gapNeg >= -0.002 && gapNeg < bestGap) {
        bestGap = gapNeg;
        best = other;
        growPositive = false;
      }
    }
    if (!best || bestGap > 0.05) continue;
    if (thinX) {
      if (growPositive) {
        const maxX = best.minX - joint;
        if (maxX - box.minX < minSpan) continue;
        cut.x = (box.minX + maxX) / 2;
        cut.w = maxX - box.minX;
        cut.d = box.d;
      } else {
        const minX = best.maxX + joint;
        if (box.maxX - minX < minSpan) continue;
        cut.x = (minX + box.maxX) / 2;
        cut.w = box.maxX - minX;
        cut.d = box.d;
      }
      cut.z = (box.minZ + box.maxZ) / 2;
    } else if (growPositive) {
      const maxZ = best.minZ - joint;
      if (maxZ - box.minZ < minSpan) continue;
      cut.z = (box.minZ + maxZ) / 2;
      cut.d = maxZ - box.minZ;
      cut.w = box.w;
      cut.x = (box.minX + box.maxX) / 2;
    } else {
      const minZ = best.maxZ + joint;
      if (box.maxZ - minZ < minSpan) continue;
      cut.z = (minZ + box.maxZ) / 2;
      cut.d = box.maxZ - minZ;
      cut.w = box.w;
      cut.x = (box.minX + box.maxX) / 2;
    }
    cut.rot = 0;
    cut.points = rectPoints({ x: cut.x, z: cut.z, w: cut.w, d: cut.d, rot: 0 });
    cut.rectangular = true;
  }
}

function describeCut(points, unit) {
  const c = Math.cos(-(unit.rot || 0));
  const s = Math.sin(-(unit.rot || 0));
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    const dx = p.x - unit.x;
    const dz = p.z - unit.z;
    const lx = dx * c + dz * s;
    const lz = -dx * s + dz * c;
    minX = Math.min(minX, lx);
    maxX = Math.max(maxX, lx);
    minZ = Math.min(minZ, lz);
    maxZ = Math.max(maxZ, lz);
  }
  const w = Math.max(0.02, maxX - minX);
  const d = Math.max(0.02, maxZ - minZ);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const rc = Math.cos(unit.rot || 0);
  const rs = Math.sin(unit.rot || 0);
  const area = Math.abs(signedArea(points));
  return {
    x: unit.x + cx * rc + cz * rs,
    z: unit.z - cx * rs + cz * rc,
    rot: unit.rot || 0,
    w,
    d,
    rectangular: area / Math.max(1e-6, w * d) >= 0.9,
  };
}

function dedupePoints(points) {
  const out = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - p.x, prev.z - p.z) < 0.0015) continue;
    out.push({ x: p.x, z: p.z });
  }
  if (out.length > 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) < 0.0015) out.pop();
  return out;
}

function dropCollinear(points) {
  if (points.length < 4) return points;
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[(i - 1 + points.length) % points.length];
    const b = points[i];
    const c = points[(i + 1) % points.length];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) < 1e-5) continue;
    out.push(b);
  }
  return out.length >= 3 ? out : points;
}

function mergeClipParts(parts) {
  if (!parts || parts.length < 2) return parts || [];
  let area = 0;
  const cloud = [];
  for (const part of parts) {
    if (!part || part.length < 3) continue;
    area += Math.abs(signedArea(part));
    for (const p of part) cloud.push(p);
  }
  if (cloud.length < 3 || area < 1e-6) return parts;
  const hull = convexHull(cloud);
  if (hull.length < 3) return parts;
  const hullArea = Math.abs(signedArea(hull));
  // Separate pieces leave empty hull area. Touching triangle fragments do not.
  if (hullArea > 1e-6 && Math.abs(hullArea - area) / hullArea <= 0.06) return [hull];
  return parts;
}

function convexHull(points) {
  const pts = [];
  for (const p of points) {
    if (!pts.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1e-5)) pts.push({ x: p.x, z: p.z });
  }
  if (pts.length < 3) return pts;
  pts.sort((a, b) => a.x - b.x || a.z - b.z);
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function clipUnitToField(unit, poly, borderW) {
  const subject = unitCorners(unit);
  const fieldPoly = borderW > 0 ? insetPolygon(poly, borderW + 0.002) : poly;
  const clipPolys = fieldPoly.length >= 3 ? (isConvex(fieldPoly) ? [fieldPoly] : triangulate(fieldPoly)) : [poly];
  const parts = [];
  for (const clip of clipPolys) {
    const clipped = clipPolygon(subject, clip);
    if (clipped.length >= 3 && Math.abs(signedArea(clipped)) > 0.0006) parts.push(clipped);
  }
  return parts;
}

function insetPolygon(poly, dist) {
  const n = poly.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    const n1 = ccwInward(cur.x - prev.x, cur.z - prev.z);
    const n2 = ccwInward(next.x - cur.x, next.z - cur.z);
    let bx = n1.x + n2.x;
    let bz = n1.z + n2.z;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const miter = dist / Math.max(0.35, bx * n1.x + bz * n1.z);
    out.push({ x: cur.x + bx * miter, z: cur.z + bz * miter });
  }
  return signedArea(out) < 0 ? out.reverse() : out;
}

function ccwInward(ux, uz) {
  const len = Math.hypot(ux, uz) || 1;
  return { x: -uz / len, z: ux / len };
}

function triangulate(poly) {
  const pts = poly.map((p) => ({ x: p.x, z: p.z }));
  const tris = [];
  let guard = 0;
  while (pts.length > 3 && guard++ < 256) {
    let clipped = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const cur = pts[i];
      const next = pts[(i + 1) % pts.length];
      if (!isEar(prev, cur, next, pts)) continue;
      tris.push([
        { x: prev.x, z: prev.z },
        { x: cur.x, z: cur.z },
        { x: next.x, z: next.z },
      ]);
      pts.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (pts.length === 3) {
    tris.push(pts.map((p) => ({ x: p.x, z: p.z })));
  }
  return tris.length ? tris : [poly];
}

function isEar(prev, cur, next, pts) {
  const cross = (cur.x - prev.x) * (next.z - cur.z) - (cur.z - prev.z) * (next.x - cur.x);
  if (cross <= 1e-10) return false;
  const tri = [prev, cur, next];
  for (const p of pts) {
    if (p === prev || p === cur || p === next) continue;
    if (pointInTriangle(p, tri)) return false;
  }
  return true;
}

function pointInTriangle(p, tri) {
  const [a, b, c] = tri;
  const s1 = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
  const s2 = (c.x - b.x) * (p.z - b.z) - (c.z - b.z) * (p.x - b.x);
  const s3 = (a.x - c.x) * (p.z - c.z) - (a.z - c.z) * (p.x - c.x);
  const hasNeg = s1 < -1e-10 || s2 < -1e-10 || s3 < -1e-10;
  const hasPos = s1 > 1e-10 || s2 > 1e-10 || s3 > 1e-10;
  return !(hasNeg && hasPos);
}

function clipPolygon(subject, clip) {
  let output = subject;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    output = clipAgainstEdge(output, a, b);
    if (!output.length) return [];
  }
  return output;
}

function clipAgainstEdge(poly, a, b) {
  const out = [];
  if (!poly.length) return out;
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn = isLeft(a, b, cur) >= -1e-8;
    const prevIn = isLeft(a, b, prev) >= -1e-8;
    if (curIn) {
      if (!prevIn) out.push(intersectLines(prev, cur, a, b));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersectLines(prev, cur, a, b));
    }
  }
  return out;
}

function clipHalfPlane(poly, a, b, inset) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const out = [];
  const dist = (p) => ((p.x - a.x) * -dz + (p.z - a.z) * dx) / len;
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const cd = dist(cur) - inset;
    const pd = dist(prev) - inset;
    const curIn = cd >= -1e-8;
    const prevIn = pd >= -1e-8;
    if (curIn) {
      if (!prevIn) out.push(lerpDist(prev, cur, pd, cd));
      out.push(cur);
    } else if (prevIn) {
      out.push(lerpDist(prev, cur, pd, cd));
    }
  }
  return out;
}

function lerpDist(a, b, da, db) {
  const t = da / (da - db || 1e-9);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

function isLeft(a, b, p) {
  return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
}

function intersectLines(p1, p2, a, b) {
  const d = (p1.x - p2.x) * (a.z - b.z) - (p1.z - p2.z) * (a.x - b.x);
  if (Math.abs(d) < 1e-12) return { x: p2.x, z: p2.z };
  const t = ((p1.x - a.x) * (a.z - b.z) - (p1.z - a.z) * (a.x - b.x)) / d;
  return { x: p1.x + t * (p2.x - p1.x), z: p1.z + t * (p2.z - p1.z) };
}

export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const pi = pts[i];
    const pj = pts[j];
    const intersect = pi.z > p.z !== pj.z > p.z && p.x < ((pj.x - pi.x) * (p.z - pi.z)) / (pj.z - pi.z + 1e-15) + pi.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distToEdges(p, pts) {
  let min = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    min = Math.min(min, distToSegment(p, a, b));
  }
  return min;
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1e-12;
  let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function polygonBounds(pts) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minZ, maxZ };
}

export function polygonCentroid(pts) {
  let x = 0;
  let z = 0;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const cross = p.x * q.z - q.x * p.z;
    a += cross;
    x += (p.x + q.x) * cross;
    z += (p.z + q.z) * cross;
  }
  if (Math.abs(a) < 1e-9) {
    const b = polygonBounds(pts);
    return { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
  }
  return { x: x / (3 * a), z: z / (3 * a) };
}

export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}

function ensureCcw(pts) {
  const copy = pts.map((p) => ({ x: p.x, z: p.z }));
  if (signedArea(copy) < 0) copy.reverse();
  return copy;
}

function isConvex(pts) {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const c = pts[(i + 2) % pts.length];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) < 1e-8) continue;
    const s = cross > 0 ? 1 : -1;
    if (!sign) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

export function hash01(x, z, salt = 0) {
  const n = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function clamp(val, min, max, fallback = min) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
