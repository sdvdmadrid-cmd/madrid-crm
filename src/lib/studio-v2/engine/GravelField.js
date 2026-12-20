/**
 * Drainage gravel as a displaced stone bed plus a sparse near-field of river rock.
 * The bed carries the look at every camera distance. Individual stones stay cheap
 * and never enter the shadow pass.
 */
import * as THREE from "three";
import { hash01 } from "./HardscapeLayout.js";
import { getQualityProfile } from "./QualityProfile.js";

const mapCache = new Map();

function valueNoise(x, y, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash01(x0, y0, seed);
  const n10 = hash01(x0 + 1, y0, seed);
  const n01 = hash01(x0, y0 + 1, seed);
  const n11 = hash01(x0 + 1, y0 + 1, seed);
  return n00 + (n10 - n00) * sx + (n01 + (n11 - n01) * sx - (n00 + (n10 - n00) * sx)) * sy;
}

function fbm(x, y, seed) {
  return valueNoise(x, y, seed) * 0.55 + valueNoise(x * 2.11, y * 2.07, seed + 3) * 0.3 + valueNoise(x * 4.17, y * 4.03, seed + 7) * 0.15;
}

function makeAlbedoTexture(data, size) {
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeNormalTexture(height, size, strength) {
  const data = new Uint8Array(size * size * 4);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = at(x + 1, y) - at(x - 1, y);
      const dy = at(x, y + 1) - at(x, y - 1);
      const nx = -dx * strength;
      const ny = -dy * strength;
      const len = Math.hypot(nx, ny, 1) || 1;
      const i = (y * size + x) * 4;
      data[i] = Math.round((nx / len) * 0.5 * 255 + 127.5);
      data[i + 1] = Math.round((ny / len) * 0.5 * 255 + 127.5);
      data[i + 2] = Math.round((1 / len) * 0.5 * 255 + 127.5);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function gravelMaps() {
  const key = "gravel-bed-v2";
  if (mapCache.has(key)) return mapCache.get(key);
  const size = 512;
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const ny = y / size;
      const cellX = Math.floor(nx * 26);
      const cellY = Math.floor(ny * 26);
      const jx = hash01(cellX, cellY, 3);
      const jy = hash01(cellX, cellY, 9);
      const cx = (cellX + 0.12 + jx * 0.76) / 26;
      const cy = (cellY + 0.12 + jy * 0.76) / 26;
      const dx = (nx - cx) * 26;
      const dy = (ny - cy) * 26;
      const radius = 0.22 + hash01(cellX, cellY, 14) * 0.28;
      const stone = Math.max(0, 1 - Math.hypot(dx * (0.8 + jx * 0.4), dy * (0.8 + jy * 0.4)) / radius);
      const pebble = fbm(nx * 36, ny * 34, 21);
      const grit = hash01(x * 0.37, y * 0.41, 5);
      const gap = stone < 0.12 ? 1 : 0;
      const h = 0.28 + stone * 0.58 + pebble * 0.06 + grit * 0.025 - gap * 0.08;
      height[y * size + x] = h;
      const warm = (hash01(cellX, cellY, 19) - 0.5) * 22;
      const shade = 96 + stone * 78 + pebble * 14 + grit * 7 - gap * 18;
      const i = (y * size + x) * 4;
      albedo[i] = Math.round(Math.min(255, Math.max(0, shade + warm)));
      albedo[i + 1] = Math.round(Math.min(255, Math.max(0, shade + 2)));
      albedo[i + 2] = Math.round(Math.min(255, Math.max(0, shade - 6 - warm * 0.4)));
      albedo[i + 3] = 255;
    }
  }
  const maps = {
    map: makeAlbedoTexture(albedo, size),
    normalMap: makeNormalTexture(height, size, 4.4),
  };
  mapCache.set(key, maps);
  return maps;
}

function makeRiverStoneGeometry() {
  // Rounded river rock. Detail-0 icosahedrons read as crystals; a low-poly
  // sphere stays cheap and keeps a worn, flattened silhouette.
  const geo = new THREE.SphereGeometry(1, 7, 5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 0.88 + hash01(x * 4.4, z * 3.6, 4) * 0.18;
    const pit = hash01(x * 8.2, y * 6.7, 11) * 0.07;
    pos.setXYZ(i, x * n * 1.16, y * 0.4 * (1 - pit), z * n * 0.92);
  }
  geo.computeVertexNormals();
  return geo;
}

