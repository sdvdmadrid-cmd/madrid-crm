/**
 * Generic, address-neutral parametric 3D architectural builder for Studio V2.
 * Generates:
 *  - Concrete foundation stem wall
 *  - Watertight walls with true 3D recessed openings (windows, doors, garage doors)
 *  - Exterior trim, sills, mullions, reflective glass, shutters, raised-panel garage doors
 *  - Pitched gable, hip, or flat roofs with overhangs, fascia, soffits, ridge caps, gutters & downspouts
 *  - Optional front entry stoop/steps and porch canopy with columns
 */
import * as THREE from "three";
import { applyBoxWorldUVs } from "./MaterialLibrary.js";

const WALL_THICKNESS = 0.22;
const RECESS_DEPTH = 0.14;

/**
 * Pure helper: sort and clamp openings along a wall of length `wallLen` so none overlap.
 * Returns normalized list of { opening, start, end, sill, top }.
 */
export function layoutWallOpenings(wallLen, totalHeight, openings = []) {
  const margin = 0.28;
  const usable = Math.max(0, wallLen - margin * 2);
  if (usable < 0.4 || !openings.length) return [];

  const sorted = [...openings].sort((a, b) => (a.offsetRatio || 0.5) - (b.offsetRatio || 0.5));
  const placed = [];
  let cursor = margin;

  for (const op of sorted) {
    const w = Math.min(op.widthM || 1.2, usable);
    const desiredCenter = (op.offsetRatio || 0.5) * wallLen;
    let start = Math.max(cursor, desiredCenter - w / 2);
    if (start + w > wallLen - margin) start = Math.max(cursor, wallLen - margin - w);
    if (start + w > wallLen - 0.1 || start < cursor - 0.001) continue;
    const sill = op.kind === "window" ? Math.min(op.sillM || 0.9, totalHeight - 0.6) : 0;
    const top = Math.min(totalHeight - 0.18, sill + (op.heightM || 1.35));
    if (top - sill < 0.35) continue;
    placed.push({ opening: op, start, end: start + w, sill, top });
    cursor = start + w + 0.16;
  }
  return placed;
}

function makeBox(w, h, d, mat, { cast = true, receive = true, tag = null } = {}) {
  const geo = new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  if (tag) mesh.userData.studio = tag;
  return mesh;
}

/** Build a single textured box with real-world meter UV scaling on all 6 faces (no distortion on narrow piers). */
function makeWallPanel(w, h, d, matLib, matSpec, tag) {
  const repeatM = matLib.getTextureInfo(matSpec.id)?.repeatM || 2.0;
  const mat = matLib.getMaterial(matSpec.id, {
    tint: matSpec.tint || "#ffffff",
    repeatX: 1,
    repeatY: 1,
    normalScale: 1.0,
  });
  const geo = applyBoxWorldUVs(
    new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d)),
    Math.max(0.01, w),
    Math.max(0.01, h),
    Math.max(0.01, d),
    repeatM,
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (tag) mesh.userData.studio = tag;
  return mesh;
}

function makeCoachLantern(matLib, tag, withPointLight = false) {
  const g = new THREE.Group();
  const plate = makeBox(0.11, 0.2, 0.02, matLib.darkMetal, { cast: false, tag });
  plate.position.set(0, 0, 0.01);
  const arm = makeBox(0.025, 0.025, 0.14, matLib.darkMetal, { cast: false, tag });
  arm.position.set(0, 0.04, 0.08);
  const cap = makeBox(0.17, 0.04, 0.17, matLib.darkMetal, { cast: false, tag });
  cap.position.set(0, 0.07, 0.15);
  const base = makeBox(0.14, 0.03, 0.14, matLib.darkMetal, { cast: false, tag });
  base.position.set(0, -0.17, 0.15);
  const bulb = makeBox(0.1, 0.19, 0.1, matLib.warmEmissive, { cast: false, receive: false, tag });
  bulb.position.set(0, -0.05, 0.15);
  g.add(plate, arm, cap, base, bulb);
  if (withPointLight) {
    const pt = new THREE.PointLight(0xffbe6b, 1.35, 5.5, 2);
    pt.position.set(0, -0.04, 0.32);
    g.add(pt);
  }
  return g;
}

