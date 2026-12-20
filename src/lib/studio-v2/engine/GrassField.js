/**
 * Camera-relative lawn detail. The far field stays a PBR turf plane.
 * 3D tufts concentrate near the camera and along hardscape edges.
 */
import * as THREE from "three";
import { getQualityProfile } from "./QualityProfile.js";

function createGrassTuftGeometry() {
  const positions = [];
  const colors = [];
  const indices = [];
  const cBot = new THREE.Color(0x2c3a24);
  const cTop = new THREE.Color(0x627248);
  for (let b = 0; b < 4; b++) {
    const ang = (b * Math.PI * 2) / 4 + 0.18;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const w = 0.015;
    const h = 0.068;
    const lean = 0.02;
    const base = b * 4;
    const pts = [
      [-w, 0, 0, 0],
      [w, 0, 0, 0],
      [-w * 0.42, h * 0.55, lean * 0.32, 0.55],
      [0, h, lean, 1.0],
    ];
    for (const [lx, ly, lz, t] of pts) {
      positions.push(lx * ca - lz * sa, ly, lx * sa + lz * ca);
      const c = cBot.clone().lerp(cTop, t);
      colors.push(c.r, c.g, c.b);
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function pointInPoly(x, z, pts) {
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

export class GrassField {
  constructor(group) {
    this.quality = "interactive";
    this.hidden = false;
    this._exclusions = [];
    this._edgeBlockers = [];
    this._hardscapeBlockers = [];
    this._wallEdges = [];
    this._center = { x: 0, z: 0 };
    this._focus = { x: 0, z: 0 };
    this._heightAt = () => 0;
    this._built = false;
    this._geo = createGrassTuftGeometry();
    this._mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      side: THREE.DoubleSide,
      envMapIntensity: 0.28,
    });
    this.mesh = new THREE.InstancedMesh(this._geo, this._mat, 14000);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = true;
    this.mesh.count = 0;
    this.mesh.name = "instanced-grass";
    group.add(this.mesh);
  }

  get count() {
    return this.mesh.count;
  }

  setQuality(quality) {
    const profile = getQualityProfile(quality);
    if (profile.id === this.quality && this._built) return false;
    this.quality = profile.id;
    if (this._built) this.rebuild();
    return true;
  }

  setHidden(hidden) {
    const next = Boolean(hidden);
    if (next === this.hidden && this._built) return;
    this.hidden = next;
    if (this._built) this.rebuild();
  }

  setHeightSampler(fn) {
    this._heightAt = typeof fn === "function" ? fn : () => 0;
  }

  setCoverage(coverage) {
    this._exclusions = coverage.exclusions || [];
    this._edgeBlockers = coverage.edgeBlockers || [];
    this._hardscapeBlockers = coverage.hardscapeBlockers || [];
    this._wallEdges = coverage.wallEdges || [];
    this._center = coverage.center || { x: 0, z: 0 };
    this.rebuild();
  }

  setFocus(x, z) {
    if (Math.hypot(x - this._focus.x, z - this._focus.z) < 1.35 && this._built) return false;
    this._focus = { x, z };
    if (this._built) this.rebuild();
    return true;
  }

  _hits(list, x, z) {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (x < e.minX || x > e.maxX || z < e.minZ || z > e.maxZ) continue;
      if (e.isBox || pointInPoly(x, z, e.pts)) return true;
    }
    return false;
  }

  rebuild() {
    this._built = true;
    if (this.hidden) {
      this.mesh.visible = false;
      this.mesh.count = 0;
      return;
    }
    this.mesh.visible = true;
    const profile = getQualityProfile(this.quality);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let placed = this._placeWallEdgeTufts(dummy, tint, 0, profile.grassBudget);
    placed = this._placeLawn(dummy, tint, placed, profile);
    this.mesh.count = placed;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  _tintLawn(tint, rand, dry) {
    const hue = 0.2 + (rand() - 0.5) * 0.045;
    const sat = dry ? 0.16 + rand() * 0.07 : 0.2 + rand() * 0.08;
    const lit = dry ? 0.28 + rand() * 0.08 : 0.3 + rand() * 0.09;
    tint.setHSL(hue, sat, lit);
  }

  _placeLawn(dummy, tint, placed, profile) {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const radius = profile.grassRadius;
    const spacing = profile.grassSpacing;
    const minX = this._focus.x - radius;
    const maxX = this._focus.x + radius;
    const minZ = this._focus.z - radius;
    const maxZ = this._focus.z + radius;
    for (let z = minZ; z <= maxZ && placed < profile.grassBudget; z += spacing) {
      for (let x = minX; x <= maxX && placed < profile.grassBudget; x += spacing) {
        const px = x + (rand() - 0.5) * spacing * 0.72;
        const pz = z + (rand() - 0.5) * spacing * 0.72;
        if (this._hits(this._exclusions, px, pz)) continue;
        const dist = Math.hypot(px - this._focus.x, pz - this._focus.z);
        const fade = Math.max(0, 1 - dist / radius);
        if (fade <= 0.04 || rand() > fade * fade * (3 - 2 * fade)) continue;
        const dry = rand() > 0.78;
        dummy.position.set(px, this._heightAt(px, pz), pz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const s = (0.72 + rand() * 0.5) * (0.42 + 0.58 * fade);
        dummy.scale.set(s * 1.08, s * (0.74 + rand() * 0.38), s * 1.08);
        dummy.updateMatrix();
        this.mesh.setMatrixAt(placed, dummy.matrix);
        this._tintLawn(tint, rand, dry);
        this.mesh.setColorAt(placed, tint);
        placed++;
      }
    }
    return placed;
  }

  _placeWallEdgeTufts(dummy, tint, placed, target) {
    const edges = this._wallEdges || [];
    if (!edges.length) return placed;
    let seed = 91;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (const edge of edges) {
      const dx = edge.b.x - edge.a.x;
      const dz = edge.b.z - edge.a.z;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const face = edge.thickness * 0.5 + 0.362 + 0.058;
      const steps = Math.max(2, Math.round(len / 0.12));
      for (let i = 0; i <= steps && placed < target; i++) {
        const t = i / steps;
        for (const side of [-1, 1]) {
          for (const row of [0, 0.028]) {
            if (row > 0 && rand() > 0.45) continue;
            if (placed >= target) break;
            const x = edge.a.x + ux * len * t + nx * side * (face + row + rand() * 0.006) + (rand() - 0.5) * 0.008;
            const z = edge.a.z + uz * len * t + nz * side * (face + row + rand() * 0.006) + (rand() - 0.5) * 0.008;
            if (this._hits(this._edgeBlockers, x, z)) continue;
            const probe = 0.08;
            if (
              this._hits(this._hardscapeBlockers, x + probe, z) ||
              this._hits(this._hardscapeBlockers, x - probe, z) ||
              this._hits(this._hardscapeBlockers, x, z + probe) ||
              this._hits(this._hardscapeBlockers, x, z - probe)
            ) {
              continue;
            }
            dummy.position.set(x, this._heightAt(x, z), z);
            dummy.rotation.set(0, rand() * Math.PI * 2, 0);
            const s = 0.24 + rand() * 0.06;
            dummy.scale.set(s * 0.56, s * (0.3 + rand() * 0.06), s * 0.56);
            dummy.updateMatrix();
            this.mesh.setMatrixAt(placed, dummy.matrix);
            this._tintLawn(tint, rand, rand() > 0.7);
            this.mesh.setColorAt(placed, tint);
            placed++;
          }
        }
      }
    }
    return placed;
  }

  dispose() {
    this._geo?.dispose();
    this._mat?.dispose();
    this.mesh?.dispose();
  }
}
