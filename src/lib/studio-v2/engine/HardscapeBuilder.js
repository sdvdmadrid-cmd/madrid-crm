/**
 * Parametric builder for patios, walkways, and driveways.
 * Unit pavers are instanced; concrete, asphalt, and deck stay continuous slabs.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { applyBoxWorldUVs } from "./MaterialLibrary.js";
import { generateHardscapeUnits, generateRetainingWallUnits, hash01, isUnitPaverMaterial } from "./HardscapeLayout.js";
import { buildWallGravel } from "./GravelField.js";
import { resolveRenderQuality } from "./QualityProfile.js";

const PAVER_GRAIN = "brushed-concrete";
const unitMapCache = new Map();

export function buildHardscapeMesh(hs, matLib) {
  const pts = hs.points || [];
  if (pts.length < 3) return null;

  const group = new THREE.Group();
  group.name = `hardscape:${hs.id}`;
  const tag = { kind: "hardscape", id: hs.id };
  group.userData.studio = tag;

  if (isUnitPaverMaterial(hs.materialId)) {
    buildUnitPaverSurface(group, hs, matLib, tag);
    return group;
  }

  group.add(buildSlabMesh(hs, matLib, tag, hs.materialId || "brushed-concrete", hs.tint || "#ffffff"));
  if (hs.border?.enabled) addContinuousBorder(group, hs, matLib, tag);
  return group;
}

function buildSlabMesh(hs, matLib, tag, materialId, tint) {
  const pts = hs.points;
  const shape = polygonShape(pts);
  const thickness = hs.thicknessM || 0.08;
  const elev = hs.elevationM ?? 0.01;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  const repeatM = (matLib.getTextureInfo(materialId)?.repeatM || 1.8) * (hs.patternScale || 1.0);
  const rotRad = ((hs.patternRotationDeg || 0) * Math.PI) / 180;
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / repeatM, pos.getY(i) / repeatM);
  uv.needsUpdate = true;
  const mat = matLib.getMaterial(materialId, {
    tint,
    repeatX: 1,
    repeatY: 1,
    rotationRad: rotRad,
    normalScale: 1.25,
    roughness: 0.94,
    envMapIntensity: 0.58,
  });
  const slab = new THREE.Mesh(geo, mat);
  slab.rotation.x = Math.PI / 2;
  slab.position.y = elev + thickness;
  slab.castShadow = true;
  slab.receiveShadow = true;
  slab.userData.studio = tag;
  return slab;
}

function addContinuousBorder(group, hs, matLib, tag) {
  const pts = hs.points;
  const thickness = hs.thicknessM || 0.08;
  const elev = hs.elevationM ?? 0.01;
  const bw = hs.border.widthM || 0.2;
  const bMatId = hs.border.materialId || "paver-cobble";
  const bRep = matLib.getTextureInfo(bMatId)?.repeatM || 1.4;
  const bMat = matLib.getMaterial(bMatId, {
    tint: hs.border.tint || "#767067",
    repeatX: 1,
    repeatY: 1,
    normalScale: 1.25,
    envMapIntensity: 0.55,
  });
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const sw = len + bw * 0.6;
    const sh = thickness + 0.015;
    const segGeo = applyBoxWorldUVs(new THREE.BoxGeometry(sw, sh, bw), sw, sh, bw, bRep);
    const seg = new THREE.Mesh(segGeo, bMat);
    seg.position.set((a.x + b.x) / 2, elev + thickness / 2 + 0.008, (a.z + b.z) / 2);
    seg.rotation.y = -Math.atan2(dz, dx);
    seg.castShadow = true;
    seg.receiveShadow = true;
    seg.userData.studio = tag;
    group.add(seg);
  }
}

function buildUnitPaverSurface(group, hs, matLib, tag) {
  const thickness = hs.thicknessM || 0.08;
  const elev = hs.elevationM ?? 0.01;
  const layout = generateHardscapeUnits(hs);
  const jointH = Math.max(0.02, thickness - 0.005);
  const bed = new THREE.Mesh(
    extrudePolygon(hs.points, jointH),
    matLib.getMaterial(PAVER_GRAIN, {
      tint: "#7a7268",
      repeatX: 1.4,
      repeatY: 1.4,
      normalScale: 0.7,
      roughness: 1,
      envMapIntensity: 0.18,
    }),
  );
  bed.rotation.x = Math.PI / 2;
  bed.position.y = elev + jointH;
  bed.receiveShadow = true;
  bed.userData.studio = tag;
  group.add(bed);

  const fieldTint = hs.tint && hs.tint !== "#ffffff" ? hs.tint : defaultTint(hs.materialId);
  const borderTint = charcoalBorderTint(hs.border?.tint || "#5a534c");
  // Procedural unit grain avoids the mottled plaster map that stained the patio field.
  const fieldMat = unitPaverMaterial(fieldTint, { roughness: 0.84, envMapIntensity: 0.46, normalScale: 0.72 });
  const borderMat = unitPaverMaterial(borderTint, {
    roughness: 0.8,
    envMapIntensity: 0.78,
    normalScale: 0.46,
    contrast: 0.72,
    emissive: "#45423d",
    emissiveIntensity: 0.028,
  });
  const unitH = Math.max(0.05, thickness);
  const top = elev + thickness;

  addInstancedUnits(group, layout.field, fieldMat, tag, unitH, top, true);
  // Soldier units stay flush with the field so re-entrant corners do not fall into a shadowed slot.
  addInstancedUnits(group, layout.border, borderMat, tag, unitH, top, true);
  const rectCuts = layout.cuts.filter((cut) => cut.rectangular);
  const polyCuts = layout.cuts.filter((cut) => !cut.rectangular);
  addInstancedUnits(group, rectCuts, fieldMat, tag, unitH, top, true);
  addCutUnits(group, polyCuts, fieldMat, tag, unitH, top);
}

function defaultTint(materialId) {
  if (materialId === "paver-stone") return "#b7b3aa";
  if (materialId === "paver-cobble") return "#9a9186";
  if (materialId === "paver-herringbone") return "#c4b09a";
  return "#cbbba6";
}

function unitMaterial(matLib, tint, envMapIntensity = 0.42, grain = {}) {
  const base = matLib.getMaterial(grain.materialId || PAVER_GRAIN, {
    tint: "#ffffff",
    repeatX: grain.repeatX ?? 1.55,
    repeatY: grain.repeatY ?? 1.55,
    normalScale: grain.normalScale ?? 0.9,
    roughness: grain.roughness ?? 0.9,
    envMapIntensity,
  });
  const mat = base.clone();
  mat.color = new THREE.Color(tint || "#ffffff");
  return mat;
}

function unitPaverMaterial(tint, opts = {}) {
  const maps = paverSurfaceMaps(opts.contrast ?? 1);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(tint || "#d2c4b0"),
    map: maps.map,
    normalMap: maps.normalMap,
    roughness: opts.roughness ?? 0.86,
    metalness: 0,
    envMapIntensity: opts.envMapIntensity ?? 0.28,
    emissive: new THREE.Color(opts.emissive || "#000000"),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });
  mat.normalScale = new THREE.Vector2(opts.normalScale ?? 0.48, opts.normalScale ?? 0.48);
  return mat;
}

function splitFaceMaterial(tint, seed = 0) {
  const maps = splitFaceMaps(seed);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(tint || "#a89886"),
    map: maps.map,
    normalMap: maps.normalMap,
    roughness: 0.93,
    metalness: 0,
    envMapIntensity: 0.16,
    flatShading: false,
    vertexColors: true,
  });
  mat.normalScale = new THREE.Vector2(1.42, 1.28);
  mat.userData.role = "split-face";
  return mat;
}

function copingMaterial(tint) {
  const maps = copingMaps();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(copingTint(tint)),
    map: maps.map,
    normalMap: maps.normalMap,
    roughness: 0.84,
    metalness: 0,
    envMapIntensity: 0.2,
    flatShading: false,
    vertexColors: true,
  });
  mat.normalScale = new THREE.Vector2(1.18, 1.08);
  mat.userData.role = "coping";
  return mat;
}

function addInstancedUnits(group, units, material, tag, height, top, varied) {
  if (!units.length) return;
  const geo = makePaverGeometry();
  const mesh = new THREE.InstancedMesh(geo, material, units.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.studio = tag;
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    dummy.position.set(u.x, top - height / 2 + (u.lift || 0), u.z);
    dummy.rotation.set(0, u.rot || 0, 0);
    dummy.scale.set(u.w, height, u.d);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    color.copy(unitColor(u, varied));
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  group.add(mesh);
}

function addCutUnits(group, cuts, material, tag, height, top) {
  if (!cuts.length) return;
  const geos = [];
  for (const cut of cuts) {
    if (!cut.points || cut.points.length < 3) continue;
    const geo = makeCutGeometry(cut.points, height);
    if (!geo) continue;
    geo.translate(0, top - height + (cut.lift || 0), 0);
    paintGeometry(geo, unitColor(cut, true));
    geos.push(geo);
  }
  if (!geos.length) return;
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) return;
  const cutMat = material.clone();
  cutMat.vertexColors = true;
  const mesh = new THREE.Mesh(merged, cutMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.studio = tag;
  group.add(mesh);
}

function makeCutGeometry(points, height) {
  const ring = ensureCutRing(points);
  if (ring.length < 3) return null;
  const top = insetRing(ring, 0.0032);
  const positions = [];
  const normals = [];
  const uvs = [];
  const pushTri = (a, b, c, n) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    uvs.push(a[0] * 2.2, a[2] * 2.2, b[0] * 2.2, b[2] * 2.2, c[0] * 2.2, c[2] * 2.2);
  };
  const y0 = 0;
  const y1 = height;
  const chamfer = Math.min(0.0075, height * 0.14);
  // ensureCutRing stores CCW XZ rings. Viewed from above, that order is clockwise,
  // so the top fan is reversed to keep the cut face front-facing.
  for (let i = 1; i < top.length - 1; i++) {
    pushTri(
      [top[0].x, y1, top[0].z],
      [top[i + 1].x, y1, top[i + 1].z],
      [top[i].x, y1, top[i].z],
      [0, 1, 0],
    );
  }
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const ta = top[i];
    const tb = top[(i + 1) % top.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const n = [dz / len, 0, -dx / len];
    pushTri([a.x, y0, a.z], [tb.x, y1 - chamfer, tb.z], [b.x, y0, b.z], n);
    pushTri([a.x, y0, a.z], [ta.x, y1 - chamfer, ta.z], [tb.x, y1 - chamfer, tb.z], n);
    pushTri([ta.x, y1 - chamfer, ta.z], [tb.x, y1, tb.z], [tb.x, y1 - chamfer, tb.z], [n[0], 0.45, n[2]]);
    pushTri([ta.x, y1 - chamfer, ta.z], [ta.x, y1, ta.z], [tb.x, y1, tb.z], [n[0], 0.45, n[2]]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

function ensureCutRing(points) {
  const pts = points.map((p) => ({ x: p.x, z: p.z }));
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.z - b.x * a.z;
  }
  if (area < 0) pts.reverse();
  return pts;
}

function insetRing(points, dist) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const cur = points[i];
    const next = points[(i + 1) % n];
    const e1x = cur.x - prev.x;
    const e1z = cur.z - prev.z;
    const e2x = next.x - cur.x;
    const e2z = next.z - cur.z;
    const l1 = Math.hypot(e1x, e1z) || 1;
    const l2 = Math.hypot(e2x, e2z) || 1;
    const n1x = -e1z / l1;
    const n1z = e1x / l1;
    const n2x = -e2z / l2;
    const n2z = e2x / l2;
    let nx = n1x + n2x;
    let nz = n1z + n2z;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const probe = { x: cur.x + nx * 0.01, z: cur.z + nz * 0.01 };
    const sign = pointInCut(probe, points) ? 1 : -1;
    out.push({ x: cur.x + nx * dist * sign, z: cur.z + nz * dist * sign });
  }
  return out;
}

function pointInCut(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const pi = pts[i];
    const pj = pts[j];
    const intersect = pi.z > p.z !== pj.z > p.z && p.x < ((pj.x - pi.x) * (p.z - pi.z)) / (pj.z - pi.z + 1e-15) + pi.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

function paintGeometry(geo, color) {
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

function unitColor(unit, varied) {
  const x = unit.x ?? 0;
  const z = unit.z ?? 0;
  const ix = Math.round(x * 37);
  const iz = Math.round(z * 41);
  // Per-unit kiln hash. Neighboring pavers differ, without low-frequency lot patches.
  const kiln = hash01(ix, iz, 4);
  const local = hash01(ix + 3, iz - 2, 11);
  const tone = hash01(ix + 9, iz - 6, 23);
  const isBorder = unit.role === "border" || unit.role === "corner";
  const mix = varied ? kiln * 0.78 + local * 0.22 : 0.5 + (local - 0.5) * 0.22;
  const shade = isBorder
    ? 0.922 + (mix - 0.5) * 0.1
    : varied
      ? 0.68 + mix * 0.58
      : 0.978 + (mix - 0.5) * 0.04;
  const warm = (tone - 0.5) * (isBorder ? 0.016 : varied ? 0.12 : 0.008);
  const cool = (local - 0.5) * (varied && !isBorder ? 0.034 : 0);
  const color = new THREE.Color();
  color.setRGB(shade + warm, shade * 0.987 - cool, shade - warm * 0.72 + cool * 0.32, THREE.LinearSRGBColorSpace);
  return color;
}

function charcoalBorderTint(tint) {
  const color = new THREE.Color(tint || "#6a635b");
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl, THREE.SRGBColorSpace);
  // Charcoal stays darker than the field, while remaining readable in shade.
  const lightness = Math.min(0.468, Math.max(0.428, hsl.l * 0.1 + 0.292));
  color.setHSL(hsl.h, Math.min(0.062, Math.max(0.024, hsl.s * 0.28)), lightness, THREE.SRGBColorSpace);
  return `#${color.getHexString()}`;
}

function copingTint(tint) {
  const color = new THREE.Color(tint || "#c9c0b3");
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl, THREE.SRGBColorSpace);
  const lightness = Math.min(0.56, Math.max(0.46, hsl.l * 0.78 + 0.01));
  color.setHSL(hsl.h, Math.min(0.08, Math.max(0.03, hsl.s * 0.7)), lightness, THREE.SRGBColorSpace);
  return `#${color.getHexString()}`;
}

function makeBlockGeometry(seed = 0) {
  const geos = [
    makeBedFace(0.498, true).toNonIndexed(),
    makeBedFace(-0.498, false).toNonIndexed(),
    makeSplitFace("z", 1, seed, 16, 11, 1),
    makeSplitFace("z", -1, seed + 1.9, 16, 11, 1),
    makeSplitFace("x", 1, seed + 3.7, 12, 12, 0.86),
    makeSplitFace("x", -1, seed + 5.4, 12, 12, 0.86),
  ];
  const merged = mergeGeometries(geos, false);
  for (const geo of geos) geo.dispose();
  return merged;
}

function makeBedFace(y, upward) {
  const positions = [-0.5, y, -0.5, 0.5, y, -0.5, 0.5, y, 0.5, -0.5, y, 0.5];
  const ny = upward ? 1 : -1;
  const normals = [0, ny, 0, 0, ny, 0, 0, ny, 0, 0, ny, 0];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  const colors = [0.92, 0.914, 0.904, 0.92, 0.914, 0.904, 0.92, 0.914, 0.904, 0.92, 0.914, 0.904];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(upward ? [0, 3, 1, 1, 3, 2] : [0, 1, 3, 1, 2, 3]);
  return geo;
}

function facePoint(axis, sign, along, y, depth, u, v, tone = 1) {
  if (axis === "z") return { x: along, y, z: sign * depth, u, v, tone };
  return { x: sign * depth, y, z: sign > 0 ? -along : along, u, v, tone };
}

function splitPlateInfo(along, y, seed) {
  const u = along + 0.5;
  const v = y + 0.5;
  const cellsX = 3.3;
  const cellsY = 2.15;
  const cx = Math.floor(u * cellsX + seed * 0.31);
  const cy = Math.floor(v * cellsY + seed * 0.17);
  let nearest = 8;
  let second = 8;
  let plate = 0.5;
  let ixHit = cx;
  let iyHit = cy;
  let pxHit = u;
  let pyHit = v;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const ix = cx + ox;
      const iy = cy + oy;
      const px = (ix + hash01(ix, iy, seed + 1.7)) / cellsX;
      const py = (iy + hash01(ix, iy, seed + 5.3)) / cellsY;
      const dist = Math.hypot(u - px, (v - py) * 1.12);
      if (dist < nearest) {
        second = nearest;
        nearest = dist;
        plate = hash01(ix, iy, seed + 8.9);
        ixHit = ix;
        iyHit = iy;
        pxHit = px;
        pyHit = py;
      } else if (dist < second) {
        second = dist;
      }
    }
  }
  const seamGap = second - nearest;
  const seam = seamGap < 0.026 ? 1 - seamGap / 0.026 : 0;
  return { u, v, plate, seam, ix: ixHit, iy: iyHit, px: pxHit, py: pyHit };
}

function splitRelief(along, y, seed, reliefScale) {
  const info = splitPlateInfo(along, y, seed);
  // Each fracture plate stays one tilted plane. Per-cell noise turns the face into a pixel mosaic.
  const step = info.plate < 0.34 ? -0.016 : info.plate > 0.67 ? 0.015 : (info.plate - 0.5) * 0.01;
  const tiltU = (hash01(info.ix, info.iy, seed + 3.1) - 0.5) * 0.15;
  const tiltV = (hash01(info.ix, info.iy, seed + 6.7) - 0.5) * 0.12;
  const du = along - (info.px - 0.5);
  const dv = y - (info.py - 0.5);
  let height = 0.038 + step + du * tiltU + dv * tiltV - info.seam * 0.0035;
  const edge = Math.min(info.u, 1 - info.u, info.v, 1 - info.v);
  if (edge < 0.026) {
    height -= (0.026 - edge) * 0.09;
  }
  return Math.min(0.06 * reliefScale, Math.max(0.016 * reliefScale, height * reliefScale));
}

function applyCreaseNormals(indexed, creaseDeg = 34) {
  const pos = indexed.attributes.position;
  const uv = indexed.attributes.uv;
  const col = indexed.attributes.color;
  const index = indexed.index;
  const triCount = index.count / 3;
  const faces = [];
  const adjacent = Array.from({ length: pos.count }, () => []);
  for (let t = 0; t < triCount; t++) {
    const i0 = index.getX(t * 3);
    const i1 = index.getX(t * 3 + 1);
    const i2 = index.getX(t * 3 + 2);
    const ax = pos.getX(i0);
    const ay = pos.getY(i0);
    const az = pos.getZ(i0);
    const bx = pos.getX(i1) - ax;
    const by = pos.getY(i1) - ay;
    const bz = pos.getZ(i1) - az;
    const cx = pos.getX(i2) - ax;
    const cy = pos.getY(i2) - ay;
    const cz = pos.getZ(i2) - az;
    let nx = by * cz - bz * cy;
    let ny = bz * cx - bx * cz;
    let nz = bx * cy - by * cx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    faces.push({ nx, ny, nz, ids: [i0, i1, i2] });
    adjacent[i0].push(t);
    adjacent[i1].push(t);
    adjacent[i2].push(t);
  }
  const crease = Math.cos((creaseDeg * Math.PI) / 180);
  const positions = [];
  const uvs = [];
  const colors = [];
  const normals = [];
  for (let t = 0; t < triCount; t++) {
    const face = faces[t];
    for (const vid of face.ids) {
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (const other of adjacent[vid]) {
        const n = faces[other];
        if (n.nx * face.nx + n.ny * face.ny + n.nz * face.nz < crease) continue;
        nx += n.nx;
        ny += n.ny;
        nz += n.nz;
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      positions.push(pos.getX(vid), pos.getY(vid), pos.getZ(vid));
      uvs.push(uv.getX(vid), uv.getY(vid));
      colors.push(col.getX(vid), col.getY(vid), col.getZ(vid));
      normals.push(nx / len, ny / len, nz / len);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

function circumcircleContains(px, py, ax, ay, bx, by, cx, cy) {
  const adx = ax - px;
  const ady = ay - py;
  const bdx = bx - px;
  const bdy = by - py;
  const cdx = cx - px;
  const cdy = cy - py;
  const abdet = adx * bdy - bdx * ady;
  const bcdet = bdx * cdy - cdx * bdy;
  const cadet = cdx * ady - adx * cdy;
  const alift = adx * adx + ady * ady;
  const blift = bdx * bdx + bdy * bdy;
  const clift = cdx * cdx + cdy * cdy;
  return alift * bcdet + blift * cadet + clift * abdet > 1e-14;
}

function delaunayTriangles(points) {
  const n = points.length;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const span = Math.max(maxX - minX, maxY - minY, 0.2) * 24;
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;
  const verts = points.map((p, i) => ({ x: p.x, y: p.y, i }));
  verts.push({ x: midX - span, y: midY - span, i: n });
  verts.push({ x: midX + span, y: midY - span, i: n + 1 });
  verts.push({ x: midX, y: midY + span, i: n + 2 });
  let tris = [{ a: n, b: n + 1, c: n + 2 }];
  const edgeKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  for (let i = 0; i < n; i++) {
    const p = verts[i];
    const bad = [];
    for (const tri of tris) {
      let a = verts[tri.a];
      let b = verts[tri.b];
      let c = verts[tri.c];
      if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0) {
        const swap = b;
        b = c;
        c = swap;
      }
      if (circumcircleContains(p.x, p.y, a.x, a.y, b.x, b.y, c.x, c.y)) bad.push(tri);
    }
    const edgeCount = new Map();
    for (const tri of bad) {
      for (const [u, v] of [
        [tri.a, tri.b],
        [tri.b, tri.c],
        [tri.c, tri.a],
      ]) {
        const key = edgeKey(u, v);
        edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
      }
    }
    tris = tris.filter((tri) => !bad.includes(tri));
    for (const tri of bad) {
      for (const [u, v] of [
        [tri.a, tri.b],
        [tri.b, tri.c],
        [tri.c, tri.a],
      ]) {
        if (edgeCount.get(edgeKey(u, v)) !== 1) continue;
        const A = verts[u];
        const B = verts[v];
        const cross = (B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x);
        tris.push(cross >= 0 ? { a: u, b: v, c: i } : { a: v, b: u, c: i });
      }
    }
  }
  return tris
    .filter((tri) => tri.a < n && tri.b < n && tri.c < n)
    .map((tri) => {
      const A = verts[tri.a];
      const B = verts[tri.b];
      const C = verts[tri.c];
      const cross = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
      return cross >= 0 ? [tri.a, tri.b, tri.c] : [tri.a, tri.c, tri.b];
    });
}

function splitPlateSeeds(seed) {
  const cellsX = 3.15;
  const cellsY = 2.05;
  const seeds = [];
  const nx = Math.ceil(cellsX) + 1;
  const ny = Math.ceil(cellsY) + 1;
  for (let iy = -1; iy <= ny; iy++) {
    for (let ix = -1; ix <= nx; ix++) {
      seeds.push({
        ix,
        iy,
        px: (ix + 0.2 + hash01(ix, iy, seed + 1.7) * 0.6) / cellsX,
        py: (iy + 0.2 + hash01(ix, iy, seed + 5.3) * 0.6) / cellsY,
        plate: hash01(ix, iy, seed + 8.9),
      });
    }
  }
  return seeds;
}

function clipHalfPlane(poly, nx, ny, limit) {
  if (poly.length < 3) return [];
  const out = [];
  const inside = (p) => nx * p.x + ny * p.y <= limit + 1e-7;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ain = inside(a);
    const bin = inside(b);
    if (ain && bin) out.push(b);
    else if (ain !== bin) {
      const da = nx * a.x + ny * a.y - limit;
      const db = nx * b.x + ny * b.y - limit;
      const t = da / (da - db || 1e-12);
      const hit = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      out.push(hit);
      if (bin) out.push(b);
    }
  }
  return out;
}

function voronoiCell(seed, seeds) {
  let poly = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  for (const other of seeds) {
    if (other === seed) continue;
    const nx = other.px - seed.px;
    const ny = other.py - seed.py;
    if (Math.hypot(nx, ny) < 1e-5) continue;
    const mx = (seed.px + other.px) * 0.5;
    const my = (seed.py + other.py) * 0.5;
    poly = clipHalfPlane(poly, nx, ny, nx * mx + ny * my);
    if (poly.length < 3) return [];
  }
  return cleanPoly(poly);
}

function snapUv(p) {
  const scale = 4096;
  return {
    x: Math.round(Math.min(1, Math.max(0, p.x)) * scale) / scale,
    y: Math.round(Math.min(1, Math.max(0, p.y)) * scale) / scale,
  };
}

function cleanPoly(poly) {
  const snapped = poly.map(snapUv);
  const out = [];
  for (const p of snapped) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - p.x, prev.y - p.y) < 1e-6) continue;
    out.push(p);
  }
  if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 1e-6) {
    out.pop();
  }
  return out;
}

function polyArea(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function pointOnSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const cross = abx * apy - aby * apx;
  if (Math.abs(cross) > 1.8e-4) return false;
  const dot = apx * abx + apy * aby;
  const len2 = abx * abx + aby * aby;
  return dot > 1e-8 && dot < len2 - 1e-8;
}

function insertEdgeVertices(plates) {
  const unique = new Map();
  for (const plate of plates) {
    for (const p of plate.poly) unique.set(vertexKey(p), p);
  }
  const verts = [...unique.values()];
  for (const plate of plates) {
    const next = [];
    for (let i = 0; i < plate.poly.length; i++) {
      const a = plate.poly[i];
      const b = plate.poly[(i + 1) % plate.poly.length];
      next.push(a);
      const extras = verts
        .filter((p) => pointOnSegment(p, a, b))
        .sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
      for (const extra of extras) next.push(extra);
    }
    plate.poly = cleanPoly(next);
  }
}

function platePlane(seed, reliefScale) {
  const step = seed.plate < 0.32 ? -0.015 : seed.plate > 0.68 ? 0.016 : (seed.plate - 0.5) * 0.011;
  return {
    step,
    tiltU: (hash01(seed.ix, seed.iy, seed.plate + 3.1) - 0.5) * 0.024,
    tiltV: (hash01(seed.ix, seed.iy, seed.plate + 6.7) - 0.5) * 0.02,
    reliefScale,
  };
}

function plateHeight(plane, u, v) {
  const along = u - 0.5;
  const y = v - 0.5;
  const height = 0.04 + plane.step + along * plane.tiltU + y * plane.tiltV;
  return Math.min(0.06 * plane.reliefScale, Math.max(0.018 * plane.reliefScale, height * plane.reliefScale));
}

function faceOutward(axis, sign) {
  if (axis === "z") return { x: 0, y: 0, z: sign };
  return { x: sign, y: 0, z: 0 };
}

function vertexKey(p) {
  return p.x.toFixed(4) + "," + p.y.toFixed(4);
}

function pushFaceTri(positions, uvs, colors, normals, a, b, c, outward, forcedNormal = null) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const acz = c.z - a.z;
  let nx = aby * acz - abz * acy;
  let ny = abz * acx - abx * acz;
  let nz = abx * acy - aby * acx;
  if (nx * outward.x + ny * outward.y + nz * outward.z < 0) {
    const swap = b;
    b = c;
    c = swap;
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  if (forcedNormal) {
    nx = forcedNormal.x;
    ny = forcedNormal.y;
    nz = forcedNormal.z;
  }
  for (const p of [a, b, c]) {
    positions.push(p.x, p.y, p.z);
    uvs.push(p.u, p.v);
    colors.push(p.tone, p.tone * 0.992, p.tone * 0.978);
    normals.push(nx, ny, nz);
  }
}

function splitPlateNormal(axis, sign, site) {
  const tiltU = site.tiltU;
  const tiltV = site.tiltV;
  let nx;
  let ny;
  let nz;
  if (axis === "z") {
    nx = -sign * tiltU;
    ny = -sign * tiltV;
    nz = sign;
  } else {
    nx = sign;
    ny = -sign * tiltV;
    nz = sign > 0 ? tiltU : -tiltU;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

function snapSplitCells(cells) {
  const reps = [];
  const snap = (p) => {
    for (const rep of reps) {
      if (Math.hypot(rep.u - p.u, rep.v - p.v) < 0.0012) return rep;
    }
    const rep = { u: p.u, v: p.v };
    reps.push(rep);
    return rep;
  };
  for (const cell of cells) {
    const snapped = [];
    for (const p of cell.poly) {
      const q = snap(p);
      const prev = snapped[snapped.length - 1];
      if (prev && prev === q) continue;
      snapped.push(q);
    }
    if (snapped.length > 2 && snapped[0] === snapped[snapped.length - 1]) snapped.pop();
    cell.poly = snapped;
  }
  for (const cell of cells) {
    if (cell.poly.length < 3) continue;
    const next = [];
    for (let i = 0; i < cell.poly.length; i++) {
      const a = cell.poly[i];
      const b = cell.poly[(i + 1) % cell.poly.length];
      next.push(a);
      const inserts = [];
      for (const rep of reps) {
        if (rep === a || rep === b) continue;
        const abx = b.u - a.u;
        const aby = b.v - a.v;
        const ab2 = abx * abx + aby * aby;
        if (ab2 < 1e-10) continue;
        const t = ((rep.u - a.u) * abx + (rep.v - a.v) * aby) / ab2;
        if (t <= 0.002 || t >= 0.998) continue;
        const px = a.u + abx * t;
        const py = a.v + aby * t;
        if (Math.hypot(rep.u - px, rep.v - py) < 0.0012) inserts.push({ t, rep });
      }
      inserts.sort((left, right) => left.t - right.t);
      for (const item of inserts) next.push(item.rep);
    }
    cell.poly = next;
  }
}

function clipSplitHalfPlane(poly, nx, ny, limit) {
  if (poly.length < 3) return [];
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = nx * a.u + ny * a.v - limit;
    const db = nx * b.u + ny * b.v - limit;
    const aInside = da <= 1e-8;
    const bInside = db <= 1e-8;
    if (aInside) out.push(a);
    if (aInside !== bInside) {
      const t = da / (da - db || 1e-8);
      out.push({ u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
    }
  }
  const cleaned = [];
  for (const p of out) {
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.hypot(prev.u - p.u, prev.v - p.v) < 1e-5) continue;
    cleaned.push(p);
  }
  if (cleaned.length > 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first.u - last.u, first.v - last.v) < 1e-5) cleaned.pop();
  }
  return cleaned.length >= 3 ? cleaned : [];
}

function splitFaceSites(seed, count) {
  const sites = [];
  const cols = 3;
  const rows = Math.ceil(count / cols);
  for (let i = 0; i < count; i++) {
    const plate = hash01(i + 1.3, seed, seed + 8.4);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const tiltUSign = hash01(i + 2.4, seed + 6.2, seed + 3.1) < 0.5 ? -1 : 1;
    const tiltVSign = hash01(i + 3.8, seed + 7.5, seed + 6.7) < 0.5 ? -1 : 1;
    sites.push({
      u: Math.min(0.9, Math.max(0.1, (col + 0.2 + hash01(i + 0.7, seed + 2.1, seed + 1.4) * 0.6) / cols)),
      v: Math.min(0.88, Math.max(0.12, (row + 0.2 + hash01(i + 1.9, seed + 4.6, seed + 3.2) * 0.6) / rows)),
      plate,
      step: plate < 0.34 ? -0.015 : plate > 0.67 ? 0.014 : (plate - 0.5) * 0.011,
      tiltU: tiltUSign * (0.028 + hash01(i + 5.1, seed + 1.8, seed + 9.2) * 0.022),
      tiltV: tiltVSign * (0.022 + hash01(i + 6.4, seed + 2.6, seed + 4.4) * 0.018),
    });
  }
  return sites;
}

function splitPlateHeight(site, u, v, reliefScale) {
  const height = 0.036 + site.step + (u - site.u) * site.tiltU + (v - site.v) * site.tiltV;
  return Math.min(0.056 * reliefScale, Math.max(0.02 * reliefScale, height * reliefScale));
}

function nearestSplitSites(sites, u, v) {
  let best = sites[0];
  let second = sites[1] || sites[0];
  let d1 = Infinity;
  let d2 = Infinity;
  for (const site of sites) {
    const d = Math.hypot(u - site.u, v - site.v);
    if (d < d1) {
      d2 = d1;
      second = best;
      d1 = d;
      best = site;
    } else if (d < d2) {
      d2 = d;
      second = site;
    }
  }
  return { best, second, d1, d2 };
}

function makeSplitFace(axis, sign, seed, nx, ny, reliefScale = 1) {
  // Large irregular plates keep a chiseled cleft. Dense fans or forced triangle normals turn it into origami.
  const siteCount = Math.max(8, Math.min(10, Math.round(((nx | 0) + (ny | 0)) / 3)));
  const sites = splitFaceSites(seed, siteCount);
  const cells = sites.map((site, index) => {
    let poly = [
      { u: 0, v: 0 },
      { u: 1, v: 0 },
      { u: 1, v: 1 },
      { u: 0, v: 1 },
    ];
    for (let j = 0; j < sites.length; j++) {
      if (j === index) continue;
      const other = sites[j];
      const nxh = other.u - site.u;
      const nyh = other.v - site.v;
      const limit = (other.u * other.u + other.v * other.v - site.u * site.u - site.v * site.v) * 0.5;
      poly = clipSplitHalfPlane(poly, nxh, nyh, limit);
      if (poly.length < 3) break;
    }
    return { site, poly };
  });
  snapSplitCells(cells);

  const positions = [];
  const uvs = [];
  const colors = [];
  const normals = [];
  const outward = faceOutward(axis, sign);
  const weldedHeight = (u, v) => {
    const { best, second, d1, d2 } = nearestSplitSites(sites, u, v);
    const edgeGap = d2 - d1;
    const h1 = splitPlateHeight(best, u, v, reliefScale);
    const h2 = splitPlateHeight(second, u, v, reliefScale);
    const blend = edgeGap < 0.036 ? 0.5 - edgeGap / 0.072 : 0;
    let height = h1 * (1 - blend) + h2 * blend;
    const rim = Math.min(u, 1 - u, v, 1 - v);
    if (rim < 0.028) height -= (0.028 - rim) * 0.06;
    return Math.min(0.06 * reliefScale, Math.max(0.018 * reliefScale, height));
  };
  const pointAt = (u, v, tone) => {
    const height = weldedHeight(u, v);
    const rim = Math.min(u, 1 - u, v, 1 - v);
    const shaded = rim < 0.045 ? tone * 0.62 : tone;
    const q = facePoint(axis, sign, u - 0.5, v - 0.5, 0.5 + height, u, v, shaded);
    return { ...q, tone: shaded };
  };

  for (const cell of cells) {
    if (cell.poly.length < 3) continue;
    const tone = 0.9 + (cell.site.plate - 0.5) * 0.2;
    const plateNormal = splitPlateNormal(axis, sign, cell.site);
    let cu = 0;
    let cv = 0;
    for (const p of cell.poly) {
      cu += p.u;
      cv += p.v;
    }
    cu /= cell.poly.length;
    cv /= cell.poly.length;
    const centerHeight = splitPlateHeight(cell.site, cu, cv, reliefScale);
    const centerQ = facePoint(axis, sign, cu - 0.5, cv - 0.5, 0.5 + centerHeight, cu, cv, tone);
    const center = { ...centerQ, tone };
    for (let i = 0; i < cell.poly.length; i++) {
      const a = cell.poly[i];
      const b = cell.poly[(i + 1) % cell.poly.length];
      pushFaceTri(positions, uvs, colors, normals, center, pointAt(a.u, a.v, tone), pointAt(b.u, b.v, tone), outward, plateNormal);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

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
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbm(x, y, seed) {
  return valueNoise(x, y, seed) * 0.54 + valueNoise(x * 2.07, y * 2.13, seed + 3) * 0.29 + valueNoise(x * 4.21, y * 4.07, seed + 7) * 0.17;
}

function paverSurfaceMaps(contrast = 1) {
  const key = `paver-v14:${contrast.toFixed(2)}`;
  if (unitMapCache.has(key)) return unitMapCache.get(key);
  const size = 256;
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = hash01(x * 0.73, y * 0.69, 11);
      const speck = hash01(Math.floor(x / 3), Math.floor(y / 3), 17);
      const kiln = fbm(x * 0.028, y * 0.026, 6);
      const wash = fbm(x * 0.018, y * 0.016, 9);
      const h = 0.5 + grain * 0.12 * contrast + speck * 0.06 * contrast + (kiln - 0.5) * 0.04 + (wash - 0.5) * 0.02;
      height[y * size + x] = h;
      // Fine kiln grain plus a light wash keeps each unit readable without blotchy patio patches.
      const shade = 0.7 + (h - 0.54) * 0.26 * contrast + (speck - 0.5) * 0.045 * contrast + (wash - 0.5) * 0.025 * contrast;
      const i = (y * size + x) * 4;
      albedo[i] = Math.round(Math.min(255, Math.max(0, shade * 255)));
      albedo[i + 1] = Math.round(Math.min(255, Math.max(0, shade * 246)));
      albedo[i + 2] = Math.round(Math.min(255, Math.max(0, shade * 230)));
      albedo[i + 3] = 255;
    }
  }
  const maps = {
    map: makeAlbedoTexture(albedo, size),
    normalMap: makeNormalTexture(height, size, 1.05),
  };
  unitMapCache.set(key, maps);
  return maps;
}

function splitFaceMaps(seed = 0) {
  const key = `split-face-v130:${seed.toFixed(2)}`;
  if (unitMapCache.has(key)) return unitMapCache.get(key);
  const size = 512;
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / (size - 1);
      const ny = y / (size - 1);
      const grain = hash01(x * 0.91, y * 0.87, 14 + seed);
      const sand = hash01(Math.floor(x / 1.8), Math.floor(y / 1.9), 18 + seed);
      const stone = hash01(Math.floor(x / 4.6), Math.floor(y / 4.3), 22 + seed);
      const pore = fbm(nx * 18.6, ny * 18.2, 15 + seed);
      const pit = pore < 0.27 ? (0.27 - pore) * 0.4 : 0;
      const fleckH = stone > 0.68 ? 0.07 : sand > 0.72 ? 0.03 : 0;
      const plate = splitPlateInfo(nx - 0.5, ny - 0.5, seed);
      // Fine split-face aggregate. Low-frequency wash stays out so the face does not stain.
      const h = 0.48 - plate.seam * 0.006 + sand * 0.055 + stone * 0.07 + grain * 0.04 + fleckH - pit * 1.05;
      height[y * size + x] = h;
      const fleck = stone > 0.74 ? 0.062 : stone < 0.18 ? -0.038 : sand > 0.8 ? 0.028 : (sand - 0.5) * 0.026;
      const shade = 0.812 + (plate.plate - 0.5) * 0.004 + grain * 0.04 + fleck - pit * 0.042;
      const i = (y * size + x) * 4;
      albedo[i] = Math.round(Math.min(255, Math.max(0, shade * 206)));
      albedo[i + 1] = Math.round(Math.min(255, Math.max(0, shade * 198)));
      albedo[i + 2] = Math.round(Math.min(255, Math.max(0, shade * 184)));
      albedo[i + 3] = 255;
    }
  }
  const maps = {
    map: makeAlbedoTexture(albedo, size),
    normalMap: makeNormalTexture(height, size, 3.15),
  };
  unitMapCache.set(key, maps);
  return maps;
}

function copingMaps() {
  const key = "coping-v110";
  if (unitMapCache.has(key)) return unitMapCache.get(key);
  const size = 256;
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = hash01(x * 0.86, y * 0.82, 5);
      const speck = hash01(Math.floor(x / 1.8), Math.floor(y / 1.7), 13);
      const trowel = fbm(x * 0.018, y * 0.04, 8);
      const pore = hash01(Math.floor(x / 4.2), Math.floor(y / 3.6), 27);
      const tool = Math.sin((y * 0.12 + fbm(x * 0.03, y * 0.02, 4) * 0.4) * Math.PI) * 0.016;
      const h = 0.5 + grain * 0.02 + speck * 0.012 + (trowel - 0.5) * 0.09 + tool - (pore < 0.1 ? 0.012 : 0);
      height[y * size + x] = h;
      const shade = 0.968 + (h - 0.51) * 0.08 + (speck - 0.5) * 0.014 - (pore < 0.1 ? 0.01 : 0);
      const i = (y * size + x) * 4;
      albedo[i] = Math.round(Math.min(255, Math.max(0, shade * 244)));
      albedo[i + 1] = Math.round(Math.min(255, Math.max(0, shade * 238)));
      albedo[i + 2] = Math.round(Math.min(255, Math.max(0, shade * 226)));
      albedo[i + 3] = 255;
    }
  }
  const maps = {
    map: makeAlbedoTexture(albedo, size),
    normalMap: makeNormalTexture(height, size, 1.05),
  };
  unitMapCache.set(key, maps);
  return maps;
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
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const i = (y * size + x) * 4;
      data[i] = Math.round((nx / len * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny / len * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((nz / len * 0.5 + 0.5) * 255);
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

function makeCapGeometry() {
  // Tooled coping: eased arris, underside drip groove, and a light crown.
  const shape = new THREE.Shape();
  shape.moveTo(-0.34, -0.4);
  shape.lineTo(0.34, -0.4);
  shape.lineTo(0.34, -0.28);
  shape.lineTo(0.43, -0.28);
  shape.lineTo(0.43, -0.15);
  shape.lineTo(0.5, -0.15);
  shape.lineTo(0.5, 0.3);
  shape.lineTo(0.455, 0.42);
  shape.lineTo(0.2, 0.5);
  shape.lineTo(-0.2, 0.5);
  shape.lineTo(-0.455, 0.42);
  shape.lineTo(-0.5, 0.3);
  shape.lineTo(-0.5, -0.15);
  shape.lineTo(-0.43, -0.15);
  shape.lineTo(-0.43, -0.28);
  shape.lineTo(-0.34, -0.28);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -0.5);
  geo.rotateY(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0.42) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const crown = (fbm(x * 4.6 + 1.2, z * 4.1, 3.4) - 0.5) * 0.004;
    const trowel = (fbm(x * 9.2, z * 2.8, 7.1) - 0.5) * 0.003;
    // Keep the shell below the tooled coping skin so the surface relief stays visible.
    pos.setY(i, Math.min(0.472, y + crown + trowel));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const shell = geo.index ? geo.toNonIndexed() : geo;
  paintCapShell(shell);
  const top = makeCapTopDetail().toNonIndexed();
  const detailed = mergeGeometries([shell, top], false);
  if (shell !== geo) shell.dispose();
  top.dispose();
  geo.dispose();
  detailed.computeVertexNormals();
  assignUnitUVs(detailed);
  detailed.computeBoundingBox();
  detailed.computeBoundingSphere();
  return detailed;
}

function paintCapShell(geo) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nor ? nor.getY(i) : 0;
    const drip = ny < -0.2 && Math.abs(z) > 0.38 && y < -0.08;
    // Groove faces stay darker; the front lip stays light so the drip edge reads as stone.
      const shade = drip ? 0.16 : ny < -0.35 || y < -0.18 ? 0.42 : y > 0.38 ? 1.04 : 0.9;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade * 0.996;
    colors[i * 3 + 2] = shade * 0.988;
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

function makeCapTopDetail() {
  const nx = 24;
  const nz = 16;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = -0.455 + (i / nx) * 0.91;
      const z = -0.4 + (j / nz) * 0.8;
      // Cap instances scale Y by about 0.06 m, so unit relief must be large enough to read as coping texture.
      const trowel = (fbm(x * 6.8 + 0.6, z * 8.6, 4.8) - 0.5) * 0.03;
      const grit = (hash01(Math.round((x + 0.5) * 30), Math.round((z + 0.5) * 24), 12.4) - 0.5) * 0.012;
      const tool = Math.sin((x * 4.4 + fbm(x * 1.6, z * 1.4, 2.2) * 0.45) * Math.PI) * 0.01;
      const crown = (1 - Math.min(1, Math.abs(z) / 0.38)) * 0.11;
      const edgeDrop = Math.max(0, Math.abs(z) - 0.24) * 0.22;
      const y = 0.516 + trowel + grit + tool + crown - edgeDrop;
      positions.push(x, y, z);
      uvs.push((x + 0.5) * 1.35, (z + 0.5) * 1.35);
      const shade = 1.05 + trowel * 0.34 + tool * 0.4 + crown * 0.28 - edgeDrop * 0.72;
      colors.push(shade, shade * 0.996, shade * 0.988);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      // +X cross +Z points down, so reverse the winding for an upward coping face.
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function assignIndexedWallUVs(geo, face, scale = 1) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const kind = face?.[i] || 0;
    if (kind === 1) uv.setXY(i, (x + 0.5) * scale, (y + 0.5) * scale);
    else if (kind === 2) uv.setXY(i, (z + 0.5) * scale, (y + 0.5) * scale);
    else uv.setXY(i, (x + 0.5) * scale, (z + 0.5) * scale);
  }
  uv.needsUpdate = true;
  return geo;
}

function makePaverGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, -0.46);
  shape.lineTo(0.46, -0.46);
  shape.lineTo(0.46, 0.46);
  shape.lineTo(-0.46, 0.46);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.9,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.035,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.45);
  geo.rotateX(-Math.PI / 2);
  assignUnitUVs(geo);
  geo.computeBoundingBox();
  return geo;
}

function assignUnitUVs(geo) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !nor || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(nor.getY(i)) > 0.55) uv.setXY(i, x + 0.5, z + 0.5);
    else if (Math.abs(nor.getX(i)) > 0.55) uv.setXY(i, z + 0.5, y + 0.5);
    else uv.setXY(i, x + 0.5, y + 0.5);
  }
  uv.needsUpdate = true;
  return geo;
}

function polygonShape(pts) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0].x, pts[0].z);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, pts[i].z);
  shape.closePath();
  return shape;
}

function extrudePolygon(pts, depth) {
  return new THREE.ExtrudeGeometry(polygonShape(pts), { depth, bevelEnabled: false });
}

/**
 * Parametric builder for landscape structures: retaining/sitting walls with coping,
 * cedar privacy fences, and circular stone fire pits.
 */
