import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createHardscape } from "../../src/lib/studio-v2/document/schema.js";
import { generateHardscapeUnits, generateRetainingWallUnits, resolvePaverPattern } from "../../src/lib/studio-v2/engine/HardscapeLayout.js";
import { buildHardscapeMesh, buildStructureMesh } from "../../src/lib/studio-v2/engine/HardscapeBuilder.js";

const rect = (w, d) => [
  { x: 0, z: 0 },
  { x: w, z: 0 },
  { x: w, z: d },
  { x: 0, z: d },
];

function overlapCount(units, limit = 0.55) {
  let n = 0;
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      if (Math.hypot(units[i].x - units[j].x, units[i].z - units[j].z) > limit) continue;
      if (penetrates(units[i], units[j]) > 0.004) n++;
    }
  }
  return n;
}

function penetrates(a, b) {
  const axes = [];
  for (const u of [a, b]) {
    const c = Math.cos(u.rot || 0);
    const s = Math.sin(u.rot || 0);
    axes.push({ x: c, z: -s }, { x: s, z: c });
  }
  const corners = (u) => {
    const hw = u.w / 2;
    const hd = u.d / 2;
    const c = Math.cos(u.rot || 0);
    const s = Math.sin(u.rot || 0);
    return [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ].map(([lx, lz]) => ({ x: u.x + lx * c + lz * s, z: u.z - lx * s + lz * c }));
  };
  const ca = corners(a);
  const cb = corners(b);
  let minPen = Infinity;
  for (const ax of axes) {
    const proj = (cs) => {
      let mn = Infinity;
      let mx = -Infinity;
      for (const p of cs) {
        const v = p.x * ax.x + p.z * ax.z;
        mn = Math.min(mn, v);
        mx = Math.max(mx, v);
      }
      return [mn, mx];
    };
    const [a0, a1] = proj(ca);
    const [b0, b1] = proj(cb);
    const pen = Math.min(a1, b1) - Math.max(a0, b0);
    if (pen < 0.0008) return 0;
    minPen = Math.min(minPen, pen);
  }
  return minPen;
}

const matLib = {
  getTextureInfo: () => ({ repeatM: 1.8 }),
  getMaterial: () => new THREE.MeshStandardMaterial({ color: "#ffffff" }),
};

test("createHardscape stores a laying pattern that matches the paver material", () => {
  const hs = createHardscape({ kind: "patio", materialId: "paver-herringbone", points: rect(4, 3) });
  assert.equal(hs.pattern, "herringbone");
  assert.equal(resolvePaverPattern(hs), "herringbone");
});

test("running-bond, herringbone, and basket-weave place separated individual units", () => {
  for (const pattern of ["running-bond", "herringbone", "basket-weave", "stacked", "modular"]) {
    const layout = generateHardscapeUnits({
      materialId: "paver-running-bond",
      pattern,
      patternScale: 1,
      thicknessM: 0.08,
      border: { enabled: true, widthM: 0.2 },
      points: rect(4.2, 3.2),
    });
    assert.ok(layout.field.length > 40, pattern);
    assert.ok(layout.border.length > 20, pattern);
    assert.equal(overlapCount(layout.field), 0, pattern);
    if (pattern === "modular") {
      const area = 4.2 * 3.2;
      const covered = layout.field.reduce((sum, u) => sum + u.w * u.d, 0);
      assert.ok(covered > area * 0.55, "modular units should fill the field without large gaps");
    }
    assert.equal(overlapCount(layout.border, 0.4), 0, pattern);
    const orientations = new Set(layout.field.map((u) => Math.round(((u.rot || 0) * 180) / Math.PI)));
    if (pattern === "herringbone" || pattern === "basket-weave") assert.ok(orientations.has(0) && orientations.has(90), pattern);
  }
});

