/**
 * Crisp ground-level building footprint outlines (Layer 2) for honest aerial alignment inspection.
 */
import * as THREE from "three";

export function buildFootprintOutline(b) {
  const w = b.widthM || 12;
  const d = b.depthM || 8;
  const pts =
    Array.isArray(b.footprint) && b.footprint.length >= 3
      ? b.footprint
      : [
          { x: -w / 2, z: -d / 2 },
          { x: w / 2, z: -d / 2 },
          { x: w / 2, z: d / 2 },
          { x: -w / 2, z: d / 2 },
        ];

  const verts = pts.map((p) => new THREE.Vector3(p.x, 0.025, p.z));
  verts.push(verts[0].clone());
  const geo = new THREE.BufferGeometry().setFromPoints(verts);
  const color = b.role === "observed" ? 0xf59e0b : b.role === "neighbor" ? 0x94a3b8 : b.role === "primary" ? 0x1e88e5 : 0x43a047;
  const mat = new THREE.LineBasicMaterial({ color });
  const line = new THREE.Line(geo, mat);
  line.position.set(b.transform?.x || 0, 0, b.transform?.z || 0);
  line.rotation.y = b.transform?.rotationRad || 0;
  return line;
}

export function drapeFootprintOutline(line, sampleHeight) {
  if (!line?.geometry || typeof sampleHeight !== "function") return line;
  const pos = line.geometry.attributes.position;
  const rot = line.rotation.y || 0;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const tx = line.position.x || 0;
  const tz = line.position.z || 0;
  for (let i = 0; i < pos.count; i += 1) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = tx + lx * c + lz * s;
    const wz = tz - lx * s + lz * c;
    pos.setY(i, sampleHeight(wx, wz) + 0.03);
  }
  pos.needsUpdate = true;
  return line;
}