function buildOpeningAssembly(placed, b, wallIndex, matLib, trimMat) {
  const { opening: op, start, end, sill, top } = placed;
  const w = end - start;
  const h = top - sill;
  const cx = (start + end) / 2;
  const cy = (sill + top) / 2;
  const group = new THREE.Group();
  group.position.set(cx, cy, 0);

  const tag = { kind: "opening", id: op.id, buildingId: b.id, wallIndex };
  const trimW = 0.095;
  const trimD = 0.032;
  const outerZ = WALL_THICKNESS / 2;
  const innerZ = outerZ - RECESS_DEPTH;

  // Recessed interior jambs & header
  const leftJamb = makeBox(0.035, h, RECESS_DEPTH + 0.01, trimMat, { tag });
  leftJamb.position.set(-w / 2 + 0.017, 0, outerZ - RECESS_DEPTH / 2);
  const rightJamb = makeBox(0.035, h, RECESS_DEPTH + 0.01, trimMat, { tag });
  rightJamb.position.set(w / 2 - 0.017, 0, outerZ - RECESS_DEPTH / 2);
  const topJamb = makeBox(w, 0.035, RECESS_DEPTH + 0.01, trimMat, { tag });
  topJamb.position.set(0, h / 2 - 0.017, outerZ - RECESS_DEPTH / 2);
  group.add(leftJamb, rightJamb, topJamb);

  // Exterior casing trim (left, right, header)
  const leftTrim = makeBox(trimW, h + trimW, trimD, trimMat, { tag });
  leftTrim.position.set(-w / 2 - trimW / 2 + 0.01, trimW / 2, outerZ + trimD / 2);
  const rightTrim = makeBox(trimW, h + trimW, trimD, trimMat, { tag });
  rightTrim.position.set(w / 2 + trimW / 2 - 0.01, trimW / 2, outerZ + trimD / 2);
  const topTrim = makeBox(w + trimW * 2 + 0.04, trimW + 0.03, trimD + 0.015, trimMat, { tag });
  topTrim.position.set(0, h / 2 + trimW / 2 + 0.01, outerZ + trimD / 2 + 0.005);
  group.add(leftTrim, rightTrim, topTrim);

  if (op.kind === "window") {
    // Protruding angled sill
    const sillMesh = makeBox(w + trimW * 2 + 0.06, 0.065, RECESS_DEPTH + 0.08, trimMat, { tag });
    sillMesh.position.set(0, -h / 2 - 0.025, outerZ - RECESS_DEPTH / 2 + 0.04);
    group.add(sillMesh);

    // Sash frame & reflective glass
    const glass = makeBox(w - 0.07, h - 0.07, 0.02, matLib.glass, { cast: false, receive: false, tag });
    glass.position.set(0, 0, innerZ + 0.02);
    group.add(glass);

    // Mullions
    const cols = Math.max(1, op.mullions?.cols || 2);
    const rows = Math.max(1, op.mullions?.rows || 2);
    for (let c = 1; c < cols; c++) {
      const mx = -w / 2 + (w * c) / cols;
      const bar = makeBox(0.028, h - 0.06, 0.035, trimMat, { tag });
      bar.position.set(mx, 0, innerZ + 0.032);
      group.add(bar);
    }
    for (let r = 1; r < rows; r++) {
      const my = -h / 2 + (h * r) / rows;
      const bar = makeBox(w - 0.06, r === Math.floor(rows / 2) ? 0.042 : 0.026, 0.035, trimMat, { tag });
      bar.position.set(0, my, innerZ + 0.032);
      group.add(bar);
    }

    // Optional decorative shutters
    if (op.shutters) {
      const sw = Math.min(0.42, w * 0.28);
      const shutMat = matLib.getMaterial(b.materials.shutters.id, { tint: b.materials.shutters.tint, roughness: 0.7 });
      for (const side of [-1, 1]) {
        const sh = makeBox(sw, h + 0.02, 0.03, shutMat, { tag });
        sh.position.set(side * (w / 2 + trimW + sw / 2 + 0.01), 0, outerZ + 0.015);
        group.add(sh);
      }
    }
  } else if (op.kind === "door") {
    const doorMat = matLib.getMaterial(b.materials.door.id, { tint: b.materials.door.tint, roughness: 0.55 });
    const slab = makeBox(w - 0.06, h - 0.04, 0.055, doorMat, { tag });
    slab.position.set(0, 0, innerZ + 0.035);
    group.add(slab);

    // Raised panels on door
    const pw = (w - 0.24) / 2;
    const ph = h * 0.28;
    for (const sx of [-1, 1]) {
      const pLow = makeBox(pw, ph, 0.018, doorMat, { tag });
      pLow.position.set(sx * (pw / 2 + 0.04), -h * 0.22, innerZ + 0.068);
      group.add(pLow);
    }
    // Top door lite glass
    const lite = makeBox(w * 0.58, h * 0.28, 0.022, matLib.glass, { cast: false, tag });
    lite.position.set(0, h * 0.22, innerZ + 0.066);
    group.add(lite);

    // Handle + threshold
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 10), matLib.brass);
    knob.position.set(w / 2 - 0.14, -h * 0.06, innerZ + 0.095);
    knob.userData.studio = tag;
    group.add(knob);

    const thresh = makeBox(w + 0.08, 0.035, WALL_THICKNESS + 0.06, matLib.darkMetal, { tag });
    thresh.position.set(0, -h / 2 + 0.01, 0.02);
    group.add(thresh);

    if (b.coachLights) {
      const lantern = makeCoachLantern(matLib, tag, true);
      lantern.position.set(w / 2 + trimW + 0.18, h * 0.24, outerZ);
      group.add(lantern);
    }
  } else if (op.kind === "garage_door") {
    const gTint = b.materials.garageDoor.tint || "#eceae4";
    const gMat = matLib.getMaterial(b.materials.garageDoor.id, { tint: gTint, roughness: 0.44 });
    const panelColor = new THREE.Color(gTint).multiplyScalar(0.91);
    const panelMat = matLib.getMaterial(b.materials.garageDoor.id, { tint: `#${panelColor.getHexString()}`, roughness: 0.5 });
    const slab = makeBox(w - 0.06, h - 0.04, 0.05, gMat, { tag });
    slab.position.set(0, 0, innerZ + 0.028);
    group.add(slab);

    // 4 horizontal sectional panels + recessed carriage-house frames + top window mullions + iron hardware
    const rows = 4;
    const cols = Math.max(2, Math.round(w / 1.1));
    const rowH = (h - 0.08) / rows;
    for (let r = 0; r < rows; r++) {
      const ry = -h / 2 + 0.04 + rowH * (r + 0.5);
      if (r > 0) {
        const seam = makeBox(w - 0.08, 0.014, 0.012, matLib.darkMetal, { cast: false, tag });
        seam.position.set(0, -h / 2 + 0.04 + rowH * r, innerZ + 0.058);
        group.add(seam);
      }
      const isTopLiteRow = r === rows - 1 && (op.lites || 0) > 0;
      const cellCount = isTopLiteRow ? Math.min(cols, op.lites) : cols;
      const cellW = (w - 0.3) / cellCount;
      for (let c = 0; c < cellCount; c++) {
        const rx = -(w - 0.3) / 2 + cellW * (c + 0.5);
        if (isTopLiteRow) {
          const fw = cellW * 0.82;
          const fh = rowH * 0.66;
          const frame = makeBox(fw + 0.04, fh + 0.04, 0.014, trimMat, { cast: false, tag });
          frame.position.set(rx, ry, innerZ + 0.056);
          const pane = makeBox(fw, fh, 0.018, matLib.glass, { cast: false, receive: false, tag });
          pane.position.set(rx, ry, innerZ + 0.062);
          const mul = makeBox(0.022, fh, 0.022, trimMat, { cast: false, tag });
          mul.position.set(rx, ry, innerZ + 0.066);
          group.add(frame, pane, mul);
        } else {
          // Recessed carriage-house inner panel framed by crisp stile/rail border
          const pw = cellW * 0.78;
          const ph = rowH * 0.64;
          const recess = makeBox(pw, ph, 0.012, panelMat, { cast: false, tag });
          recess.position.set(rx, ry, innerZ + 0.057);
          const borderTop = makeBox(pw + 0.04, 0.028, 0.02, gMat, { cast: false, tag });
          borderTop.position.set(rx, ry + ph / 2, innerZ + 0.062);
          const borderBot = makeBox(pw + 0.04, 0.028, 0.02, gMat, { cast: false, tag });
          borderBot.position.set(rx, ry - ph / 2, innerZ + 0.062);
          group.add(recess, borderTop, borderBot);
        }
      }
    }
    // Iron carriage-house strap hinges (left/right edges) & center ring pulls
    for (const side of [-1, 1]) {
      for (const yFrac of [-0.28, 0.16]) {
        const hinge = makeBox(0.26, 0.036, 0.012, matLib.darkMetal, { cast: false, tag });
        hinge.position.set(side * (w / 2 - 0.18), h * yFrac, innerZ + 0.068);
        group.add(hinge);
      }
      const pull = makeBox(0.035, 0.14, 0.018, matLib.darkMetal, { cast: false, tag });
      pull.position.set(side * 0.12, -h * 0.08, innerZ + 0.072);
      group.add(pull);
    }

    if (b.coachLights) {
      for (const side of [-1, 1]) {
        const lantern = makeCoachLantern(matLib, tag, true);
        lantern.position.set(side * (w / 2 + trimW + 0.18), h * 0.24, outerZ);
        group.add(lantern);
      }
    }
  }

  return group;
}