test("soldier border uses contrasting course units and clipped edge pieces", () => {
  const layout = generateHardscapeUnits({
    materialId: "paver-running-bond",
    pattern: "running-bond",
    border: { enabled: true, widthM: 0.2 },
    points: rect(6.2, 4.4),
  });
  assert.equal(layout.border.filter((u) => u.role === "corner").length, 4);
  assert.ok(layout.border.some((u) => u.role === "border" && Math.abs(u.w - 0.196) < 0.01));
  assert.ok(layout.cuts.length > 4);
  for (const cut of layout.cuts) {
    const xs = cut.points.map((p) => p.x);
    const zs = cut.points.map((p) => p.z);
    const span = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    assert.ok(span >= 0.05, "cut pieces must stay wide enough to read as installed pavers");
    assert.ok(layout.cuts.every((cut) => Math.min(cut.w, cut.d) >= 0.05), "cuts should keep measurable installed dimensions");
  }
  assert.ok(layout.field.every((u) => u.w > 0.18 && u.w < 0.22 && u.d > 0.09 && u.d < 0.11));
});

test("stacked and herringbone edges stay filled without sliver cuts", () => {
  const points = rect(6.2, 4.4);
  for (const pattern of ["stacked", "herringbone", "basket-weave"]) {
    const layout = generateHardscapeUnits({
      materialId: "paver-running-bond",
      pattern,
      border: { enabled: true, widthM: 0.2 },
      points,
    });
    assert.ok(layout.cuts.length > 0, `${pattern} should keep installed edge cuts`);
    for (const cut of layout.cuts) {
      const span = Math.min(cut.w, cut.d);
      assert.ok(span >= 0.05, `${pattern} cuts must stay wide enough to read as installed pavers`);
    }
    const units = [...layout.field, ...layout.cuts];
    const minX = Math.min(...units.map((u) => (u.points ? Math.min(...u.points.map((p) => p.x)) : u.x - (Math.abs(Math.cos(u.rot || 0)) > 0.7 ? u.w : u.d) / 2)));
    const maxX = Math.max(...units.map((u) => (u.points ? Math.max(...u.points.map((p) => p.x)) : u.x + (Math.abs(Math.cos(u.rot || 0)) > 0.7 ? u.w : u.d) / 2)));
    const minZ = Math.min(...units.map((u) => (u.points ? Math.min(...u.points.map((p) => p.z)) : u.z - (Math.abs(Math.cos(u.rot || 0)) > 0.7 ? u.d : u.w) / 2)));
    const maxZ = Math.max(...units.map((u) => (u.points ? Math.max(...u.points.map((p) => p.z)) : u.z + (Math.abs(Math.cos(u.rot || 0)) > 0.7 ? u.d : u.w) / 2)));
    assert.ok(minX <= 0.214 && minZ <= 0.214, `${pattern} field should reach the soldier course`);
    assert.ok(maxX >= 5.986 && maxZ >= 4.186, `${pattern} field should reach the opposite soldier course`);
  }
});

