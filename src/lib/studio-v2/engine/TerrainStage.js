/**
 * Coherent 3D ground stage with clean separation between:
 *  - Seamless 500 x 500 m PBR residential lawn ground fading into atmospheric horizon fog
 *  - Toggleable 120 x 120 m editable workspace grid (explicitly NOT the legal lot line)
 *  - Calibrated aerial imagery reference overlay with smooth feathered alpha border (never a harsh cutout)
 *  - Optional authoritative parcel boundary line (hidden when unavailable)
 */
import * as THREE from "three";
import { sampleTerrainHeight, terrainMeshSegments } from "../geo/terrain-sample.js";
import { GrassField } from "./GrassField.js";

function createFeatherAlphaMap(size = 256, margin = 0.09) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const ny = Math.min(y / size, 1 - y / size);
    const fy = Math.min(1, ny / margin);
    for (let x = 0; x < size; x++) {
      const nx = Math.min(x / size, 1 - x / size);
      const fx = Math.min(1, nx / margin);
      const a = Math.round(fx * fy * (3 - 2 * fx * fy) * 255);
      const i = (y * size + x) * 4;
      img.data[i] = a;
      img.data[i + 1] = a;
      img.data[i + 2] = a;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class TerrainStage {
  constructor(scene, matLib) {
    this.scene = scene;
    this.matLib = matLib;
    this.quality = "interactive";
    this.aerialOpacity = 0.0;
    this._customTurfMat = null;
    this.terrainDoc = null;

    this.group = new THREE.Group();
    this.group.name = "terrain-stage";
    this.scene.add(this.group);

    const turfMat = this._makeTurfMaterial();
    this.workspace = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), turfMat);
    this.workspace.rotation.x = -Math.PI / 2;
    this.workspace.position.y = 0;
    this.workspace.receiveShadow = true;
    this.workspace.name = "ground-raycast";
    this.group.add(this.workspace);

    this.grass = new GrassField(this.group);
    this.grass.setHeightSampler((x, z) => this.sampleHeight(x, z));
    this.grassInst = this.grass.mesh;

    this.grid = new THREE.Group();
    const helper = new THREE.GridHelper(120, 40, 0x6f8b9c, 0x9cb2bf);
    helper.material.opacity = 0.24;
    helper.material.transparent = true;
    this.grid.add(helper);
    this.grid.position.y = 0.008;
    this.grid.visible = false;
    this.group.add(this.grid);

    this.aerialTex = null;
    this.aerialObjectUrl = null;
    this.featherMap = createFeatherAlphaMap(256, 0.09);
    this.aerialMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0,
      transparent: true,
      opacity: 0.0,
      alphaMap: this.featherMap,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.aerialMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.aerialMat);
    this.aerialMesh.rotation.order = "YXZ";
    this.aerialMesh.rotation.set(-Math.PI / 2, Math.PI, 0);
    this.aerialMesh.position.y = 0.005;
    this.aerialMesh.receiveShadow = true;
    this.aerialMesh.visible = false;
    this.group.add(this.aerialMesh);
  }

  _makeTurfMaterial() {
    if (this._customTurfMat) {
      this._customTurfMat.dispose();
      this._customTurfMat = null;
    }
    const base = this.matLib.getMaterial("turf-grass", {
      tint: "#55663c",
      repeatX: 95,
      repeatY: 95,
      normalScale: 1.15,
      roughness: 1.0,
      envMapIntensity: 0.32,
    });
    const mat = base.clone();
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
           #ifdef USE_MAP
             vec2 mUv = vWorldPos.xz * 0.085;
             vec2 rUv = mat2(0.8, -0.6, 0.6, 0.8) * mUv * 1.73;
             float patch1 = texture2D(map, mUv).g;
             float patch2 = texture2D(map, rUv).r;
             float macro = mix(0.78, 1.12, clamp((patch1 * 0.6 + patch2 * 0.4) * 1.35, 0.0, 1.0));
             float stripe = mix(0.96, 1.04, 0.5 + 0.5 * sin(vWorldPos.x * 2.1));
             float dry = smoothstep(0.42, 0.78, patch2);
             diffuseColor.rgb *= macro * stripe * mix(vec3(0.86, 0.94, 0.78), vec3(1.04, 0.97, 0.76), dry * 0.4);
           #endif`,
        );
    };
    mat.customProgramCacheKey = () => (mat.map ? "studio-v2-dual-scale-turf-mapped-v3" : "studio-v2-dual-scale-turf-flat-v3");
    mat.needsUpdate = true;
    this._customTurfMat = mat;
    return mat;
  }

  refreshTurfMaterial() {
    this.workspace.material = this._makeTurfMaterial();
  }

  sampleHeight(x, z) {
    return sampleTerrainHeight(this.terrainDoc, x, z);
  }

  applyTerrain(terrain, quality = this.quality) {
    this.terrainDoc = terrain || null;
    this.quality = quality;
    const segments = terrain?.grid ? terrainMeshSegments(quality) : 1;
    const size = 520;
    this.workspace.geometry.dispose();
    this.workspace.geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    this.workspace.rotation.x = -Math.PI / 2;
    this._displaceGeometry(this.workspace.geometry, 0);
    this.workspace.position.y = 0;

    this.aerialMesh.geometry.dispose();
    const aerialSegs = terrain?.grid ? Math.max(8, Math.round(segments / 2)) : 1;
    this.aerialMesh.geometry = new THREE.PlaneGeometry(1, 1, aerialSegs, aerialSegs);
    this._displaceAerial();
    this.grass.rebuild();
  }

  _displaceGeometry(geometry, yOffset) {
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = -pos.getY(i);
      pos.setZ(i, this.sampleHeight(x, z) + yOffset);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  _displaceAerial() {
    const widthM = this.aerialMesh.scale.x || 1;
    const heightM = this.aerialMesh.scale.y || 1;
    const pos = this.aerialMesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const localX = pos.getX(i) * widthM;
      const localY = pos.getY(i) * heightM;
      const worldX = -localX;
      const worldZ = localY;
      pos.setZ(i, this.sampleHeight(worldX, worldZ) + 0.04);
    }
    pos.needsUpdate = true;
    this.aerialMesh.geometry.computeVertexNormals();
    this.aerialMesh.position.y = 0;
  }

  setQuality(quality) {
    this.quality = quality;
    this.grass.setQuality(quality);
    if (this.terrainDoc?.grid) this.applyTerrain(this.terrainDoc, quality);
  }

  updateView(focusX, focusZ) {
    return this.grass.setFocus(focusX, focusZ);
  }

  updateGrassExclusions(doc) {
    const polys = [];
    const addPoly = (pts, pad = 0.25) => {
      if (!pts || pts.length < 3) return;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      polys.push({ pts, minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad, isBox: false });
    };

    for (const b of doc?.buildings || []) {
      const tx = b.transform?.x || 0;
      const tz = b.transform?.z || 0;
      const rot = b.transform?.rotationRad || 0;
      if (b.footprint?.length >= 3) {
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        addPoly(
          b.footprint.map((p) => ({ x: tx + p.x * c + p.z * s, z: tz - p.x * s + p.z * c })),
          0.35,
        );
      } else {
        const hw = (b.widthM || 10) * 0.5;
        const hd = (b.depthM || 8) * 0.5;
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        const corners = [
          { x: -hw, z: -hd },
          { x: hw, z: -hd },
          { x: hw, z: hd },
          { x: -hw, z: hd },
        ].map((p) => ({ x: tx + p.x * c + p.z * s, z: tz - p.x * s + p.z * c }));
        addPoly(corners, 0.35);
      }
      for (const wing of b.wings || []) {
        const wx = tx + (wing.offsetX || 0) * Math.cos(rot) + (wing.offsetZ || 0) * Math.sin(rot);
        const wz = tz - (wing.offsetX || 0) * Math.sin(rot) + (wing.offsetZ || 0) * Math.cos(rot);
        const wrot = rot + (wing.rotationRad || 0);
        const hw = (wing.widthM || 5) * 0.5;
        const hd = (wing.depthM || 5) * 0.5;
        const c = Math.cos(wrot);
        const s = Math.sin(wrot);
        addPoly(
          [
            { x: -hw, z: -hd },
            { x: hw, z: -hd },
            { x: hw, z: hd },
            { x: -hw, z: hd },
          ].map((p) => ({ x: wx + p.x * c + p.z * s, z: wz - p.x * s + p.z * c })),
          0.3,
        );
      }
    }
    for (const hs of doc?.hardscapes || []) addPoly(hs.points, 0.09);
    for (const bed of doc?.beds || []) addPoly(bed.points, (bed.edging?.enabled ? bed.edging.widthM || 0.12 : 0) + 0.16);
    const wallPolys = [];
    const gravelPolys = [];
    const addBand = (list, a, b, half) => {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) return;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz * half;
      const nz = ux * half;
      const ax = a.x - ux * half;
      const az = a.z - uz * half;
      const bx = b.x + ux * half;
      const bz = b.z + uz * half;
      const pts = [
        { x: ax + nx, z: az + nz },
        { x: bx + nx, z: bz + nz },
        { x: bx - nx, z: bz - nz },
        { x: ax - nx, z: az - nz },
      ];
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      list.push({ pts, minX, maxX, minZ, maxZ, isBox: false });
    };
    for (const st of doc?.structures || []) {
      if (st.kind === "firepit") {
        const r = (st.radiusM || 0.72) + 0.2;
        const sx = st.x || 0;
        const sz = st.z || 0;
        polys.push({ minX: sx - r, maxX: sx + r, minZ: sz - r, maxZ: sz + r, isBox: true });
      } else if (st.kind === "fence") {
        const thickness = st.thicknessM || 0.08;
        const half = thickness * 0.5 + 0.08;
        const pts = st.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const len = Math.hypot(dx, dz);
          if (len < 0.05) continue;
          const nx = (-dz / len) * half;
          const nz = (dx / len) * half;
          addPoly(
            [
              { x: a.x + nx, z: a.z + nz },
              { x: b.x + nx, z: b.z + nz },
              { x: b.x - nx, z: b.z - nz },
              { x: a.x - nx, z: a.z - nz },
            ],
            0.02,
          );
        }
      } else if (st.kind === "retaining_wall") {
        const thickness = st.thicknessM || 0.34;
        const gravelHalf = thickness * 0.5 + 0.362;
        const lawnHalf = gravelHalf + 0.118;
        const pts = st.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          addBand(wallPolys, pts[i], pts[i + 1], lawnHalf);
          addBand(gravelPolys, pts[i], pts[i + 1], gravelHalf);
        }
        for (let i = 1; i < pts.length - 1; i++) {
          const corner = pts[i];
          wallPolys.push({
            minX: corner.x - lawnHalf,
            maxX: corner.x + lawnHalf,
            minZ: corner.z - lawnHalf,
            maxZ: corner.z + lawnHalf,
            isBox: true,
          });
          gravelPolys.push({
            minX: corner.x - gravelHalf,
            maxX: corner.x + gravelHalf,
            minZ: corner.z - gravelHalf,
            maxZ: corner.z + gravelHalf,
            isBox: true,
          });
        }
      }
    }

    const exclusions = polys.concat(wallPolys);
    const wallEdges = [];
    for (const st of doc?.structures || []) {
      if (st.kind !== "retaining_wall") continue;
      const thickness = st.thicknessM || 0.34;
      const pts = st.points || [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (Math.hypot(b.x - a.x, b.z - a.z) < 0.05) continue;
        wallEdges.push({ a, b, thickness });
      }
    }
    let center = { x: 0, z: 0 };
    if (exclusions.length) {
      let sx = 0;
      let sz = 0;
      for (const p of exclusions) {
        sx += (p.minX + p.maxX) * 0.5;
        sz += (p.minZ + p.maxZ) * 0.5;
      }
      center = { x: sx / exclusions.length, z: sz / exclusions.length };
    }
    this.grass.setCoverage({
      exclusions,
      edgeBlockers: polys.concat(gravelPolys),
      hardscapeBlockers: polys,
      wallEdges,
      center,
    });
    this.grass.setFocus(center.x, center.z);
  }

  setAerialPhoto(objectUrl, widthM, heightM, opacity = 0.0, onReady = null) {
    if (this.aerialTex) {
      this.aerialTex.dispose();
      this.aerialTex = null;
    }
    if (this.aerialObjectUrl && this.aerialObjectUrl !== objectUrl) {
      URL.revokeObjectURL(this.aerialObjectUrl);
    }
    this.aerialObjectUrl = objectUrl;

    if (!objectUrl || !widthM || !heightM) {
      this.aerialMesh.visible = false;
      return;
    }

    const loader = new THREE.TextureLoader();
    loader.load(objectUrl, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.matLib.maxAnisotropy;
      this.aerialTex = tex;
      this.aerialMat.map = tex;
      this.aerialMat.opacity = opacity;
      this.aerialMat.needsUpdate = true;
      this.aerialMesh.scale.set(widthM, heightM, 1);
      this._displaceAerial();
      this.aerialMesh.visible = opacity > 0.01;
      onReady?.();
    });
  }

  setAerialOpacity(opacity) {
    this.aerialOpacity = opacity;
    this.aerialMat.opacity = opacity;
    this.aerialMesh.visible = Boolean(this.aerialTex) && opacity > 0.01;
    this.grass.setHidden(opacity > 0.35);
  }

  setGridVisible(visible) {
    this.grid.visible = Boolean(visible);
  }

  dispose() {
    if (this.aerialTex) this.aerialTex.dispose();
    if (this.aerialObjectUrl) URL.revokeObjectURL(this.aerialObjectUrl);
    if (this.featherMap) this.featherMap.dispose();
    if (this._customTurfMat) this._customTurfMat.dispose();
    this.grass.dispose();
    this.workspace.geometry.dispose();
    this.aerialMesh.geometry.dispose();
    this.aerialMat.dispose();
    this.scene.remove(this.group);
  }
}