function buildRoof(b, w, d, eaveY, matLib, trimMat, tag) {
  const group = new THREE.Group();
  group.position.y = eaveY;
  const roof = b.roof || {};
  const type = roof.type || "gable";
  const oh = roof.overhangM ?? 0.45;
  const rw = w + oh * 2;
  const rd = d + oh * 2;

  const roofSpec = b.materials.roof;
  const roofRepeat = matLib.getTextureInfo(roofSpec.id)?.repeatM || 2.0;

  if (type === "flat") {
    const deckMat = matLib.getMaterial(roofSpec.id, { tint: roofSpec.tint, repeatX: rw / roofRepeat, repeatY: rd / roofRepeat });
    const slab = makeBox(w + 0.2, 0.24, d + 0.2, deckMat, { tag });
    slab.position.y = 0.12;
    group.add(slab);
    const paraH = 0.42;
    const pMat = matLib.getMaterial(b.materials.wall.id, { tint: b.materials.wall.tint, repeatX: w / 2, repeatY: 0.3 });
    const front = makeBox(w + 0.2, paraH, 0.22, pMat, { tag });
    front.position.set(0, paraH / 2, d / 2);
    const back = makeBox(w + 0.2, paraH, 0.22, pMat, { tag });
    back.position.set(0, paraH / 2, -d / 2);
    const left = makeBox(0.22, paraH, d, pMat, { tag });
    left.position.set(-w / 2, paraH / 2, 0);
    const right = makeBox(0.22, paraH, d, pMat, { tag });
    right.position.set(w / 2, paraH / 2, 0);
    group.add(front, back, left, right);
    const cap = makeBox(w + 0.3, 0.06, d + 0.3, trimMat, { tag });
    cap.position.y = paraH + 0.03;
    group.add(cap);
    return group;
  }

  const alongZ = roof.ridgeAxis === "z";
  const span = alongZ ? rw : rd;
  const run = alongZ ? rd : rw;
  const wallSpan = alongZ ? w : d;
  const wallRun = alongZ ? d : w;
  const rise = Math.max(0.4, (span / 2) * ((roof.pitch || 6) / 12));
  const slopeLen = Math.hypot(span / 2, rise);
  const slopeAngle = Math.atan2(rise, span / 2);

  const roofGroup = new THREE.Group();
  if (alongZ) roofGroup.rotation.y = Math.PI / 2;

  const shingleMat = matLib.getMaterial(roofSpec.id, {
    tint: roofSpec.tint,
    repeatX: run / roofRepeat,
    repeatY: slopeLen / roofRepeat,
    normalScale: 1.0,
    roughness: 0.92,
  });

  if (type === "gable") {
    const thickness = 0.16;
    for (const side of [-1, 1]) {
      const plane = makeBox(run, thickness, slopeLen + 0.08, shingleMat, { tag });
      plane.position.set(0, rise / 2 + thickness * 0.3, side * (span / 4));
      plane.rotation.x = side * slopeAngle;
      roofGroup.add(plane);

      // Eave fascia board
      const fascia = makeBox(run + 0.02, 0.18, 0.04, trimMat, { tag });
      fascia.position.set(0, -0.02, side * (span / 2 + 0.01));
      roofGroup.add(fascia);

      // Soffit strip
      const soffit = makeBox(run, 0.03, oh + 0.08, trimMat, { tag });
      soffit.position.set(0, -0.09, side * (wallSpan / 2 + oh / 2));
      roofGroup.add(soffit);

      // Optional gutter + downspouts
      if (roof.gutters !== false) {
        const gutter = makeBox(run + 0.04, 0.11, 0.12, trimMat, { tag });
        gutter.position.set(0, -0.04, side * (span / 2 + 0.08));
        roofGroup.add(gutter);
        for (const endX of [-1, 1]) {
          const ds = makeBox(0.075, eaveY + 0.1, 0.075, trimMat, { tag });
          ds.position.set(endX * (wallRun / 2 - 0.1), -eaveY / 2 - 0.05, side * (wallSpan / 2 + 0.08));
          roofGroup.add(ds);
        }
      }
    }

    // Ridge cap
    const ridge = makeBox(run + 0.04, 0.12, 0.24, shingleMat, { tag });
    ridge.position.set(0, rise + 0.09, 0);
    roofGroup.add(ridge);

    // Gable-end wall triangles (exact fit inside wall faces)
    const wallRise = (wallSpan / 2) * ((roof.pitch || 6) / 12);
    const triShape = new THREE.Shape();
    triShape.moveTo(-wallSpan / 2, 0);
    triShape.lineTo(wallSpan / 2, 0);
    triShape.lineTo(0, wallRise);
    triShape.closePath();
    const triGeo = new THREE.ExtrudeGeometry(triShape, { depth: WALL_THICKNESS, bevelEnabled: false });
    const wSpec = b.materials.wall;
    const wRep = matLib.getTextureInfo(wSpec.id)?.repeatM || 2.0;
    const gWallMat = matLib.getMaterial(wSpec.id, { tint: wSpec.tint, repeatX: 1 / wRep, repeatY: 1 / wRep });
    for (const endX of [-1, 1]) {
      const tri = new THREE.Mesh(triGeo, gWallMat);
      tri.rotation.y = Math.PI / 2;
      tri.position.set(endX * (wallRun / 2) - WALL_THICKNESS / 2, 0, 0);
      tri.castShadow = true;
      tri.receiveShadow = true;
      tri.userData.studio = tag;
      roofGroup.add(tri);

      // Rake fascia boards along sloped gable ends
      for (const side of [-1, 1]) {
        const rake = makeBox(0.05, 0.19, slopeLen + 0.14, trimMat, { tag });
        rake.position.set(endX * (run / 2 + 0.01), rise / 2 + 0.03, side * (span / 4));
        rake.rotation.x = side * slopeAngle;
        roofGroup.add(rake);
      }
    }
  } else {
    // Hip roof: custom BufferGeometry with exact ridge inset
    const ridgeHalf = Math.max(0.01, (run - span) / 2);
    const hw = run / 2;
    const hd = span / 2;
    const pos = [
      // Front slope (+Z)
      -hw, 0, hd,  hw, 0, hd,  ridgeHalf, rise, 0,
      -hw, 0, hd,  ridgeHalf, rise, 0,  -ridgeHalf, rise, 0,
      // Back slope (-Z)
      hw, 0, -hd,  -hw, 0, -hd,  -ridgeHalf, rise, 0,
      hw, 0, -hd,  -ridgeHalf, rise, 0,  ridgeHalf, rise, 0,
      // Left hip (-X)
      -hw, 0, -hd,  -hw, 0, hd,  -ridgeHalf, rise, 0,
      // Right hip (+X)
      hw, 0, hd,  hw, 0, -hd,  ridgeHalf, rise, 0,
    ];
    // Perimeter UVs: front/back slopes project (x, slope), left/right triangular hips project (z, slope)
    const uvs = [];
    for (let i = 0; i < pos.length; i += 3) {
      const vertIdx = i / 3;
      const px = pos[i];
      const py = pos[i + 1];
      const pz = pos[i + 2];
      if (vertIdx >= 12) {
        uvs.push(pz / roofRepeat, (Math.abs(px) + py) / roofRepeat);
      } else {
        uvs.push(px / roofRepeat, (Math.abs(pz) + py) / roofRepeat);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    const hipMat = matLib.getMaterial(roofSpec.id, { tint: roofSpec.tint, repeatX: 1, repeatY: 1, normalScale: 1.0, roughness: 0.92 });
    const mesh = new THREE.Mesh(geo, hipMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.studio = tag;
    roofGroup.add(mesh);

    // Ridge cap along peak
    if (ridgeHalf > 0.02) {
      const rCap = makeBox(ridgeHalf * 2 + 0.16, 0.1, 0.22, hipMat, { tag });
      rCap.position.set(0, rise + 0.04, 0);
      roofGroup.add(rCap);
    }

    // Perimeter soffit & fascia box
    const base = makeBox(run + 0.04, 0.16, span + 0.04, trimMat, { tag });
    base.position.y = -0.07;
    roofGroup.add(base);

    // 4-sided gutters + corner downspouts for hip roof
    if (roof.gutters !== false) {
      for (const side of [-1, 1]) {
        const gFB = makeBox(run + 0.16, 0.1, 0.11, trimMat, { tag });
        gFB.position.set(0, -0.05, side * (span / 2 + 0.08));
        const gLR = makeBox(0.11, 0.1, span + 0.16, trimMat, { tag });
        gLR.position.set(side * (run / 2 + 0.08), -0.05, 0);
        roofGroup.add(gFB, gLR);
      }
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const ds = makeBox(0.075, eaveY + 0.1, 0.075, trimMat, { tag });
          ds.position.set(sx * (wallRun / 2 - 0.08), -eaveY / 2 - 0.05, sz * (wallSpan / 2 + 0.08));
          roofGroup.add(ds);
        }
      }
    }
  }

  group.add(roofGroup);
  return group;
}

function buildPorch(b, a, c, foundH, matLib, trimMat, tag) {
  const porch = b.porch;
  if (!porch?.enabled) return null;
  const dx = c.x - a.x;
  const dz = c.z - a.z;
  const wallLen = Math.hypot(dx, dz);
  if (wallLen < 1.2) return null;

  const pw = Math.min(porch.widthM || 2.2, wallLen - 0.4);
  const pd = porch.depthM || 1.4;
  const group = new THREE.Group();
  const angle = Math.atan2(dz, dx);
  group.position.set(a.x, 0, a.z);
  group.rotation.y = -angle;

  const cx = (porch.offsetRatio ?? 0.5) * wallLen;
  const concMat = matLib.getMaterial("brushed-concrete", { tint: "#c5c7c9", repeatX: 1, repeatY: 1 });

  // Landing slab + crisp overhanging limestone nosing cap
  const capMat = matLib.getMaterial("brushed-concrete", { tint: "#dcd6cb", repeatX: 1, repeatY: 1, normalScale: 0.55, roughness: 0.84 });
  const slabGeo = applyBoxWorldUVs(new THREE.BoxGeometry(pw, foundH, pd), pw, foundH, pd, 1.8);
  const slab = new THREE.Mesh(slabGeo, concMat);
  slab.position.set(cx, foundH / 2, pd / 2 + WALL_THICKNESS / 2);
  slab.castShadow = true;
  slab.receiveShadow = true;
  slab.userData.studio = tag;
  group.add(slab);

  const slabCap = makeBox(pw + 0.08, 0.055, pd + 0.08, capMat, { tag });
  slabCap.position.set(cx, foundH + 0.015, pd / 2 + WALL_THICKNESS / 2 + 0.02);
  group.add(slabCap);

  // Front entry steps with overhanging tread caps
  const steps = Math.max(1, Math.min(4, Math.round(foundH / 0.17)));
  const stepW = Math.min(pw * 0.82, 1.75);
  for (let s = 0; s < steps - 1; s++) {
    const sh = foundH * ((steps - 1 - s) / steps);
    const sz = WALL_THICKNESS / 2 + pd + 0.18 + s * 0.34;
    const st = makeBox(stepW, sh, 0.34, concMat, { tag });
    st.position.set(cx, sh / 2, sz);
    const tread = makeBox(stepW + 0.06, 0.045, 0.39, capMat, { tag });
    tread.position.set(cx, sh + 0.01, sz + 0.02);
    group.add(st, tread);
  }

  // Optional canopy + Craftsman tapered columns on stone piers (or square columns)
  if (porch.canopy) {
    const colH = 2.48;
    const isCraftsman = porch.columnStyle !== "square";
    const stoneMat = matLib.getMaterial("stone-veneer", { tint: "#d8d2c6", repeatX: 1, repeatY: 1, normalScale: 1.15 });
    for (const sx of [-1, 1]) {
      const px = cx + sx * (pw / 2 - 0.24);
      const pz = WALL_THICKNESS / 2 + pd - 0.22;
      if (isCraftsman) {
        const pierH = 0.88;
        const pierGeo = applyBoxWorldUVs(new THREE.BoxGeometry(0.42, pierH, 0.42), 0.42, pierH, 0.42, 1.4);
        const pier = new THREE.Mesh(pierGeo, stoneMat);
        pier.position.set(px, foundH + pierH / 2, pz);
        pier.castShadow = true;
        pier.receiveShadow = true;
        pier.userData.studio = tag;
        const pCap = makeBox(0.5, 0.075, 0.5, capMat, { tag });
        pCap.position.set(px, foundH + pierH + 0.035, pz);
        const postH = colH - pierH - 0.07;
        const taperGeo = new THREE.CylinderGeometry(0.115, 0.155, postH, 4);
        taperGeo.rotateY(Math.PI / 4);
        const post = new THREE.Mesh(taperGeo, trimMat);
        post.position.set(px, foundH + pierH + 0.07 + postH / 2, pz);
        post.castShadow = true;
        post.receiveShadow = true;
        post.userData.studio = tag;
        const collarBot = makeBox(0.28, 0.06, 0.28, trimMat, { tag });
        collarBot.position.set(px, foundH + pierH + 0.1, pz);
        const collarTop = makeBox(0.24, 0.06, 0.24, trimMat, { tag });
        collarTop.position.set(px, foundH + colH - 0.03, pz);
        group.add(pier, pCap, post, collarBot, collarTop);
      } else {
        const col = makeBox(0.16, colH, 0.16, trimMat, { tag });
        col.position.set(px, foundH + colH / 2, pz);
        group.add(col);
      }
    }

    // Header fascia beam + warm wood porch ceiling
    const beamY = foundH + colH + 0.1;
    const beamFront = makeBox(pw + 0.26, 0.22, 0.18, trimMat, { tag });
    beamFront.position.set(cx, beamY, WALL_THICKNESS / 2 + pd - 0.14);
    for (const sx of [-1, 1]) {
      const beamSide = makeBox(0.16, 0.22, pd + 0.1, trimMat, { tag });
      beamSide.position.set(cx + sx * (pw / 2 - 0.18), beamY, WALL_THICKNESS / 2 + pd / 2);
      group.add(beamSide);
    }
    const woodCeilMat = matLib.getMaterial("wood-decking", { tint: "#b98a60", repeatX: 1, repeatY: 1, normalScale: 0.65, roughness: 0.72 });
    const ceilGeo = applyBoxWorldUVs(new THREE.BoxGeometry(pw + 0.08, 0.03, pd + 0.06), pw + 0.08, 0.03, pd + 0.06, 1.6);
    const ceil = new THREE.Mesh(ceilGeo, woodCeilMat);
    ceil.position.set(cx, foundH + colH + 0.02, WALL_THICKNESS / 2 + pd / 2);
    ceil.receiveShadow = true;
    ceil.userData.studio = tag;
    group.add(beamFront, ceil);

    const roofSpec = b.materials.roof;
    const roofStyle = porch.roofStyle || "gable";
    const oh = 0.28;
    const prw = pw + oh * 2;
    const prd = pd + oh + 0.35;
    const capMatShingle = matLib.getMaterial(roofSpec.id, { tint: roofSpec.tint, repeatX: prd / 1.8, repeatY: prw / 3.2, normalScale: 1.0, roughness: 0.92 });

    if (roofStyle === "gable") {
      const pRise = Math.max(0.55, (prw / 2) * 0.48);
      const pSlopeLen = Math.hypot(prw / 2, pRise);
      const pAngle = Math.atan2(pRise, prw / 2);
      const eaveBaseY = foundH + colH + 0.18;
      const midZ = WALL_THICKNESS / 2 + prd / 2 - 0.25;
      for (const sx of [-1, 1]) {
        const slope = makeBox(pSlopeLen + 0.08, 0.12, prd, capMatShingle, { tag });
        slope.position.set(cx + sx * (prw / 4), eaveBaseY + pRise / 2 + 0.04, midZ);
        slope.rotation.z = -sx * pAngle;
        const rake = makeBox(pSlopeLen + 0.12, 0.15, 0.045, trimMat, { tag });
        rake.position.set(cx + sx * (prw / 4), eaveBaseY + pRise / 2 + 0.02, WALL_THICKNESS / 2 + pd + oh);
        rake.rotation.z = -sx * pAngle;
        const eaveFascia = makeBox(0.04, 0.14, prd, trimMat, { tag });
        eaveFascia.position.set(cx + sx * (prw / 2 + 0.01), eaveBaseY - 0.02, midZ);
        group.add(slope, rake, eaveFascia);
      }
      const ridge = makeBox(0.2, 0.1, prd + 0.04, capMatShingle, { tag });
      ridge.position.set(cx, eaveBaseY + pRise + 0.09, midZ);
      // Front gable triangle infill
      const triShape = new THREE.Shape();
      triShape.moveTo(-pw / 2, 0);
      triShape.lineTo(pw / 2, 0);
      triShape.lineTo(0, (pw / 2) * 0.48);
      triShape.closePath();
      const triGeo = new THREE.ExtrudeGeometry(triShape, { depth: 0.1, bevelEnabled: false });
      const tri = new THREE.Mesh(triGeo, trimMat);
      tri.position.set(cx, eaveBaseY - 0.02, WALL_THICKNESS / 2 + pd - 0.12);
      tri.castShadow = true;
      tri.receiveShadow = true;
      tri.userData.studio = tag;
      group.add(ridge, tri);
    } else {
      const slope = makeBox(prw, 0.1, prd, capMatShingle, { tag });
      slope.position.set(cx, foundH + colH + 0.3, WALL_THICKNESS / 2 + pd / 2 + 0.06);
      slope.rotation.x = 0.24;
      group.add(slope);
    }
  }

  return group;
}

function normalizeCcw(pts) {
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.z - b.x * a.z;
  }
  return area2 < 0 ? [...pts].reverse() : pts;
}

