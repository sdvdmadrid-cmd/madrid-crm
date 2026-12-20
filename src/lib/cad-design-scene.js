/**
 * Design scene. The geographic tiles stay in their own group.
 * This module only builds, replaces, and disposes the drawn house and landscape.
 * It does not fetch tiles or images.
 */

import { buildExtrusionMeshes } from "./cad-geometry-3d.js";
import { patternImage } from "./cad-house-materials.js";
import { planVertexToEnu, INCH_TO_M } from "./cad-plan-to-enu.js";

const patternCache = new Map();

/** Drop cached finish textures. The next design build creates them again. */
export function clearPatternTextureCache() {
  for (const texture of patternCache.values()) texture.dispose?.();
  patternCache.clear();
}

function acquirePattern(THREE, patternId, color) {
  if (!patternId) return null;
  const key = `${patternId}|${String(color || "").toLowerCase()}`;
  let texture = patternCache.get(key);
  if (!texture) {
    const image = patternImage(patternId, color, 96);
    if (!image) return null;
    texture = new THREE.DataTexture(image.data, image.width, image.height);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.flipY = false;
    texture.needsUpdate = true;
    texture.userData.sharedPattern = true;
    texture.userData.cacheKey = key;
    texture.userData.refs = 0;
    patternCache.set(key, texture);
  }
  texture.userData.refs += 1;
  return texture;
}

function releasePattern(texture) {
  if (!texture?.userData?.sharedPattern) {
    texture?.dispose?.();
    return;
  }
  texture.userData.refs -= 1;
  if (texture.userData.refs > 0) return;
  patternCache.delete(texture.userData.cacheKey);
  texture.userData.designDisposed = true;
  texture.dispose?.();
}

/** Same key the 3D view uses to decide whether the map scan must mount again. */
export function geographicViewKey(site) {
  if (!Number.isFinite(Number(site?.lat)) || !Number.isFinite(Number(site?.lng))) return "";
  return `${Number(site.lat).toFixed(5)},${Number(site.lng).toFixed(5)}`;
}

export function createDesignLedger() {
  return { geometries: [], materials: [], textures: [] };
}

function track(ledger, geometry, material) {
  if (geometry) ledger.geometries.push(geometry);
  const list = Array.isArray(material) ? material : [material];
  for (const item of list) {
    if (!item) continue;
    ledger.materials.push(item);
    if (item.map && !item.map.userData?.sharedPattern) ledger.textures.push(item.map);
  }
}

function remember(obj, mesh) {
  obj.userData.shapeId = mesh.shapeId || mesh.id || "";
  obj.userData.partId = mesh.partId || "";
  obj.userData.buildingId = mesh.buildingId || "";
  obj.userData.part = mesh.part || "";
  obj.userData.member = mesh.member || "";
  obj.userData.openingId = mesh.openingId || "";
  obj.userData.sceneRole = "design";
  obj.castShadow = !(mesh.glass || Number(mesh.opacity) < 0.92);
  obj.receiveShadow = true;
}

function standardMaterial(THREE, mesh) {
  const opacity = Number.isFinite(Number(mesh.opacity)) ? Number(mesh.opacity) : 1;
  const glass = mesh.glass === true || opacity < 0.92;
  const map = glass ? null : acquirePattern(THREE, mesh.pattern, mesh.color);
  const material = new THREE.MeshStandardMaterial({
    color: map ? "#ffffff" : (mesh.color || "#cbd5e1"),
    map,
    roughness: Number.isFinite(Number(mesh.roughness)) ? Number(mesh.roughness) : 0.8,
    metalness: Number.isFinite(Number(mesh.metalness)) ? Number(mesh.metalness) : 0.02,
    emissive: 0x000000,
    transparent: glass,
    opacity: glass ? Math.min(0.5, opacity) : 1,
    depthWrite: !glass,
    side: mesh.kind === "trimesh" || glass ? THREE.DoubleSide : THREE.FrontSide,
  });
  return material;
}