function gravelBedMaterial() {
  const maps = gravelMaps();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d2cdc4"),
    map: maps.map,
    normalMap: maps.normalMap,
    roughness: 0.96,
    metalness: 0.01,
    envMapIntensity: 0.2,
  });
  mat.normalScale = new THREE.Vector2(1.35, 1.35);
  mat.userData.role = "gravel-toe";
  return mat;
}

function gravelStoneMaterial() {
  const maps = gravelMaps();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#c4beb4"),
    map: maps.map,
    normalMap: maps.normalMap,
    roughness: 0.86,
    metalness: 0.01,
    envMapIntensity: 0.24,
  });
  mat.normalScale = new THREE.Vector2(0.72, 0.72);
  return mat;
}

function stoneHeight(x, z) {
  const cell = 0.034;
  const ix = Math.floor(x / cell);
  const iz = Math.floor(z / cell);
  let best = 0;
  for (let oz = -1; oz <= 1; oz++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ix + ox;
      const cz = iz + oz;
      const px = (cx + 0.2 + hash01(cx, cz, 2) * 0.6) * cell;
      const pz = (cz + 0.2 + hash01(cx, cz, 6) * 0.6) * cell;
      const radius = 0.011 + hash01(cx, cz, 11) * 0.01;
      const d = Math.hypot(x - px, z - pz);
      const h = Math.max(0, 1 - d / radius);
      best = Math.max(best, h * h * (0.01 + hash01(cx, cz, 17) * 0.012));
    }
  }
  return best;
}

function addBedMesh(group, positions, uvs, indices, material, tag) {
  if (indices.length < 3) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.userData.studio = tag;
  mesh.userData.role = "gravel-toe";
  group.add(mesh);
}

function buildStripBed(a, b, thicknessM, elev) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.08) return null;
  const ux = dx / len;
  const uz = dz / len;
  const nx = -uz;
  const nz = ux;
  const half = thicknessM * 0.5 + 0.34;
  const alongSteps = Math.max(2, Math.round(len / 0.05));
  const acrossSteps = Math.max(6, Math.round((half * 2) / 0.05));
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= alongSteps; i++) {
    const t = i / alongSteps;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    for (let j = 0; j <= acrossSteps; j++) {
      const s = (j / acrossSteps) * 2 - 1;
      const x = px + nx * s * half;
      const z = pz + nz * s * half;
      const edge = Math.max(0, Math.abs(s) - 0.82) / 0.18;
      const y = elev + 0.006 + stoneHeight(x, z) * (1 - edge * 0.65);
      positions.push(x, y, z);
      uvs.push(x * 2.15, z * 2.15);
    }
  }
  const stride = acrossSteps + 1;
  for (let i = 0; i < alongSteps; i++) {
    for (let j = 0; j < acrossSteps; j++) {
      const a0 = i * stride + j;
      const b0 = a0 + 1;
      const c0 = a0 + stride;
      const d0 = c0 + 1;
      indices.push(a0, b0, c0, b0, d0, c0);
    }
  }
  return { positions, uvs, indices };
}

function buildCornerBed(corner, thicknessM, elev) {
  const half = thicknessM * 0.5 + 0.34;
  const steps = Math.max(8, Math.round((half * 2) / 0.05));
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iz = 0; iz <= steps; iz++) {
    for (let ix = 0; ix <= steps; ix++) {
      const x = corner.x - half + (ix / steps) * half * 2;
      const z = corner.z - half + (iz / steps) * half * 2;
      const inside = Math.abs(x - corner.x) < thicknessM * 0.42 && Math.abs(z - corner.z) < thicknessM * 0.42;
      const y = elev + (inside ? 0.002 : 0.006 + stoneHeight(x, z));
      positions.push(x, y, z);
      uvs.push(x * 2.15, z * 2.15);
    }
  }
  const stride = steps + 1;
  for (let iz = 0; iz < steps; iz++) {
    for (let ix = 0; ix < steps; ix++) {
      const a0 = iz * stride + ix;
      indices.push(a0, a0 + stride, a0 + 1, a0 + 1, a0 + stride, a0 + stride + 1);
    }
  }
  return { positions, uvs, indices };
}