function buildPolygonFoundation(pts, foundH, foundMat, tag) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0].x, pts[0].z);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, pts[i].z);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: foundH, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.04, bevelSegments: 1 });
  const mesh = new THREE.Mesh(geo, foundMat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.y = foundH;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.studio = tag;
  return mesh;
}

function buildPolygonRoof(pts, b, eaveY, matLib, trimMat, tag) {
  const group = new THREE.Group();
  group.position.y = eaveY;
  const shape = new THREE.Shape();
  shape.moveTo(pts[0].x, pts[0].z);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, pts[i].z);
  shape.closePath();

  const oh = Math.min(0.45, Math.max(0.18, b.roof?.overhangM ?? 0.35));
  const roofSpec = b.materials.roof;
  const roofRep = matLib.getTextureInfo(roofSpec.id)?.repeatM || 2.0;

  // White overhanging fascia band matching the exact polygon
  const fasciaGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.02, bevelSize: oh, bevelSegments: 1 });
  const fascia = new THREE.Mesh(fasciaGeo, trimMat);
  fascia.rotation.x = Math.PI / 2;
  fascia.position.y = 0.2;
  fascia.castShadow = true;
  fascia.receiveShadow = true;
  fascia.userData.studio = tag;
  group.add(fascia);

  // Clean crisp architectural overhanging roof cap matching the exact polygon
  const capH = 0.16;
  const capGeo = new THREE.ExtrudeGeometry(shape, { depth: capH, bevelEnabled: true, bevelThickness: 0.14, bevelSize: oh * 0.65, bevelSegments: 2 });
  const uv = capGeo.attributes.uv;
  const pos = capGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / roofRep, pos.getY(i) / roofRep);
  uv.needsUpdate = true;
  const shingleMat = matLib.getMaterial(roofSpec.id, { tint: roofSpec.tint, repeatX: 1, repeatY: 1, normalScale: 0.9, roughness: 0.92 });
  const cap = new THREE.Mesh(capGeo, shingleMat);
  cap.rotation.x = Math.PI / 2;
  cap.position.y = 0.22 + capH;
  cap.castShadow = true;
  cap.receiveShadow = true;
  cap.userData.studio = tag;
  group.add(cap);
  return group;
}