test("L-shaped patio keeps soldier courses closed at the concave corner", () => {
  const points = [
    { x: 0, z: 0 },
    { x: 6.2, z: 0 },
    { x: 6.2, z: 2.2 },
    { x: 3.1, z: 2.2 },
    { x: 3.1, z: 4.4 },
    { x: 0, z: 4.4 },
  ];
  const layout = generateHardscapeUnits({
    materialId: "paver-running-bond",
    pattern: "running-bond",
    border: { enabled: true, widthM: 0.2 },
    points,
  });
  assert.ok(layout.border.filter((u) => u.role === "corner").length >= 6);
  const concaveClosers = layout.border.filter((u) => u.role === "corner" && Math.hypot(u.x - 3.1, u.z - 2.2) < 0.28);
  assert.ok(concaveClosers.length >= 2, "concave corner should receive soldier closers on both re-entrant faces");
  assert.ok(concaveClosers.every((u) => Math.abs(u.w - 0.198) < 0.012 && Math.abs(u.d - 0.198) < 0.012), "concave closers should fill the re-entrant squares");
  const units = [...layout.field, ...layout.border, ...layout.cuts];
  const samples = [];
  for (let x = 2.92; x <= 3.28; x += 0.04) {
    for (let z = 2.02; z <= 2.28; z += 0.04) {
      if (pointCovered(points, { x, z })) samples.push({ x, z });
    }
  }
  const uncovered = samples.filter((p) => !units.some((u) => unitCoversPoint(u, p)));
  assert.ok(samples.length > 20, "concave corner sample should cover the re-entrant joint");
  assert.equal(uncovered.length, 0, "concave soldier corner should not leave an open bedding hole");
  const invadingField = layout.field.filter((u) => Math.hypot(u.x - 3.1, u.z - 2.2) < 0.28);
  assert.equal(invadingField.length, 0, "full field pavers must stay out of the re-entrant soldier corner");

  const edgeUnits = [...layout.field, ...layout.cuts];
  let widestGap = 0;
  for (let z = 2.28; z <= 4.15; z += 0.05) {
    let edge = -Infinity;
    for (const unit of edgeUnits) {
      if (unit.x < 2.4) continue;
      const minZ = unit.points ? Math.min(...unit.points.map((p) => p.z)) : unit.z - unit.d / 2;
      const maxZ = unit.points ? Math.max(...unit.points.map((p) => p.z)) : unit.z + unit.d / 2;
      if (z < minZ - 0.002 || z > maxZ + 0.002) continue;
      const right = unit.points
        ? Math.max(...unit.points.map((p) => p.x))
        : unit.x + (Math.abs(Math.cos(unit.rot || 0)) > 0.7 ? unit.w : unit.d) / 2;
      edge = Math.max(edge, right);
    }
    if (Number.isFinite(edge)) widestGap = Math.max(widestGap, 2.898 - edge);
  }
  assert.ok(widestGap <= 0.012, "field courses should meet the concave soldier course without an open bedding strip");

  const cornerCuts = layout.cuts.filter((cut) => cut.x > 2.6 && cut.x < 3.0 && cut.z > 1.9 && cut.z < 2.15);
  assert.ok(cornerCuts.length >= 1, "concave corner field should keep an edge cut");
  assert.ok(
    cornerCuts.every((cut) => cut.rectangular || (cut.points && cut.points.length <= 5)),
    "triangle clipping should not leave a diagonal seam across one corner cut",
  );

  const live = generateHardscapeUnits({
    materialId: "paver-running-bond",
    pattern: "running-bond",
    border: { enabled: true, widthM: 0.2 },
    points: [
      { x: 0, z: 5.4 },
      { x: 6.2, z: 5.4 },
      { x: 6.2, z: 7.6 },
      { x: 3.1, z: 7.6 },
      { x: 3.1, z: 9.8 },
      { x: 0, z: 9.8 },
    ],
  });
  const liveClosers = live.cuts.filter((cut) => cut.x > 2.9 && cut.x < 3.55 && cut.z > 7.22 && cut.z < 7.41);
  assert.ok(liveClosers.length >= 2, "live L patio should keep soldier closers under the re-entrant course");
  assert.ok(
    liveClosers.every((cut) => Math.min(cut.w, cut.d) >= 0.09),
    "live concave soldier closers should stay one installed course, not stacked thin strips",
  );
  const liveUnits = [...live.field, ...live.border, ...live.cuts];
  const liveSamples = [];
  for (let x = 2.92; x <= 3.28; x += 0.04) {
    for (let z = 7.42; z <= 7.78; z += 0.04) {
      if (pointCovered(
        [
          { x: 0, z: 5.4 },
          { x: 6.2, z: 5.4 },
          { x: 6.2, z: 7.6 },
          { x: 3.1, z: 7.6 },
          { x: 3.1, z: 9.8 },
          { x: 0, z: 9.8 },
        ],
        { x, z },
      )) liveSamples.push({ x, z });
    }
  }
  assert.equal(
    liveSamples.filter((p) => !liveUnits.some((u) => unitCoversPoint(u, p))).length,
    0,
    "live concave soldier corner should not leave an open bedding hole",
  );
});

