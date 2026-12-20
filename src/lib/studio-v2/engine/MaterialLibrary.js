/**
 * PBR Material Library backed by curated 1K CC0-1.0 Poly Haven textures in /studio-v2/assets/.
 * Caches GPU textures, supports repeat/rotation/tint cloning with clean disposal.
 */
import * as THREE from "three";

const FALLBACK_COLORS = {
  "turf-grass": "#587241",
  "red-brick": "#8d493a",
  "lap-siding": "#c5c3bc",
  "stone-veneer": "#8d8a82",
  "asphalt-shingle": "#43464c",
  "painted-trim": "#f0efe9",
  "paver-running-bond": "#9b9389",
  "paver-herringbone": "#a18f7e",
  "paver-cobble": "#847e77",
  "paver-stone": "#9c9a92",
  "brushed-concrete": "#b6b8ba",
  "asphalt-driveway": "#42454a",
  "wood-decking": "#876144",
  "bark-mulch": "#573c28",
  "river-rock": "#7f8284",
};

/**
 * Apply real-world meter UV scaling (triplanar-style planar projection) to every face of a BoxGeometry
 * so stone, brick, pavers, and siding never stretch on narrow piers, borders, or walls.
 */
export function applyBoxWorldUVs(geo, w, h, d, repeatM = 1.8) {
  const rep = Math.max(0.1, repeatM || 1.8);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !nor || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + w * 0.5;
    const y = pos.getY(i) + h * 0.5;
    const z = pos.getZ(i) + d * 0.5;
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    if (ax >= ay && ax >= az) {
      uv.setXY(i, z / rep, y / rep);
    } else if (ay >= ax && ay >= az) {
      uv.setXY(i, x / rep, z / rep);
    } else {
      uv.setXY(i, x / rep, y / rep);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export class MaterialLibrary {
  constructor(renderer) {
    this.renderer = renderer;
    this.maxAnisotropy = Math.min(16, renderer?.capabilities?.getMaxAnisotropy?.() || 4);
    this.loader = new THREE.TextureLoader();
    this.manifest = null;
    this.textureSets = new Map(); // id -> { map, normalMap, armMap, roughnessMap, repeatM, defaultRotationRad }
    this.materialCache = new Map();
    this.ownedTextures = new Set();

    // Shared architectural accent materials (clearcoat reflective architectural glass)
    this.glass = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#182633"),
      metalness: 0.25,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0,
      ior: 1.52,
      envMapIntensity: 2.2,
      emissive: new THREE.Color("#000000"),
      emissiveIntensity: 0,
    });
    this.darkMetal = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#2a2e33"),
      metalness: 0.65,
      roughness: 0.42,
    });
    this.brass = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#b5944b"),
      metalness: 0.8,
      roughness: 0.3,
    });
    this.interiorCore = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#1a1d22"),
      roughness: 0.95,
      metalness: 0,
    });
    this.warmEmissive = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#fff3d1"),
      emissive: new THREE.Color("#ffbe6b"),
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0,
    });
    this.lavaRock = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#2b2624"),
      roughness: 0.95,
      metalness: 0.05,
    });
  }

  async loadManifest() {
    try {
      const r = await fetch("/studio-v2/assets/manifest.json");
      if (!r.ok) throw new Error("manifest missing");
      this.manifest = await r.json();
    } catch {
      this.manifest = { hdris: [], textures: [], models: [] };
    }
    return this.manifest;
  }

  getTextureInfo(id) {
    return this.manifest?.textures?.find((t) => t.id === id) || null;
  }

  _loadTex(url, isColor = false) {
    if (!url) return null;
    const tex = this.loader.load(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.maxAnisotropy;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    this.ownedTextures.add(tex);
    return tex;
  }

  getTextureSet(id) {
    if (this.textureSets.has(id)) return this.textureSets.get(id);
    const info = this.getTextureInfo(id);
    if (!info?.maps?.map) return null;
    const set = {
      map: this._loadTex(info.maps.map, true),
      normalMap: this._loadTex(info.maps.normalMap, false),
      armMap: this._loadTex(info.maps.armMap, false),
      roughnessMap: this._loadTex(info.maps.roughnessMap, false),
      repeatM: info.repeatM || 2.0,
      defaultRotationRad: info.defaultRotationRad || 0,
    };
    this.textureSets.set(id, set);
    return set;
  }

  _configureClone(tex, repeatX, repeatY, rotationRad) {
    if (!tex) return null;
    if (repeatX === 1 && repeatY === 1 && !rotationRad) return tex;
    const c = tex.clone();
    c.needsUpdate = true;
    c.repeat.set(repeatX, repeatY);
    c.rotation = rotationRad || 0;
    c.center.set(0.5, 0.5);
    c.anisotropy = this.maxAnisotropy;
    this.ownedTextures.add(c);
    return c;
  }

  /**
   * Create or retrieve a PBR MeshStandardMaterial scaled to real-world meters.
   */
  getMaterial(
    id,
    {
      tint = "#ffffff",
      repeatX = 1,
      repeatY = 1,
      rotationRad = 0,
      normalScale = 1.05,
      roughness = 1.0,
      metalness = 0.0,
      envMapIntensity = 0.62,
      aoMapIntensity = 0.85,
    } = {},
  ) {
    const info = this.getTextureInfo(id);
    // Clean satin-painted surfaces (trim, fascia, gutters, painted garage doors) avoid blotchy plaster maps
    if (info?.mode === "satin-paint") {
      const satRough = Number((info.roughness ?? Math.min(0.55, roughness)).toFixed(2));
      const key = `${id}|satin|${tint}|${satRough}|${envMapIntensity}`;
      if (this.materialCache.has(key)) return this.materialCache.get(key);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(tint || FALLBACK_COLORS[id] || "#eceae4"),
        roughness: satRough,
        metalness: 0.02,
        envMapIntensity: Math.min(0.65, envMapIntensity),
      });
      this.materialCache.set(key, mat);
      return mat;
    }

    const totalRot = (rotationRad || 0) + (info?.defaultRotationRad || 0);
    const rx = Number(repeatX.toFixed(2));
    const ry = Number(repeatY.toFixed(2));
    const rot = Number(totalRot.toFixed(3));
    const key = `${id}|${tint}|${rx}|${ry}|${rot}|${normalScale}|${roughness}|${envMapIntensity}|${aoMapIntensity}`;
    if (this.materialCache.has(key)) return this.materialCache.get(key);

    const set = this.getTextureSet(id);
    const opts = {
      color: new THREE.Color(tint || "#ffffff"),
      roughness,
      metalness,
      envMapIntensity,
    };

    if (set) {
      opts.map = this._configureClone(set.map, rx, ry, rot);
      if (set.normalMap) {
        opts.normalMap = this._configureClone(set.normalMap, rx, ry, rot);
        opts.normalScale = new THREE.Vector2(normalScale, normalScale);
      }
      if (set.armMap) {
        const arm = this._configureClone(set.armMap, rx, ry, rot);
        opts.aoMap = arm;
        opts.aoMapIntensity = aoMapIntensity;
        opts.roughnessMap = arm;
        opts.metalnessMap = arm;
      } else if (set.roughnessMap) {
        opts.roughnessMap = this._configureClone(set.roughnessMap, rx, ry, rot);
      }
    } else {
      opts.color = new THREE.Color(FALLBACK_COLORS[id] || tint || "#9a9a9a");
      opts.roughness = 0.82;
    }

    const mat = new THREE.MeshStandardMaterial(opts);
    // Only cache once the real texture set is resolved so pre-manifest fallbacks never stick
    if (set) this.materialCache.set(key, mat);
    return mat;
  }

  setNightMode(isNight) {
    if (isNight) {
      this.glass.emissive.set("#ffb866");
      this.glass.emissiveIntensity = 0.65;
      this.warmEmissive.emissiveIntensity = 4.2;
    } else {
      this.glass.emissive.set("#000000");
      this.glass.emissiveIntensity = 0;
      this.warmEmissive.emissiveIntensity = 1.9;
    }
  }

  dispose() {
    for (const m of this.materialCache.values()) m.dispose();
    this.materialCache.clear();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.clear();
    this.textureSets.clear();
    this.glass.dispose();
    this.darkMetal.dispose();
    this.brass.dispose();
    this.interiorCore.dispose();
    this.warmEmissive.dispose();
    this.lavaRock.dispose();
  }
}