export function buildBuildingMesh(b, matLib) {
  const root = new THREE.Group();
  root.name = `building:${b.id}`;
  root.position.set(b.transform?.x || 0, 0, b.transform?.z || 0);
  root.rotation.y = b.transform?.rotationRad || 0;
  root.userData.studio = { kind: "building", id: b.id };

  const foundH = b.foundationHeightM || 0.35;
  const totalWallH = (b.wallHeightM || 2.75) * (b.stories === 2 ? 1.9 : b.stories === 1.5 ? 1.38 : 1);
  const w = b.widthM || 12;
  const d = b.depthM || 8;
  const rawPts =
    Array.isArray(b.footprint) && b.footprint.length >= 3
      ? b.footprint
      : [
          { x: -w / 2, z: -d / 2 },
          { x: w / 2, z: -d / 2 },
          { x: w / 2, z: d / 2 },
          { x: -w / 2, z: d / 2 },
        ];
  const pts = normalizeCcw(rawPts);
  const isComplexPoly = pts.length !== 4;

  const baseTag = { kind: "building", id: b.id };
  const trimMat = matLib.getMaterial(b.materials.trim.id, { tint: b.materials.trim.tint, roughness: 0.62 });
  const foundMat = matLib.getMaterial(b.materials.foundation.id, { tint: b.materials.foundation.tint, repeatX: w / 2, repeatY: 0.4 });

  // 1. Foundation stem wall (exact polygon for complex footprints)
  if (isComplexPoly) {
    root.add(buildPolygonFoundation(pts, foundH, foundMat, baseTag));
  } else {
    const found = makeBox(w + 0.06, foundH, d + 0.06, foundMat, { tag: baseTag });
    found.position.y = foundH / 2;
    root.add(found);
  }

  // Dark interior backing core for rectangular buildings with recessed openings (shared material, no leak)
  if (!isComplexPoly) {
    const coreMat = matLib.interiorCore || new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.95 });
    const core = makeBox(Math.max(0.5, w - WALL_THICKNESS * 2.2), totalWallH - 0.05, Math.max(0.5, d - WALL_THICKNESS * 2.2), coreMat, { cast: false, receive: false, tag: baseTag });
    core.position.y = foundH + totalWallH / 2;
    root.add(core);
  }

  // 2. Walls with true recessed openings
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    const dx = c.x - a.x;
    const dz = c.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) continue;

    // Ensure outward +Z normal: for CCW pts (-w/2,-d/2)->(w/2,-d/2)->(w/2,d/2)->(-w/2,d/2),
    // edge 2 goes from (w/2,d/2) to (-w/2,d/2), dx = -w, dz = 0.
    // angle = Math.atan2(dz, dx) = PI; rotY = -PI maps local +Z to -Z (inward)!
    // So reverse edge direction so local +Z ALWAYS points outward!
    const wallGroup = new THREE.Group();
    const angle = Math.atan2(a.z - c.z, a.x - c.x);
    wallGroup.position.set(c.x, foundH, c.z);
    wallGroup.rotation.y = -angle;

    const wallTag = { kind: "building", id: b.id, wallIndex: i };
    const wallOpenings = (b.openings || []).filter((o) => o.wallIndex === i);
    const placed = layoutWallOpenings(len, totalWallH, wallOpenings);

    let cursor = 0;
    for (const p of placed) {
      if (p.start > cursor + 0.02) {
        const pw = p.start - cursor;
        const pier = makeWallPanel(pw, totalWallH, WALL_THICKNESS, matLib, b.materials.wall, wallTag);
        pier.position.set(cursor + pw / 2, totalWallH / 2, 0);
        wallGroup.add(pier);
      }
      const ow = p.end - p.start;
      if (p.sill > 0.04) {
        const below = makeWallPanel(ow, p.sill, WALL_THICKNESS, matLib, b.materials.wall, wallTag);
        below.position.set(p.start + ow / 2, p.sill / 2, 0);
        wallGroup.add(below);
      }
      if (totalWallH - p.top > 0.04) {
        const hh = totalWallH - p.top;
        const above = makeWallPanel(ow, hh, WALL_THICKNESS, matLib, b.materials.wall, wallTag);
        above.position.set(p.start + ow / 2, p.top + hh / 2, 0);
        wallGroup.add(above);
      }
      wallGroup.add(buildOpeningAssembly(p, b, i, matLib, trimMat));
      cursor = p.end;
    }

    if (len - cursor > 0.02) {
      const pw = len - cursor;
      const pier = makeWallPanel(pw, totalWallH, WALL_THICKNESS, matLib, b.materials.wall, wallTag);
      pier.position.set(cursor + pw / 2, totalWallH / 2, 0);
      wallGroup.add(pier);
    }

    // Corner trim board
    const corner = makeBox(0.12, totalWallH + 0.02, WALL_THICKNESS + 0.055, trimMat, { tag: baseTag });
    corner.position.set(0, totalWallH / 2, 0);
    wallGroup.add(corner);

    // Optional stacked-stone / brick wainscot band + limestone water-table sill (skipping ground-level doors/garages)
    if (b.wainscot?.enabled) {
      const wh = Math.min(totalWallH * 0.55, b.wainscot.heightM || 0.92);
      const wMatId = b.wainscot.materialId || "stone-veneer";
      const wRep = matLib.getTextureInfo(wMatId)?.repeatM || 1.8;
      const wMat = matLib.getMaterial(wMatId, { tint: b.wainscot.tint || "#d8d2c6", repeatX: 1, repeatY: 1, normalScale: 1.2 });
      const capMat = matLib.getMaterial("brushed-concrete", { tint: b.wainscot.capColor || "#dbd6cb", repeatX: 1, repeatY: 1, normalScale: 0.5, roughness: 0.82 });
      const blockers = placed.filter((p) => p.sill < wh + 0.06).sort((u, v) => u.start - v.start);
      let wc = 0;
      const emitWainscot = (segStart, segEnd) => {
        const sw = segEnd - segStart;
        if (sw < 0.08) return;
        const bandGeo = applyBoxWorldUVs(new THREE.BoxGeometry(sw, wh, 0.048), sw, wh, 0.048, wRep);
        const band = new THREE.Mesh(bandGeo, wMat);
        band.position.set((segStart + segEnd) / 2, wh / 2, WALL_THICKNESS / 2 + 0.024);
        band.castShadow = true;
        band.receiveShadow = true;
        band.userData.studio = wallTag;
        const sillCap = makeBox(sw + 0.02, 0.06, 0.085, capMat, { tag: wallTag });
        sillCap.position.set((segStart + segEnd) / 2, wh + 0.03, WALL_THICKNESS / 2 + 0.038);
        wallGroup.add(band, sillCap);
      };
      for (const bl of blockers) {
        emitWainscot(wc, bl.start - 0.08);
        wc = bl.end + 0.08;
      }
      emitWainscot(wc, len);
    }

    // Continuous under-eave frieze board
    if (b.frieze !== false) {
      const frieze = makeBox(len + 0.08, 0.14, 0.03, trimMat, { tag: baseTag });
      frieze.position.set(len / 2, totalWallH - 0.07, WALL_THICKNESS / 2 + 0.015);
      wallGroup.add(frieze);
    }

    root.add(wallGroup);

    // Optional front entry porch on this wall
    if (b.porch?.enabled && b.porch.wallIndex === i) {
      const porchMesh = buildPorch(b, c, a, foundH, matLib, trimMat, baseTag);
      if (porchMesh) root.add(porchMesh);
    }
  }

  // 3. Roof (exact polygon cap for complex footprints; full pitched gable/hip/flat for rectangular)
  if (isComplexPoly) {
    root.add(buildPolygonRoof(pts, b, foundH + totalWallH, matLib, trimMat, baseTag));
  } else {
    root.add(buildRoof(b, w, d, foundH + totalWallH, matLib, trimMat, baseTag));
  }

  // 4. Optional parametric masonry chimney with limestone cap & flue
  if (b.chimney?.enabled) {
    const ch = b.chimney;
    const cw = ch.widthM || 1.05;
    const cd = ch.depthM || 0.85;
    const span = (b.roof?.ridgeAxis === "z" ? w : d) + (b.roof?.overhangM ?? 0.45) * 2;
    const roofRise = b.roof?.type === "flat" ? 0.5 : Math.max(0.4, (span / 2) * ((b.roof?.pitch || 6) / 12));
    const topY = foundH + totalWallH + roofRise + (ch.heightAboveRidgeM ?? 0.95);
    const baseY = foundH + totalWallH * 0.4;
    const chH = Math.max(1.2, topY - baseY);
    const chMatId = ch.materialId || "stone-veneer";
    const chRep = matLib.getTextureInfo(chMatId)?.repeatM || 1.8;
    const chMat = matLib.getMaterial(chMatId, { tint: ch.tint || "#d2ccc0", repeatX: 1, repeatY: 1, normalScale: 1.2 });
    const capMat = matLib.getMaterial("brushed-concrete", { tint: "#dcd6cb", repeatX: 1, repeatY: 1, normalScale: 0.5, roughness: 0.82 });
    const shaftGeo = applyBoxWorldUVs(new THREE.BoxGeometry(cw, chH, cd), cw, chH, cd, chRep);
    const shaft = new THREE.Mesh(shaftGeo, chMat);
    const cxPos = (ch.offsetX ?? -0.28) * w;
    const czPos = (ch.offsetZ ?? -0.18) * d;
    shaft.position.set(cxPos, baseY + chH / 2, czPos);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    shaft.userData.studio = baseTag;
    const chCap = makeBox(cw + 0.16, 0.09, cd + 0.16, capMat, { tag: baseTag });
    chCap.position.set(cxPos, topY + 0.045, czPos);
    const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.28, 12), matLib.darkMetal);
    flue.position.set(cxPos, topY + 0.22, czPos);
    flue.userData.studio = baseTag;
    root.add(shaft, chCap, flue);
  }

  // 5. Optional intersecting architectural wings (e.g. forward attached garage / L-shaped wing)
  for (const wg of b.wings || []) {
    const wingDoc = {
      ...b,
      id: b.id,
      widthM: wg.widthM || 5.6,
      depthM: wg.depthM || 5.8,
      footprint: null,
      transform: { x: wg.offsetX || 0, z: wg.offsetZ || 0, rotationRad: wg.rotationRad || 0 },
      wallHeightM: wg.wallHeightM ?? b.wallHeightM,
      stories: wg.stories ?? 1,
      roof: wg.roof || { type: "gable", pitch: 6, overhangM: 0.45, ridgeAxis: "z", gutters: true },
      openings: wg.openings || [],
      porch: { enabled: false },
      chimney: { enabled: false },
      wings: [],
    };
    const wingMesh = buildBuildingMesh(wingDoc, matLib);
    wingMesh.name = `wing:${wg.id || "wing"}`;
    root.add(wingMesh);
  }

  return root;
}

export function disposeObject3D(obj) {
  if (!obj) return;
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.isInstancedMesh) child.dispose();
  });
}
