/**
 * Visual terrain draping for Studio surfaces.
 * Document polygons and takeoff quantities stay unchanged.
 */
import * as THREE from "three";

export function terrainSurfaceClearance(terrain) {
  return terrain?.grid ? 0.012 : 0;
}

export function drapedWorldY(localY, terrainHeight, clearanceM = 0) {
  return Number(localY) + Number(terrainHeight || 0) + Number(clearanceM || 0);
}

function sampleOrZero(sampleHeight, x, z) {
  const height = Number(sampleHeight?.(x, z));
  return Number.isFinite(height) ? height : 0;
}

function drapeMeshVertices(mesh, sampleHeight, clearanceM) {
  const geometry = mesh.geometry;
  const position = geometry?.attributes?.position;
  if (!position) return;
  mesh.updateWorldMatrix(true, false);
  const world = new THREE.Vector3();
  const inverse = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
  for (let i = 0; i < position.count; i += 1) {
    world.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    world.y = drapedWorldY(world.y, sampleOrZero(sampleHeight, world.x, world.z), clearanceM);
    world.applyMatrix4(inverse);
    position.setXYZ(i, world.x, world.y, world.z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

function terrainTilt(sampleHeight, x, z) {
  const step = 0.35;
  const dx = sampleOrZero(sampleHeight, x + step, z) - sampleOrZero(sampleHeight, x - step, z);
  const dz = sampleOrZero(sampleHeight, x, z + step) - sampleOrZero(sampleHeight, x, z - step);
  const normal = new THREE.Vector3(-dx, step * 2, -dz);
  if (normal.lengthSq() < 1e-8) return new THREE.Quaternion();
  normal.normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
}

function drapeInstancedMesh(mesh, sampleHeight, clearanceM) {
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const world = new THREE.Vector3();
  mesh.updateWorldMatrix(true, false);
  for (let i = 0; i < mesh.count; i += 1) {
    mesh.getMatrixAt(i, matrix);
    matrix.decompose(position, quaternion, scale);
    world.copy(position).applyMatrix4(mesh.matrixWorld);
    const height = sampleOrZero(sampleHeight, world.x, world.z);
    position.y += height + clearanceM;
    if (height !== 0 || clearanceM !== 0) {
      quaternion.premultiply(terrainTilt(sampleHeight, world.x, world.z));
    }
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

/** Lift a built hardscape or bed so each surface vertex follows the terrain. */
export function drapeObjectOnTerrain(root, sampleHeight, { clearanceM = 0 } = {}) {
  if (!root) return root;
  root.updateMatrixWorld(true);
  root.traverse((child) => {
    if (child.isInstancedMesh) drapeInstancedMesh(child, sampleHeight, clearanceM);
    else if (child.isMesh) drapeMeshVertices(child, sampleHeight, clearanceM);
  });
  return root;
}