/** UVs in tile units so a 16 in brick stays 16 in, on the face that the triangle actually shows. */
function writeScaledUvs(THREE, geometry, tileW, tileH) {
  if (!tileW || !tileH) return geometry;
  const geo = geometry.getIndex() ? geometry.toNonIndexed() : geometry;
  if (geo !== geometry) geometry.dispose();
  const pos = geo.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  const put = (index, u, v) => {
    uv[index * 2] = u;
    uv[index * 2 + 1] = v;
  };
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const ax = pos.getX(i);
    const ay = pos.getY(i);
    const az = pos.getZ(i);
    const bx = pos.getX(i + 1);
    const by = pos.getY(i + 1);
    const bz = pos.getZ(i + 1);
    const cx = pos.getX(i + 2);
    const cy = pos.getY(i + 2);
    const cz = pos.getZ(i + 2);
    const nx = Math.abs((by - ay) * (cz - az) - (bz - az) * (cy - ay));
    const ny = Math.abs((bz - az) * (cx - ax) - (bx - ax) * (cz - az));
    const nz = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (ny >= nx && ny >= nz) {
      put(i, ax / tileW, az / tileH);
      put(i + 1, bx / tileW, bz / tileH);
      put(i + 2, cx / tileW, cz / tileH);
    } else if (nx >= nz) {
      put(i, az / tileW, ay / tileH);
      put(i + 1, bz / tileW, by / tileH);
      put(i + 2, cz / tileW, cy / tileH);
    } else {
      put(i, ax / tileW, ay / tileH);
      put(i + 1, bx / tileW, by / tileH);
      put(i + 2, cx / tileW, cy / tileH);
    }
  }
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