function collectStones(pts, thicknessM, spacing, rows) {
  const stones = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.08) continue;
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const steps = Math.max(2, Math.round(len / spacing));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      for (const side of [-1, 1]) {
        for (let row = 0; row < rows; row++) {
          const jitter = hash01(a.x + t * 3.1, a.z + row * 5.2 + side, 17);
          if (jitter < 0.12) continue;
          const along = (hash01(t, row, side + 4) - 0.5) * spacing * 0.45;
          const out = thicknessM * 0.5 + 0.05 + row * (0.09 + spacing * 0.15) + (jitter - 0.5) * 0.02;
          stones.push({
            x: a.x + ux * (len * t + along) + nx * side * out,
            z: a.z + uz * (len * t + along) + nz * side * out,
            s: 0.01 + hash01(t * 9, row, side + 8) * 0.01,
            tone: 0.74 + hash01(t, row + side, 21) * 0.24,
            warm: hash01(t, row, side + 13),
            stretch: 0.86 + hash01(t, row, side + 19) * 0.38,
          });
        }
      }
    }
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const corner = pts[i];
    const half = thicknessM * 0.5 + 0.3;
    const step = spacing * 1.15;
    for (let x = corner.x - half; x <= corner.x + half; x += step) {
      for (let z = corner.z - half; z <= corner.z + half; z += step) {
        if (Math.abs(x - corner.x) < thicknessM * 0.4 && Math.abs(z - corner.z) < thicknessM * 0.4) continue;
        if (hash01(x, z, 8) < 0.18) continue;
        stones.push({
          x: x + (hash01(x, z, 3) - 0.5) * 0.02,
          z: z + (hash01(z, x, 5) - 0.5) * 0.02,
          s: 0.01 + hash01(x, z, 4) * 0.01,
          tone: 0.74 + hash01(z, x, 6) * 0.24,
          warm: hash01(x, z, 9),
          stretch: 0.88 + hash01(z, x, 11) * 0.32,
        });
      }
    }
  }
  return stones;
}

export function buildWallGravel(group, pts, thicknessM, tag, elev, quality = "interactive") {
  if (!pts || pts.length < 2) return;
  const profile = getQualityProfile(quality);
  const bedMat = gravelBedMaterial();
  for (let i = 0; i < pts.length - 1; i++) {
    const bed = buildStripBed(pts[i], pts[i + 1], thicknessM, elev);
    if (bed) addBedMesh(group, bed.positions, bed.uvs, bed.indices, bedMat, tag);
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const bed = buildCornerBed(pts[i], thicknessM, elev);
    addBedMesh(group, bed.positions, bed.uvs, bed.indices, bedMat, tag);
  }

  const stones = collectStones(pts, thicknessM, profile.gravelStoneSpacing, profile.gravelStoneRows);
  if (!stones.length) return;
  const mesh = new THREE.InstancedMesh(makeRiverStoneGeometry(), gravelStoneMaterial(), stones.length);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.studio = tag;
  mesh.userData.role = "gravel-pebbles";
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < stones.length; i++) {
    const p = stones[i];
    dummy.position.set(p.x, elev + 0.008 + p.s * 0.22, p.z);
    dummy.rotation.set((hash01(p.x, p.z, 2) - 0.5) * 0.45, hash01(p.x, p.z, 3) * Math.PI, (hash01(p.x, p.z, 5) - 0.5) * 0.35);
    dummy.scale.set(p.s * p.stretch, p.s * 0.7, p.s * (1.12 - (p.stretch - 1) * 0.25));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    const warm = (p.warm - 0.5) * 0.07;
    color.setRGB(p.tone * 0.96 + warm, p.tone * 0.94, p.tone * 0.9 - warm * 0.25, THREE.LinearSRGBColorSpace);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  group.add(mesh);
}

export function countGravelTriangles(root) {
  let triangles = 0;
  root.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    if (child.userData?.role !== "gravel-toe" && child.userData?.role !== "gravel-pebbles") return;
    const geo = child.geometry;
    const tris = geo.index ? geo.index.count / 3 : (geo.attributes.position?.count || 0) / 3;
    triangles += child.isInstancedMesh ? tris * child.count : tris;
  });
  return Math.round(triangles);
}