test("polygon paver cuts keep upward front faces", () => {
  const patio = buildHardscapeMesh(
    createHardscape({
      id: "patio-l-cuts",
      kind: "patio",
      materialId: "paver-running-bond",
      pattern: "running-bond",
      border: { enabled: true, widthM: 0.2 },
      points: [
        { x: 0, z: 5.4 },
        { x: 6.2, z: 5.4 },
        { x: 6.2, z: 7.6 },
        { x: 3.1, z: 7.6 },
        { x: 3.1, z: 9.8 },
        { x: 0, z: 9.8 },
      ],
    }),
    matLib,
  );
  let topTris = 0;
  let upward = 0;
  patio.traverse((child) => {
    if (!child.isMesh || child.isInstancedMesh || !child.geometry?.attributes?.normal) return;
    const pos = child.geometry.attributes.position;
    const nor = child.geometry.attributes.normal;
    if (!pos || pos.count < 24) return;
    for (let i = 0; i < pos.count; i += 3) {
      if (nor.getY(i) < 0.9 || nor.getY(i + 1) < 0.9 || nor.getY(i + 2) < 0.9) continue;
      const ax = pos.getX(i + 1) - pos.getX(i);
      const az = pos.getZ(i + 1) - pos.getZ(i);
      const bx = pos.getX(i + 2) - pos.getX(i);
      const bz = pos.getZ(i + 2) - pos.getZ(i);
      const ny = az * bx - ax * bz;
      topTris++;
      if (ny > 0) upward++;
    }
  });
  assert.ok(topTris > 0, "L patio should emit polygon cut tops");
  assert.equal(upward, topTris, "polygon cut tops must face upward so the bedding does not show through");
});

function pointCovered(pts, p) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const pi = pts[i];
    const pj = pts[j];
    const hit = pi.z > p.z !== pj.z > p.z && p.x < ((pj.x - pi.x) * (p.z - pi.z)) / (pj.z - pi.z + 1e-15) + pi.x;
    if (hit) inside = !inside;
  }
  return inside;
}

function unitCoversPoint(unit, p) {
  if (unit.points?.length >= 3) return pointCovered(unit.points, p);
  const c = Math.cos(unit.rot || 0);
  const s = Math.sin(unit.rot || 0);
  const dx = p.x - unit.x;
  const dz = p.z - unit.z;
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  return Math.abs(lx) <= (unit.w || 0) / 2 + 0.004 && Math.abs(lz) <= (unit.d || 0) / 2 + 0.004;
}

test("retaining wall is built from courses, half-bond starters, corners, and caps", () => {
  const wall = generateRetainingWallUnits({
    heightM: 0.52,
    thicknessM: 0.34,
    hasCap: true,
    points: [
      { x: 0, z: 0 },
      { x: 6, z: 0 },
      { x: 6, z: 3 },
    ],
  });
  assert.equal(wall.courses, 3);
  assert.ok(wall.blocks.filter((b) => b.kind === "corner").length === 3);
  assert.ok(wall.caps.length >= 8);
  assert.equal(wall.caps.filter((c) => c.kind === "cap-corner").length, 1);
  assert.ok(wall.caps.every((c) => c.d >= wall.thicknessM + 0.04), "caps should overhang the wall face");
  assert.ok(wall.caps.every((c) => c.d <= wall.thicknessM + 0.06), "caps should stay within a coping overhang");
  assert.ok(wall.caps.every((c) => c.h >= 0.05 && c.h <= 0.07), "caps should read as coping, not wall-course blocks");
  assert.ok(wall.caps.filter((c) => c.kind === "cap").every((c, i, arr) => i === 0 || Math.hypot(c.x - arr[i - 1].x, c.z - arr[i - 1].z) > 0.08), "cap joints should stay visible");
  const odd = wall.blocks.filter((b) => b.course === 1 && b.kind === "block");
  assert.ok(odd[0].w < 0.25);
  const course0 = wall.blocks.filter((b) => b.course === 0).map((b) => ({ x: b.x, z: b.z, rot: b.rot, w: b.w, d: b.d }));
  assert.equal(overlapCount(course0, 0.7), 0);
});