export function buildStructureMesh(st, matLib, options = {}) {
  if (!st?.kind) return null;
  const group = new THREE.Group();
  group.name = `structure:${st.id}`;
  const tag = { kind: "structure", id: st.id };
  group.userData.studio = tag;
  const elev = st.elevationM || 0;

  if (st.kind === "firepit") {
    const r = st.radiusM || 0.72;
    const h = st.heightM || 0.44;
    const thick = st.thicknessM || 0.24;
    const matId = st.materialId || "stone-veneer";
    const rep = matLib.getTextureInfo(matId)?.repeatM || 1.6;
    const wallMat = matLib.getMaterial(matId, { tint: st.tint || "#d8d2c6", repeatX: 1, repeatY: 1, normalScale: 1.25 });
    const capMat = matLib.getMaterial("brushed-concrete", { tint: st.capColor || "#dbd6cb", repeatX: 1, repeatY: 1, normalScale: 0.55, roughness: 0.82 });
    const segs = 16;
    const midR = r - thick * 0.5;
    const segLen = (2 * Math.PI * midR) / segs + 0.04;
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const bx = Math.cos(ang) * midR;
      const bz = Math.sin(ang) * midR;
      const geo = applyBoxWorldUVs(new THREE.BoxGeometry(thick, h, segLen), thick, h, segLen, rep);
      const blk = new THREE.Mesh(geo, wallMat);
      blk.position.set(bx, elev + h / 2, bz);
      blk.rotation.y = -ang;
      blk.castShadow = true;
      blk.receiveShadow = true;
      blk.userData.studio = tag;
      group.add(blk);

      if (st.hasCap !== false) {
        const cw = thick + 0.08;
        const cl = segLen + 0.02;
        const cGeo = applyBoxWorldUVs(new THREE.BoxGeometry(cw, 0.065, cl), cw, 0.065, cl, 1.4);
        const cap = new THREE.Mesh(cGeo, capMat);
        cap.position.set(bx, elev + h + 0.032, bz);
        cap.rotation.y = -ang;
        cap.castShadow = true;
        cap.receiveShadow = true;
        cap.userData.studio = tag;
        group.add(cap);
      }
    }
    // Recessed lava rock bed + crossed firewood logs
    const innerR = Math.max(0.2, r - thick - 0.01);
    const bed = new THREE.Mesh(new THREE.CylinderGeometry(innerR, innerR, 0.14, 18), matLib.lavaRock);
    bed.position.y = elev + 0.08;
    bed.receiveShadow = true;
    bed.userData.studio = tag;
    group.add(bed);
    const logMat = matLib.getMaterial("wood-decking", { tint: "#5c4028", repeatX: 1, repeatY: 1, roughness: 0.92 });
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, innerR * 1.45, 7), logMat);
      const a = (i / 4) * Math.PI + 0.3;
      log.position.set(Math.cos(a) * 0.06, elev + 0.21, Math.sin(a) * 0.06);
      log.rotation.set(0.32, a, Math.PI / 2 - 0.22);
      log.castShadow = true;
      log.userData.studio = tag;
      group.add(log);
    }
    group.position.set(st.x || 0, 0, st.z || 0);
    return group;
  }

  const pts = st.points || [];
  if (pts.length < 2) return null;

  if (st.kind === "fence") {
    const h = st.heightM || 1.85;
    const matId = st.materialId || "cedar-fence";
    const rep = matLib.getTextureInfo(matId)?.repeatM || 2.0;
    const panelMat = matLib.getMaterial(matId, { tint: st.tint || "#c89b6e", repeatX: 1, repeatY: 1, normalScale: 1.0, roughness: 0.85 });
    const postMat = matLib.getMaterial(matId, { tint: "#9c724b", repeatX: 1, repeatY: 1, normalScale: 0.8, roughness: 0.88 });
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      const ang = -Math.atan2(dz, dx);
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const pGeo = applyBoxWorldUVs(new THREE.BoxGeometry(len, h, 0.055), len, h, 0.055, rep);
      const panel = new THREE.Mesh(pGeo, panelMat);
      panel.position.set(mx, elev + h / 2, mz);
      panel.rotation.y = ang;
      panel.castShadow = true;
      panel.receiveShadow = true;
      panel.userData.studio = tag;
      group.add(panel);

      // Top cap rail
      const capGeo = applyBoxWorldUVs(new THREE.BoxGeometry(len + 0.08, 0.055, 0.12), len + 0.08, 0.055, 0.12, 1.5);
      const cap = new THREE.Mesh(capGeo, postMat);
      cap.position.set(mx, elev + h + 0.025, mz);
      cap.rotation.y = ang;
      cap.castShadow = true;
      cap.receiveShadow = true;
      cap.userData.studio = tag;
      group.add(cap);

      // Vertical posts every ~2.4 m
      const postCount = Math.max(2, Math.ceil(len / 2.4) + 1);
      for (let p = 0; p < postCount; p++) {
        if (i > 0 && p === 0) continue;
        const t = p / (postCount - 1);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.115, h + 0.08, 0.115), postMat);
        post.position.set(a.x + dx * t, elev + (h + 0.08) / 2, a.z + dz * t);
        post.rotation.y = ang;
        post.castShadow = true;
        post.receiveShadow = true;
        post.userData.studio = tag;
        group.add(post);
      }
    }
    return group;
  }

  // Segmental retaining / sitting wall: individual blocks, running-bond courses, corners, and caps.
  const layout = generateRetainingWallUnits(st);
  const blockTint = st.tint && st.tint !== "#ffffff" ? st.tint : "#a89886";
  const capTint = st.capColor || "#b7aea0";
  const quality = resolveRenderQuality(options.quality || "presentation");
  const blockSeeds = [0, 1.7, 3.4, 5.1];
  const blockMats = blockSeeds.map((seed) => splitFaceMaterial(blockTint, seed));
  const capMat = copingMaterial(capTint);
  const baseMat = unitPaverMaterial("#8f877c", { roughness: 0.95, envMapIntensity: 0.18, normalScale: 0.16, contrast: 0.36 });
  const coreMat = matLib.getMaterial("brushed-concrete", {
    tint: "#6d655b",
    repeatX: 1,
    repeatY: 1,
    normalScale: 0.35,
    roughness: 1,
    envMapIntensity: 0.12,
  });

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.08) continue;
    const coreH = layout.heightM || st.heightM || 0.52;
    const core = new THREE.Mesh(new THREE.BoxGeometry(len, coreH, Math.max(0.08, (st.thicknessM || 0.34) - 0.04)), coreMat);
    core.position.set((a.x + b.x) / 2, elev + 0.016 + coreH / 2, (a.z + b.z) / 2);
    core.rotation.y = -Math.atan2(dz, dx);
    core.castShadow = true;
    core.receiveShadow = true;
    core.userData.studio = tag;
    group.add(core);

    const baseW = len + 0.004;
    const baseH = 0.01;
    const baseD = (st.thicknessM || 0.34) + 0.004;
    const baseGeo = applyBoxWorldUVs(new THREE.BoxGeometry(baseW, baseH, baseD), baseW, baseH, baseD, 0.85);
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set((a.x + b.x) / 2, elev + baseH / 2 - 0.002, (a.z + b.z) / 2);
    base.rotation.y = -Math.atan2(dz, dx);
    base.receiveShadow = true;
    base.userData.studio = tag;
    group.add(base);
  }

  buildWallGravel(group, pts, st.thicknessM || 0.34, tag, elev, quality);

  const padH = 0.018;
  const blockGeos = blockSeeds.map((seed) => makeBlockGeometry(seed));
  addWallInstances(group, layout.blocks, blockMats, tag, elev, blockGeos, padH);
  addWallInstances(group, layout.caps, capMat, tag, elev, [makeCapGeometry()], padH);
  addCapDripShadows(group, layout.caps, tag, elev, padH);
  return group;
}

