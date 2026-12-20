/**
 * Builder for planting beds (mulch/river-rock + edging) and curated CC0 GLTF trees/shrubs.
 * Never renders fake solid-sphere/cylinder placeholder trees; shows a subtle loading ring while GLTF loads.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { getQualityProfile, resolveRenderQuality } from "./QualityProfile.js";
import { applyBoxWorldUVs } from "./MaterialLibrary.js";

export function buildPlantingBedMesh(bed, matLib) {
  const pts = bed.points || [];
  if (pts.length < 3) return null;

  const group = new THREE.Group();
  group.name = `bed:${bed.id}`;
  const tag = { kind: "bed", id: bed.id };
  group.userData.studio = tag;

  const shape = new THREE.Shape();
  shape.moveTo(pts[0].x, pts[0].z);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, pts[i].z);
  shape.closePath();

  const h = Math.max(0.03, Math.min(0.18, bed.depthM || 0.08));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.03,
    bevelSegments: 2,
  });

  const repeatM = matLib.getTextureInfo(bed.materialId)?.repeatM || 1.5;
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / repeatM, pos.getY(i) / repeatM);
  }
  uv.needsUpdate = true;

  const isMulch = (bed.materialId || "bark-mulch") === "bark-mulch";
  const defaultTint = isMulch ? "#d8b594" : "#ffffff";
  const rawTint = bed.tint;
  const effectiveTint = !rawTint || rawTint === "#ffffff" || (isMulch && rawTint.toLowerCase() === "#6e4e37") ? defaultTint : rawTint;
  const mat = matLib.getMaterial(bed.materialId || "bark-mulch", {
    tint: effectiveTint,
    repeatX: 1,
    repeatY: 1,
    normalScale: 1.45,
    roughness: 0.96,
    envMapIntensity: 0.58,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.y = h + 0.01;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.studio = tag;
  group.add(mesh);

  if (bed.edging?.enabled) {
    const eh = bed.edging.heightM || 0.08;
    const ew = bed.edging.widthM || 0.12;
    const eMat = matLib.getMaterial("brushed-concrete", {
      tint: bed.edging.color || "#c9c2b6",
      repeatX: 1,
      repeatY: 1,
      normalScale: 0.65,
      roughness: 0.86,
      envMapIntensity: 0.55,
    });
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const sw = len + ew * 0.4;
      const sh = eh + 0.025;
      const segGeo = applyBoxWorldUVs(new THREE.BoxGeometry(sw, sh, ew), sw, sh, ew, 1.4);
      const seg = new THREE.Mesh(segGeo, eMat);
      seg.position.set((a.x + b.x) / 2, eh / 2 + 0.015, (a.z + b.z) / 2);
      seg.rotation.y = -Math.atan2(dz, dx);
      seg.castShadow = true;
      seg.receiveShadow = true;
      seg.userData.studio = tag;
      group.add(seg);
    }
  }

  return group;
}

function normalizeGltfRoot(gltf, brighten = 1.0, castShadow = true, maxWidthRatio = 2.2) {
  const root = gltf.scene || new THREE.Group();
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const h = Math.max(0.05, size.y);
  const maxXZ = Math.max(size.x, size.z, 0.05);
  // Prevent wide flat scatter-patch GLTFs (e.g. grass/groundcover) from exploding horizontally onto patios
  let norm = 1 / h;
  if (maxWidthRatio > 0 && maxXZ * norm > maxWidthRatio) {
    norm = maxWidthRatio / maxXZ;
  }

  const wrapper = new THREE.Group();
  root.scale.multiplyScalar(norm);
  root.position.set(-center.x * norm, -box.min.y * norm, -center.z * norm);
  root.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = castShadow;
      child.receiveShadow = true;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.alphaMap || (m.map && m.transparent)) {
          m.alphaTest = 0.42;
          m.transparent = false;
          m.side = THREE.DoubleSide;
        }
        m.envMapIntensity = 0.85;
        if (brighten !== 1.0 && m.color) {
          m.color.multiplyScalar(brighten);
        }
        m.needsUpdate = true;
      }
    }
  });
  wrapper.add(root);
  return wrapper;
}

function pointInPolyXZ(x, z, pts = []) {
  if (pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const zi = pts[i].z;
    const xj = pts[j].x;
    const zj = pts[j].z;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function resolvePlantElevation(x, z, beds = [], groundOffsetM = 0) {
  let y = 0;
  for (const bed of beds || []) {
    if (pointInPolyXZ(x, z, bed.points)) {
      const h = Math.max(0.03, Math.min(0.18, bed.depthM || 0.08));
      // Match top of ExtrudeGeometry (mesh.position.y = h + 0.01, bevelThickness = 0.02)
      y = Math.max(y, h + 0.02);
    }
  }
  return Math.max(0, y + (Number(groundOffsetM) || 0));
}

export class PlantAssetCache {
  constructor(manifest, onModelLoaded) {
    this.manifest = manifest;
    this.onModelLoaded = onModelLoaded;
    this.loader = new GLTFLoader();
    this.prototypes = new Map(); // speciesId -> { lod0, lod1 }
    this.loading = new Set(); // `${speciesId}:${level}`
    this.failed = new Set();
    this.quality = "interactive";
  }

  setManifest(manifest) {
    this.manifest = manifest;
  }

  setQuality(quality) {
    this.quality = resolveRenderQuality(quality);
  }

  _loadLevel(speciesId, level, url, brighten, maxWidthRatio = 2.2) {
    const key = `${speciesId}:${level}`;
    if (!url || this.loading.has(key) || this.failed.has(key)) return;
    const entry = this.prototypes.get(speciesId);
    if (entry?.[level]) return;

    this.loading.add(key);
    this.loader.load(
      url,
      (gltf) => {
        const cur = this.prototypes.get(speciesId) || { lod0: null, lod1: null };
        cur[level] = normalizeGltfRoot(gltf, brighten, level === "lod0", maxWidthRatio);
        this.prototypes.set(speciesId, cur);
        this.loading.delete(key);
        if (this.onModelLoaded) this.onModelLoaded(speciesId);
      },
      undefined,
      () => {
        this.loading.delete(key);
        this.failed.add(key);
      },
    );
  }

  getPrototype(speciesId) {
    const info = this.manifest?.models?.find((m) => m.id === speciesId);
    if (info) {
      const brighten = info.brighten || 1.0;
      const maxWidthRatio = info.maxWidthRatio ?? 2.2;
      this._loadLevel(speciesId, "lod0", info.url, brighten, maxWidthRatio);
      if (info.lod1Url) this._loadLevel(speciesId, "lod1", info.lod1Url, brighten, maxWidthRatio);
    }
    return this.prototypes.get(speciesId) || null;
  }

  buildPlantMesh(plant, beds = []) {
    const px = plant.x || 0;
    const pz = plant.z || 0;
    const info = this.manifest?.models?.find((m) => m.id === plant.speciesId);
    const py = resolvePlantElevation(px, pz, beds, info?.groundOffsetM || 0);
    const group = new THREE.Group();
    group.name = `plant:${plant.id}`;
    group.position.set(px, py, pz);
    group.rotation.y = plant.rotationRad || 0;
    const tag = { kind: "plant", id: plant.id };
    group.userData.studio = tag;

    const proto = this.getPrototype(plant.speciesId);
    const defaultH = plant.kind === "tree" ? 4.5 : plant.kind === "flower" ? 0.6 : 1.0;
    const height = (plant.targetHeightM || defaultH) * (plant.scale || 1);
    const profile = getQualityProfile(this.quality);
    const lodDist = profile.plantLodDistance;

    if (proto?.lod0 || proto?.lod1) {
      const lod = new THREE.LOD();
      lod.userData.studio = tag;
      const high = (proto.lod0 || proto.lod1).clone(true);
      high.scale.setScalar(height);
      high.traverse((c) => {
        if (c.isMesh) c.userData.studio = tag;
      });
      lod.addLevel(high, 0);

      if (proto.lod1) {
        const low = proto.lod1.clone(true);
        low.scale.setScalar(height);
        low.traverse((c) => {
          if (c.isMesh) {
            c.castShadow = profile.plantLodShadows;
            c.userData.studio = tag;
          }
        });
        lod.addLevel(low, lodDist);
      }
      group.add(lod);
    } else {
      // Subtle ground-ring loading marker (never a fake solid lollipop sphere)
      const r = plant.kind === "tree" ? 0.55 : plant.kind === "flower" ? 0.22 : 0.3;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r * 0.72, r, 24),
        new THREE.MeshBasicMaterial({ color: 0x3b8c52, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      ring.userData.studio = tag;
      group.add(ring);
    }

    return group;
  }

  dispose() {
    for (const entry of this.prototypes.values()) {
      for (const root of [entry.lod0, entry.lod1]) {
        if (!root) continue;
        root.traverse((c) => {
          if (c.isMesh) {
            c.geometry?.dispose();
            const mats = Array.isArray(c.material) ? c.material : [c.material];
            for (const m of mats) m?.dispose();
          }
        });
      }
    }
    this.prototypes.clear();
    this.loading.clear();
  }
}