test("unit paver and block wall meshes instance geometry and keep selection tags", () => {
  const patio = buildHardscapeMesh(
    createHardscape({
      id: "patio-units",
      kind: "patio",
      materialId: "paver-running-bond",
      points: rect(3.2, 2.4),
    }),
    matLib,
  );
  const instanced = [];
  patio.traverse((child) => {
    if (child.isInstancedMesh) instanced.push(child);
  });
  assert.ok(instanced.length >= 1);
  assert.ok(instanced[0].count > 30);
  assert.equal(patio.userData.studio.id, "patio-units");
  const fieldMesh = instanced.find((mesh) => mesh.instanceColor && mesh.count > 30);
  assert.ok(fieldMesh?.instanceColor, "field pavers should carry per-unit kiln color");
  let minShade = Infinity;
  let maxShade = -Infinity;
  const units = [];
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  for (let i = 0; i < fieldMesh.count; i++) {
    const shade = fieldMesh.instanceColor.getX(i);
    minShade = Math.min(minShade, shade);
    maxShade = Math.max(maxShade, shade);
    fieldMesh.getMatrixAt(i, matrix);
    position.setFromMatrixPosition(matrix);
    units.push({ x: position.x, z: position.z, shade });
  }
  assert.ok(maxShade - minShade > 0.4, "paver kiln variation should remain readable across the field");
  let neighborSum = 0;
  let neighborN = 0;
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      const dist = Math.hypot(units[i].x - units[j].x, units[i].z - units[j].z);
      if (dist < 0.08 || dist > 0.24) continue;
      neighborSum += Math.abs(units[i].shade - units[j].shade);
      neighborN++;
    }
  }
  assert.ok(neighborN > 20, "patio field should have neighboring paver pairs");
  assert.ok(neighborSum / neighborN > 0.1, "adjacent pavers should differ in kiln tone");
  const tiles = new Map();
  for (const unit of units) {
    const key = `${Math.floor(unit.x / 0.8)}:${Math.floor(unit.z / 0.8)}`;
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key).push(unit.shade);
  }
  const tileMeans = [...tiles.values()].map((vals) => vals.reduce((sum, v) => sum + v, 0) / vals.length);
  const tileRange = Math.max(...tileMeans) - Math.min(...tileMeans);
  assert.ok(tileRange < 0.28, "paver color should not form large blotchy lot patches");

  const concrete = buildHardscapeMesh(
    createHardscape({ id: "walk", kind: "walkway", materialId: "brushed-concrete", points: rect(3, 1.1), border: { enabled: false } }),
    matLib,
  );
  let concreteInstances = 0;
  concrete.traverse((child) => {
    if (child.isInstancedMesh) concreteInstances++;
  });
  assert.equal(concreteInstances, 0);

  const wall = buildStructureMesh(
    {
      id: "wall-1",
      kind: "retaining_wall",
      heightM: 0.52,
      thicknessM: 0.34,
      points: [
        { x: 0, z: 0 },
        { x: 4, z: 0 },
      ],
    },
    matLib,
  );
  let wallInstances = 0;
  wall.traverse((child) => {
    if (child.isInstancedMesh) wallInstances += child.count;
  });
  assert.ok(wallInstances > 8);
  assert.equal(wall.userData.studio.id, "wall-1");

  let frontSpan = 0;
  wall.traverse((child) => {
    if (!child.isInstancedMesh || child.material?.userData?.role !== "split-face") return;
    const pos = child.geometry.attributes.position;
    const index = child.geometry.index;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const triCount = index ? index.count : pos.count;
    for (let i = 0; i < triCount; i += 3) {
      const i0 = index ? index.getX(i) : i;
      const i1 = index ? index.getX(i + 1) : i + 1;
      const i2 = index ? index.getX(i + 2) : i + 2;
      const z0 = pos.getZ(i0);
      const z1 = pos.getZ(i1);
      const z2 = pos.getZ(i2);
      if (z0 > 0.49 && z1 > 0.49 && z2 > 0.49) {
        minZ = Math.min(minZ, z0, z1, z2);
        maxZ = Math.max(maxZ, z0, z1, z2);
      }
    }
    if (Number.isFinite(minZ)) frontSpan = Math.max(frontSpan, maxZ - minZ);
  });
  assert.ok(frontSpan > 0.02, "split-face block geometry should keep readable front relief");
  assert.ok(frontSpan < 0.076, "split-face relief should stay fractured rather than spiked");

  let frontTris = 0;
  wall.traverse((child) => {
    if (!child.isInstancedMesh || child.material?.userData?.role !== "split-face") return;
    const pos = child.geometry.attributes.position;
    const index = child.geometry.index;
    let count = 0;
    const triCount = index ? index.count : pos.count;
    for (let i = 0; i < triCount; i += 3) {
      const i0 = index ? index.getX(i) : i;
      const i1 = index ? index.getX(i + 1) : i + 1;
      const i2 = index ? index.getX(i + 2) : i + 2;
      if (pos.getZ(i0) > 0.49 && pos.getZ(i1) > 0.49 && pos.getZ(i2) > 0.49) count++;
    }
    frontTris = Math.max(frontTris, count);
  });
  assert.ok(frontTris > 24, "split-face should keep a broken front of irregular fracture facets");
  assert.ok(frontTris < 360, "split-face should stay readable rather than dissolving into noisy origami");

  let hasToe = false;
  let hasPebbles = false;
  wall.traverse((child) => {
    if (child.userData?.role === "gravel-toe") hasToe = true;
    if (child.userData?.role === "gravel-pebbles") hasPebbles = true;
  });
  assert.ok(hasToe, "retaining wall should keep a gravel toe at the base");
  assert.ok(hasPebbles, "gravel toe should include readable river-rock units");

  wall.traverse((child) => {
    if (!child.isInstancedMesh || child.material?.userData?.role === "split-face" || child.userData?.role === "gravel-pebbles") return;
    const pos = child.geometry.attributes.position;
    const nor = child.geometry.attributes.normal;
    let zeroN = 0;
    let degen = 0;
    for (let i = 0; i < nor.count; i++) {
      if (Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)) < 1e-6) zeroN++;
    }
    for (let i = 0; i < pos.count; i += 3) {
      const ax = pos.getX(i + 1) - pos.getX(i);
      const ay = pos.getY(i + 1) - pos.getY(i);
      const az = pos.getZ(i + 1) - pos.getZ(i);
      const bx = pos.getX(i + 2) - pos.getX(i);
      const by = pos.getY(i + 2) - pos.getY(i);
      const bz = pos.getZ(i + 2) - pos.getZ(i);
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      if (Math.hypot(cx, cy, cz) < 1e-10) degen++;
    }
    assert.equal(zeroN, 0, "cap units must keep valid normals");
    assert.equal(degen, 0, "cap units must not emit degenerate triangles");
  });

  const outward = { px: [], nx: [], pz: [], nz: [] };
  wall.traverse((child) => {
    if (!child.isInstancedMesh || child.material?.userData?.role !== "split-face") return;
    const pos = child.geometry.attributes.position;
    const nor = child.geometry.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (x > 0.48) outward.px.push(nor.getX(i));
      else if (x < -0.48) outward.nx.push(nor.getX(i));
      else if (z > 0.48) outward.pz.push(nor.getZ(i));
      else if (z < -0.48) outward.nz.push(nor.getZ(i));
    }
  });
  const avg = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(avg(outward.px) > 0.55, "block +X faces must point outward");
  assert.ok(avg(outward.nx) < -0.55, "block -X faces must point outward");
  assert.ok(avg(outward.pz) > 0.55, "block +Z faces must point outward");
  assert.ok(avg(outward.nz) < -0.55, "block -Z faces must point outward");
});