function addMesh(THREE, group, mesh, space, site, ledger) {
  let obj = null;
  if (mesh.kind === "trimesh" && mesh.positions?.length) {
    const positions = space === "enu"
      ? mesh.positions.reduce((out, _value, index, source) => {
          if (index % 3 !== 0) return out;
          const enu = planVertexToEnu(site, source[index], source[index + 2], source[index + 1]);
          out.push(enu.x, enu.y, enu.z);
          return out;
        }, [])
      : mesh.positions;
    let geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const unit = space === "enu" ? INCH_TO_M : 1;
    geometry = writeScaledUvs(THREE, geometry, Number(mesh.tileW) * unit, Number(mesh.tileH) * unit);
    const material = standardMaterial(THREE, mesh);
    track(ledger, geometry, material);
    obj = new THREE.Mesh(geometry, material);
  } else if (mesh.kind === "cylinder") {
    const radius = space === "enu" ? Math.max(0.05, mesh.r * INCH_TO_M) : mesh.r;
    const height = space === "enu" ? Math.max(0.05, mesh.heightIn * INCH_TO_M) : mesh.heightIn;
    const geometry = new THREE.CylinderGeometry(radius, radius, height, 10);
    const material = standardMaterial(THREE, mesh);
    track(ledger, geometry, material);
    obj = new THREE.Mesh(geometry, material);
    if (space === "enu") {
      const at = planVertexToEnu(site, mesh.cx, mesh.cy, 0);
      obj.position.set(at.x, height / 2, at.z);
    } else {
      obj.position.set(mesh.cx, height / 2, mesh.cy);
    }
  } else if (mesh.points?.length >= 3) {
    const shape = new THREE.Shape();
    mesh.points.forEach((point, index) => {
      const pair = space === "enu" ? planVertexToEnu(site, point.x, point.y, 0) : null;
      const x = pair ? pair.x : point.x;
      // rotateX(-90°) maps shape Y to -Z. Negate north here so the wall keeps the roof's Z.
      const y = pair ? -pair.z : -point.y;
      if (index === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();
    const depth = space === "enu" ? Math.max(0.02, Number(mesh.heightIn) * INCH_TO_M) : Math.max(0.5, Number(mesh.heightIn));
    let geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const base = Number(mesh.baseIn) || 0;
    if (base) geometry.translate(0, space === "enu" ? base * INCH_TO_M : base, 0);
    const unit = space === "enu" ? INCH_TO_M : 1;
    geometry = writeScaledUvs(THREE, geometry, Number(mesh.tileW) * unit, Number(mesh.tileH) * unit);
    const material = standardMaterial(THREE, mesh);
    track(ledger, geometry, material);
    obj = new THREE.Mesh(geometry, material);
  }
  if (!obj) return;
  remember(obj, mesh);
  group.add(obj);
}

/**
 * Drawn house and landscape only. Ground photos and map tiles are not included.
 * `space: "plan"` is inches for the massing view. `space: "enu"` is meters on the scan.
 */
export function buildDesignGroup(THREE, geometry = {}, { space = "plan", site = null } = {}) {
  const ledger = createDesignLedger();
  const group = new THREE.Group();
  group.name = "fieldbase-design";
  group.userData.sceneRole = "design";
  group.userData.ledger = ledger;
  const placed = site || geometry.site || null;
  const meshes = buildExtrusionMeshes(geometry).filter((mesh) => mesh.kind !== "ground-photo" && mesh.kind !== "meta");
  for (const mesh of meshes) addMesh(THREE, group, mesh, space, placed, ledger);
  return group;
}

export function designSceneProfile(group) {
  let meshes = 0;
  let vertices = 0;
  let triangles = 0;
  const partIds = [];
  const shapeIds = [];
  const textures = new Set();
  group?.traverse((obj) => {
    if (!obj.isMesh) return;
    meshes += 1;
    const count = obj.geometry?.getAttribute?.("position")?.count || 0;
    vertices += count;
    const index = obj.geometry?.getIndex?.();
    triangles += index ? index.count / 3 : count / 3;
    if (obj.userData.partId) partIds.push(obj.userData.partId);
    if (obj.userData.shapeId) shapeIds.push(obj.userData.shapeId);
    if (obj.material?.map) textures.add(obj.material.map);
  });
  return {
    meshes,
    vertices,
    triangles,
    partIds,
    shapeIds,
    geometries: group?.userData?.ledger?.geometries?.length || 0,
    materials: group?.userData?.ledger?.materials?.length || 0,
    textures: textures.size,
  };
}

/** Free GPU resources for one design group. Safe to call more than once. */
export function disposeDesignGroup(group) {
  const result = { geometries: 0, materials: 0, textures: 0 };
  if (!group) return result;
  const seen = new Set();
  const disposeMaterial = (material) => {
    if (!material || seen.has(material)) return;
    seen.add(material);
    if (material.map) {
      releasePattern(material.map);
      if (material.map.userData?.designDisposed || material.map.userData?.sharedPattern !== true) result.textures += 1;
    }
    material.dispose?.();
    result.materials += 1;
  };
  group.traverse((obj) => {
    if (obj.geometry && !seen.has(obj.geometry)) {
      seen.add(obj.geometry);
      obj.geometry.userData.designDisposed = true;
      obj.geometry.dispose?.();
      result.geometries += 1;
    }
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const material of materials) disposeMaterial(material);
    obj.geometry = null;
    obj.material = null;
  });
  const ledger = group.userData?.ledger;
  if (ledger) {
    ledger.geometries.length = 0;
    ledger.materials.length = 0;
    ledger.textures.length = 0;
  }
  group.clear?.();
  return result;
}

/** Swap the design group without touching any sibling, including the tile root. */
export function replaceDesignGroup(parent, previous, next) {
  if (previous && previous !== next) {
    parent?.remove(previous);
    disposeDesignGroup(previous);
  }
  if (next && next.parent !== parent) parent?.add(next);
  return next;
}