function addCapDripShadows(group, caps, tag, elev, padH) {
  if (!caps.length) return;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3a342e"),
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.04,
  });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, caps.length * 2);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.studio = tag;
  mesh.userData.role = "cap-drip";
  const dummy = new THREE.Object3D();
  let i = 0;
  for (const cap of caps) {
    const y = elev + padH + cap.y - cap.h * 0.5 + 0.001;
    for (const side of [-1, 1]) {
      const localZ = side * (cap.d * 0.5 - 0.016);
      dummy.position.set(cap.x + Math.sin(cap.rot || 0) * localZ, y - 0.001, cap.z + Math.cos(cap.rot || 0) * localZ);
      dummy.rotation.set(0, cap.rot || 0, 0);
      dummy.scale.set(Math.max(0.06, cap.w * 0.94), 0.009, 0.014);
      dummy.updateMatrix();
      mesh.setMatrixAt(i++, dummy.matrix);
    }
  }
  mesh.count = i;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  group.add(mesh);
}

function addWallInstances(group, units, material, tag, elev, geos, padH = 0) {
  if (!units.length) return;
  const buckets = geos.map(() => []);
  for (const unit of units) {
    const idx = Math.min(geos.length - 1, Math.floor(hash01(unit.x, unit.z, unit.course || 0) * geos.length));
    buckets[idx].push(unit);
  }
  const materials = Array.isArray(material) ? material : geos.map(() => material);
  for (let b = 0; b < buckets.length; b++) {
    const bucket = buckets[b];
    if (!bucket.length) continue;
    const mesh = new THREE.InstancedMesh(geos[b], materials[b] || materials[0], bucket.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.studio = tag;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < bucket.length; i++) {
      const u = bucket[i];
      dummy.position.set(u.x, elev + padH + u.y, u.z);
      const flip = u.kind === "cap" || u.kind === "cap-corner" ? 0 : hash01(u.x, u.z, 19) > 0.5 ? Math.PI : 0;
      dummy.rotation.set(0, (u.rot || 0) + flip, 0);
      dummy.scale.set(u.w, u.h, u.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const shade = u.kind === "cap" || u.kind === "cap-corner" ? 0.68 + (u.tone ?? 0.5) * 0.38 : 0.74 + (u.tone ?? 0.5) * 0.32;
      color.setRGB(shade, shade * 0.995, shade * 0.988, THREE.LinearSRGBColorSpace);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}

/** Low-voltage bronze/brass landscape path light fixture. */
export function buildLightMesh(light, matLib) {
  if (!light) return null;
  const g = new THREE.Group();
  g.name = `light:${light.id}`;
  const tag = { kind: "light", id: light.id };
  g.userData.studio = tag;
  const h = light.heightM || 0.48;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, h - 0.1, 8), matLib.darkMetal);
  stem.position.y = (h - 0.1) / 2;
  stem.castShadow = true;
  stem.userData.studio = tag;
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.075, 10), matLib.warmEmissive);
  lens.position.y = h - 0.07;
  lens.userData.studio = tag;
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.065, 12), matLib.brass);
  hat.position.y = h - 0.01;
  hat.castShadow = true;
  hat.userData.studio = tag;
  g.add(stem, lens, hat);
  g.position.set(light.x || 0, 0, light.z || 0);
  return g;
}
