import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { computeTakeoff } from "../../src/lib/studio-v2/document/takeoff.js";
import { createEmptyDocument, createHardscape, PROVENANCE } from "../../src/lib/studio-v2/document/schema.js";
import { buildHardscapeMesh } from "../../src/lib/studio-v2/engine/HardscapeBuilder.js";
import { drapeObjectOnTerrain, drapedWorldY, terrainSurfaceClearance } from "../../src/lib/studio-v2/engine/terrain-drape.js";
import { sampleTerrainHeight } from "../../src/lib/studio-v2/geo/terrain-sample.js";

const matLib = {
  getTextureInfo: () => ({ repeatM: 1.8 }),
  getMaterial: () => new THREE.MeshStandardMaterial({ color: "#ffffff" }),
};

const patioPoints = [
  { x: 0, z: 0 },
  { x: 6, z: 0 },
  { x: 6, z: 4 },
  { x: 0, z: 4 },
];

function slopeTerrain() {
  return {
    elevationSource: "usgs-3dep",
    status: "available",
    provenance: PROVENANCE.ESTIMATED,
    grid: {
      originX: -10,
      originZ: -10,
      cols: 3,
      rows: 3,
      cellM: 10,
      heights: [0, 1, 2, 0.5, 1.5, 2.5, 1, 2, 3],
    },
  };
}

function worldYs(root) {
  const ys = [];
  root.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  root.traverse((child) => {
    if (child.isInstancedMesh) {
      const matrix = new THREE.Matrix4();
      const position = new THREE.Vector3();
      const quaternion = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      for (let i = 0; i < child.count; i += 1) {
        child.getMatrixAt(i, matrix);
        matrix.decompose(position, quaternion, scale);
        point.copy(position).applyMatrix4(child.matrixWorld);
        ys.push({ x: point.x, y: point.y, z: point.z });
      }
      return;
    }
    const position = child.geometry?.attributes?.position;
    if (!child.isMesh || !position) return;
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
      ys.push({ x: point.x, y: point.y, z: point.z });
    }
  });
  return ys;
}

test("flat terrain keeps hardscape heights unchanged", () => {
  const patio = createHardscape({ kind: "patio", materialId: "brushed-concrete", points: patioPoints });
  const mesh = buildHardscapeMesh(patio, matLib);
  const before = worldYs(mesh).map((item) => item.y);
  drapeObjectOnTerrain(mesh, () => 0, { clearanceM: terrainSurfaceClearance({ grid: null }) });
  const after = worldYs(mesh).map((item) => item.y);
  assert.equal(after.length, before.length);
  for (let i = 0; i < before.length; i += 1) assert.equal(after[i], before[i]);
});

test("sloped terrain drapes patio vertices instead of one average height", () => {
  const terrain = slopeTerrain();
  const patio = createHardscape({ kind: "patio", materialId: "brushed-concrete", points: patioPoints });
  const mesh = buildHardscapeMesh(patio, matLib);
  const sample = (x, z) => sampleTerrainHeight(terrain, x, z);
  drapeObjectOnTerrain(mesh, sample, { clearanceM: terrainSurfaceClearance(terrain) });
  const draped = worldYs(mesh);
  const low = draped.filter((item) => item.x < 0.4);
  const high = draped.filter((item) => item.x > 5.6);
  assert.ok(low.length && high.length);
  const lowY = Math.max(...low.map((item) => item.y));
  const highY = Math.max(...high.map((item) => item.y));
  assert.ok(highY - lowY > 0.4, `expected slope follow, got ${highY - lowY}`);
  for (const item of draped) {
    const terrainY = sample(item.x, item.z);
    assert.ok(item.y + 0.02 >= terrainY, "patio should not sink through the terrain");
  }
});

test("unit pavers follow uneven terrain at each instance", () => {
  const terrain = slopeTerrain();
  const patio = createHardscape({ kind: "patio", materialId: "paver-running-bond", points: patioPoints });
  const mesh = buildHardscapeMesh(patio, matLib);
  const sample = (x, z) => sampleTerrainHeight(terrain, x, z);
  drapeObjectOnTerrain(mesh, sample, { clearanceM: terrainSurfaceClearance(terrain) });
  const units = worldYs(mesh);
  const left = units.filter((item) => item.x < 1.2);
  const right = units.filter((item) => item.x > 4.8);
  assert.ok(left.length && right.length);
  const leftY = left.reduce((sum, item) => sum + item.y, 0) / left.length;
  const rightY = right.reduce((sum, item) => sum + item.y, 0) / right.length;
  assert.ok(rightY - leftY > 0.3);
});

test("draping does not change Studio takeoff quantities", () => {
  const patio = createHardscape({ kind: "walkway", materialId: "brushed-concrete", points: patioPoints });
  const flat = createEmptyDocument();
  flat.hardscapes = [patio];
  const sloped = createEmptyDocument({ terrain: slopeTerrain() });
  sloped.hardscapes = [patio];
  assert.deepEqual(computeTakeoff(flat), computeTakeoff(sloped));
  assert.equal(drapedWorldY(0.09, 1.5, 0.012), 1.602);
});
