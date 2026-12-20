/**
 * Build extrudable mesh descriptors from CAD geometry JSON (inches).
 * 2D geometry remains source of truth — this only reads shapes.
 */

import { listShapes, shapePoints, wallPolygon } from "./cad-geometry.js";
import { buildingRidgeSegment, buildingRoofSections, buildingWallPieces, buildingWalls, isBuildingShape, openingFrame, roofPerimeterHeight, wallHeightTotal, wallSiding } from "./cad-building.js";
import { OPENING_STYLES, PATTERN_REPEAT, patternSpec, roofMaterial, sidingType } from "./cad-house-materials.js";
import { deckStairGeometry, isBedShape, isDeckShape } from "./cad-outdoor.js";

const DEFAULT_HEIGHTS = Object.freeze({
  hardscape: 4,
  border: 5.5,
  wall: 36,
  building: 108,
  plant: 48,
  drainage: 2,
  property: 1,
  other: 6,
});

const ROLE_FALLBACK = Object.freeze({
  wall: "#94a3b8",
  building: "#cbd5e1",
  hardscape: "#8b9098",
  border: "#8c3b2a",
  plant: "#4ade80",
  drainage: "#38bdf8",
  property: "#64748b",
  other: "#64748b",
});

/** Accept #rgb/#rrggbb/#rrggbbaa and rgb(a) — strip alpha for MeshStandardMaterial. */
export function parseMeshColor(input, fallback = "#8b9098") {
  const raw = String(input || "").trim();
  if (!raw || raw === "none" || raw === "transparent") return fallback;
  const hex = raw.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => `${c}${c}`).join("");
    return `#${h.slice(0, 6).toLowerCase()}`;
  }
  const rgb = raw.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
  if (rgb) {
    const toHex = (n) => Math.max(0, Math.min(255, Number(n) || 0)).toString(16).padStart(2, "0");
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
  }
  return fallback;
}

/** Slightly nudge brightness so field vs soldier read apart even with similar hues. */
export function adjustMeshColor(hex, { lighten = 0, saturate = 0 } = {}) {
  const base = parseMeshColor(hex, "#888888").slice(1);
  const r = Number.parseInt(base.slice(0, 2), 16);
  const g = Number.parseInt(base.slice(2, 4), 16);
  const b = Number.parseInt(base.slice(4, 6), 16);
  const avg = (r + g + b) / 3;
  const push = (c) => {
    let v = c + (c - avg) * saturate;
    v = v + (255 - v) * Math.max(0, lighten) + v * Math.min(0, lighten);
    return Math.max(0, Math.min(255, Math.round(v)));
  };
  const toHex = (n) => n.toString(16).padStart(2, "0");
  return `#${toHex(push(r))}${toHex(push(g))}${toHex(push(b))}`;
}

export function roleKind(shape = {}) {
  if (shape.type === "wall") return "wall";
  if (shape.label === "Building" || (shape.layerId === "layer-site" && shape.closed)) return "building";
  if (String(shape.hardscapeRole || "").startsWith("border")) return "border";
  if (shape.layerId === "layer-hardscape" || shape.hardscapeGroupId) return "hardscape";
  if (shape.layerId === "layer-plants") return "plant";
  if (shape.type === "drainage" || shape.siteRole === "drainage") return "drainage";
  if (shape.siteRole === "property") return "property";
  return "other";
}

function roleHeight(shape) {
  const kind = roleKind(shape);
  if (kind === "wall") return DEFAULT_HEIGHTS.wall;
  if (kind === "building") return DEFAULT_HEIGHTS.building;
  if (kind === "border") return DEFAULT_HEIGHTS.border;
  if (kind === "hardscape") return DEFAULT_HEIGHTS.hardscape;
  if (kind === "plant") return DEFAULT_HEIGHTS.plant;
  if (kind === "drainage") return DEFAULT_HEIGHTS.drainage;
  if (kind === "property") return DEFAULT_HEIGHTS.property;
  return DEFAULT_HEIGHTS.other;
}

function meshColor(shape) {
  const kind = roleKind(shape);
  const fallback = ROLE_FALLBACK[kind] || ROLE_FALLBACK.other;
  // Prefer solid product color; stroke next; fill may carry alpha.
  const raw = parseMeshColor(shape.color || shape.stroke || shape.fill, fallback);
  if (kind === "border") return adjustMeshColor(raw, { lighten: -0.08, saturate: 0.15 });
  if (kind === "hardscape") return adjustMeshColor(raw, { lighten: 0.06, saturate: 0.05 });
  return raw;
}

/** Procedural pattern key for cheap repeating canvas textures (no brand photos). */
export function patternKeyForShape(shape = {}) {
  const kind = roleKind(shape);
  if (kind === "border") return "soldier";
  const pattern = String(shape.pattern || "").toLowerCase();
  if (pattern.includes("herring")) return "herringbone";
  if (pattern.includes("running") || pattern.includes("modular")) return "running";
  if (pattern.includes("basket")) return "basket";
  if (kind === "hardscape") return "field";
  return "";
}

export function materialProps(shape) {
  const kind = roleKind(shape);
  if (kind === "wall" || kind === "building") {
    return { roughness: 0.9, metalness: 0.02, opacity: 0.96, mapScale: 48 };
  }
  if (kind === "border") {
    // Soldier course: smoother / slightly more reflective than field.
    return {
      roughness: 0.42,
      metalness: 0.12,
      opacity: 0.98,
      mapScale: 10,
      pattern: patternKeyForShape(shape),
    };
  }
  if (kind === "hardscape") {
    return {
      roughness: 0.78,
      metalness: 0.03,
      opacity: 0.96,
      mapScale: 18,
      pattern: patternKeyForShape(shape),
    };
  }
  if (kind === "plant") {
    return { roughness: 0.92, metalness: 0, opacity: 0.9, mapScale: 24 };
  }
  return { roughness: 0.75, metalness: 0.03, opacity: 0.9, mapScale: 24 };
}

function footprintPoints(shape) {
  if (shape.type === "wall") return wallPolygon(shape);
  if (shape.type === "dimension" || shape.type === "measure" || shape.type === "note") return [];
  if (shape.type === "line" || shape.type === "arc") return [];
  const pts = shapePoints(shape);
  if (pts.length < 3) return [];
  return pts.map((p) => ({ x: Number(p.x || 0), y: Number(p.y || 0) }));
}

/**
 * @returns {{ id: string, points?: {x:number,y:number}[], heightIn: number, color: string, kind: string, roughness?: number, metalness?: number, opacity?: number, pattern?: string, mapScale?: number }[]}
 */
function sq(cx, cy, half) {
  return [
    { x: cx - half, y: cy - half },
    { x: cx + half, y: cy - half },
    { x: cx + half, y: cy + half },
    { x: cx - half, y: cy + half },
  ];
}

const shade = (hex, amount) => {
  const h = String(hex || "#888888").replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16) || 0;
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * (1 - amount))));
  const to = (v) => f(v).toString(16).padStart(2, "0");
  return `#${to((n >> 16) & 255)}${to((n >> 8) & 255)}${to(n & 255)}`;
};
const GLASS = "#a9cde4";

/**
 * Door / window / garage parts in 3D: frame, glass, grids, panels, bay and arched heads.
 * All built from prisms and triangles anchored to the exterior wall face.
 */
function openingMeshes(shape, opening, k, wallColor) {
  const frame = openingFrame(shape, opening, k);
  if (!frame) return [];
  const { p1, n, u } = frame;
  const spec = OPENING_STYLES[opening.style] || {};
  const id = `${shape.id}#op-${opening.id}`;
  const W = Number(opening.widthIn || 0);
  const sill = Number(opening.sillIn || 0);
  const H = Number(opening.heightIn || 80);
  const color = opening.color || (opening.kind === "window" ? "#f4f3ee" : "#7c4a2d");
  const at = (s, d) => ({ x: p1.x + u.x * s + n.x * d, y: p1.y + u.y * s + n.y * d });
  const box = (s0, s1, d0, d1, base, height, c, extra = {}) => ({
    id: `${id}-${Math.random().toString(36).slice(2, 7)}`,
    kind: "prism",
    points: [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)],
    baseIn: base,
    heightIn: Math.max(0.2, height),
    color: c,
    label: opening.label,
    role: "opening",
    roughness: 0.5,
    metalness: 0.05,
    opacity: 1,
    mapScale: 48,
    ...extra,
  });
  const glass = (s0, s1, base, height) =>
    box(s0, s1, -frame.thickness * 0.5, -frame.thickness * 0.5 + 0.75, base, height, GLASS, { roughness: 0.08, metalness: 0.04, opacity: 0.38, glass: true });
  const out = [];
  const t = frame.thickness;
  const depth = Math.max(1.5 * k, t * 0.35);
  const fw = Math.max(1.5, Math.min(3, W / 14));
  const slab = (s0, s1, base, height, c) => box(s0, s1, -t * 0.7, -t * 0.7 + depth, base, height, c);

  if (opening.kind === "window") {
    if (spec.projectionIn) {
      const proj = spec.projectionIn * k;
      const shoulder = Math.min(W * 0.22, proj * 1.2);
      const pts = [at(0, 0), at(shoulder, proj), at(W - shoulder, proj), at(W, 0)];
      out.push({
        id: `${id}-bay`,
        kind: "prism",
        points: pts,
        baseIn: sill,
        heightIn: H,
        color: shade(color, 0.05),
        label: opening.label,
        role: "opening",
        roughness: 0.5,
        metalness: 0.05,
        opacity: 1,
        mapScale: 48,
      });
      const faces = [[at(0, 0), at(shoulder, proj)], [at(shoulder, proj), at(W - shoulder, proj)], [at(W - shoulder, proj), at(W, 0)]];
      faces.forEach(([a, b], i) => {
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const tx = (b.x - a.x) / len;
        const ty = (b.y - a.y) / len;
        const nx = ty;
        const ny = -tx;
        const sign = (nx * n.x + ny * n.y) >= 0 ? 1 : -1; // push outward
        const g = 0.6;
        const m = 2 * k;
        const quad = [
          { x: a.x + tx * m, y: a.y + ty * m },
          { x: b.x - tx * m, y: b.y - ty * m },
          { x: b.x - tx * m + nx * sign * g, y: b.y - ty * m + ny * sign * g },
          { x: a.x + tx * m + nx * sign * g, y: a.y + ty * m + ny * sign * g },
        ];
        out.push({ id: `${id}-bayg${i}`, kind: "prism", points: quad, baseIn: sill + fw, heightIn: H - fw * 2, color: GLASS, label: opening.label, role: "opening", roughness: 0.1, metalness: 0.2, opacity: 0.5, mapScale: 48 });
      });
      return out;
    }
    out.push(slab(0, W, sill, H, color)); // frame block
    const inset = fw;
    if (spec.arched) {
      const R = W / 2;
      const spring = sill + H - R;
      out.length = 0;
      out.push(slab(0, W, sill, Math.max(1, H - R), color));
      const seg = 14;
      const arc = [];
      for (let i = 0; i <= seg; i += 1) {
        const a = Math.PI - (Math.PI * i) / seg;
        arc.push({ s: R + Math.cos(a) * R, y: spring + Math.sin(a) * R });
      }
      const innerR = Math.max(1, R - inset);
      const arcIn = [];
      for (let i = 0; i <= seg; i += 1) {
        const a = Math.PI - (Math.PI * i) / seg;
        arcIn.push({ s: R + Math.cos(a) * innerR, y: spring + Math.sin(a) * innerR });
      }
      const P = (pt, d) => {
        const w = at(pt.s, d);
        return { x: w.x, y: pt.y, z: w.y };
      };
      const frameTris = [];
      const glassTris = [];
      const spandrel = [];
      for (let i = 0; i < seg; i += 1) {
        const o0 = P(arc[i], 0.4);
        const o1 = P(arc[i + 1], 0.4);
        const i0 = P(arcIn[i], 0.4);
        const i1 = P(arcIn[i + 1], 0.4);
        frameTris.push(o0, o1, i1, o0, i1, i0);
        const c = P({ s: R, y: spring }, 0.3);
        glassTris.push(i0, i1, c);
        // spandrel between rectangle top corner and arc (wall colored)
        const corner = i < seg / 2 ? P({ s: 0, y: sill + H }, 0.5) : P({ s: W, y: sill + H }, 0.5);
        spandrel.push(P(arc[i], 0.5), corner, P(arc[i + 1], 0.5));
      }
      const flat = (tris) => tris.flatMap((v) => [v.x, v.y, v.z]);
      out.push({ id: `${id}-archframe`, kind: "trimesh", positions: flat(frameTris), color, label: opening.label, role: "opening", heightIn: sill + H, roughness: 0.5, metalness: 0.05, opacity: 1 });
      out.push({ id: `${id}-archglass`, kind: "trimesh", positions: flat(glassTris), color: GLASS, label: opening.label, role: "opening", heightIn: sill + H, roughness: 0.1, metalness: 0.2, opacity: 0.5 });
      out.push({ id: `${id}-archspan`, kind: "trimesh", positions: flat(spandrel), color: wallColor, label: opening.label, role: "opening", heightIn: sill + H, roughness: 0.9, metalness: 0.02, opacity: 1 });
      out.push(glass(inset, W - inset, sill + inset, Math.max(1, H - R - inset)));
      return out;
    }
    out.push(glass(inset, W - inset, sill + inset, H - inset * 2));
    if (opening.style === "double-hung" || opening.style === "single-hung") {
      out.push(slab(inset, W - inset, sill + H / 2 - 0.8, 1.6, color));
    }
    if (opening.style === "window-slider") out.push(slab(W / 2 - 0.8, W / 2 + 0.8, sill + inset, H - inset * 2, color));
    const bar = 0.8;
    const grid = opening.grid || "none";
    const gx0 = inset;
    const gx1 = W - inset;
    const gy0 = sill + inset;
    const gh = H - inset * 2;
    if (grid === "colonial") {
      for (const f of [1 / 3, 2 / 3]) out.push(slab(gx0 + (gx1 - gx0) * f - bar / 2, gx0 + (gx1 - gx0) * f + bar / 2, gy0, gh, color));
      out.push(slab(gx0, gx1, gy0 + gh / 2 - bar / 2, bar, color));
    } else if (grid === "prairie") {
      const m = Math.min(W, H) * 0.22;
      out.push(slab(gx0 + m, gx0 + m + bar, gy0, gh, color), slab(gx1 - m - bar, gx1 - m, gy0, gh, color));
      out.push(slab(gx0, gx1, gy0 + m, bar, color), slab(gx0, gx1, gy0 + gh - m, bar, color));
    } else if (grid === "top") {
      const cut = gy0 + gh * 0.66;
      out.push(slab(gx0, gx1, cut, bar, color));
      for (const f of [1 / 3, 2 / 3]) out.push(slab(gx0 + (gx1 - gx0) * f - bar / 2, gx0 + (gx1 - gx0) * f + bar / 2, cut, gh * 0.34, color));
    }
    return out;
  }

  if (opening.kind === "garage") {
    out.push(slab(0, W, 0, H, color));
    for (let i = 1; i <= 3; i += 1) out.push(slab(0, W, (H * i) / 4 - 0.4, 0.8, shade(color, 0.35)));
    const panes = Math.max(3, Math.round(W / 24));
    for (let i = 0; i < panes; i += 1) {
      const s0 = ((i + 0.15) * W) / panes;
      const s1 = ((i + 0.85) * W) / panes;
      out.push(box(s0, s1, -t * 0.7 + depth, -t * 0.7 + depth + 0.5, H * 0.74, H * 0.14, GLASS, { roughness: 0.1, opacity: 0.6 }));
    }
    if ((spec.leaves || 1) === 1 && W > 150) out.push(slab(W / 2 - 0.6, W / 2 + 0.6, 0, H, shade(color, 0.4)));
    return out;
  }

  // doors and sliders
  const leaves = spec.leaves || 1;
  out.push(slab(-2, W + 2, 0, H + 2, shade(color, 0.25))); // casing
  out.push(box(0, W, -t * 0.7 + depth, -t * 0.7 + depth * 1.8, 0, H, color)); // slab(s)
  const lw = W / leaves;
  for (let i = 0; i < leaves; i += 1) {
    const s0 = i * lw;
    if (leaves > 1 && i > 0) out.push(box(s0 - 0.4, s0 + 0.4, -t * 0.7 + depth * 1.8, -t * 0.7 + depth * 2.2, 0, H, shade(color, 0.45)));
    if (spec.glass === "full") {
      out.push(box(s0 + fw, s0 + lw - fw, -t * 0.7 + depth * 1.8, -t * 0.7 + depth * 1.9, fw, H - fw * 2, GLASS, { roughness: 0.1, opacity: 0.5 }));
      if (opening.style === "french") {
        for (const f of [0.25, 0.5, 0.75]) out.push(box(s0 + fw, s0 + lw - fw, -t * 0.7 + depth * 1.9, -t * 0.7 + depth * 2.2, H * f - 0.4, 0.8, color));
        out.push(box(s0 + lw / 2 - 0.4, s0 + lw / 2 + 0.4, -t * 0.7 + depth * 1.9, -t * 0.7 + depth * 2.2, fw, H - fw * 2, color));
      }
    } else if (spec.glass === "lite") {
      out.push(box(s0 + lw * 0.2, s0 + lw * 0.8, -t * 0.7 + depth * 1.8, -t * 0.7 + depth * 1.95, H * 0.58, H * 0.3, GLASS, { roughness: 0.1, opacity: 0.55 }));
    }
    if (spec.panels) {
      const pc = shade(color, 0.18);
      const rows = spec.glass === "lite" ? [[0.12, 0.3]] : [[0.62, 0.26], [0.34, 0.22], [0.08, 0.2]];
      const upper = spec.glass === "lite" ? [[0.08, 0.38]] : [];
      void upper;
      for (const [y0, hh] of spec.glass === "lite" ? [[0.1, 0.38]] : rows) {
        out.push(box(s0 + lw * 0.16, s0 + lw * 0.84, -t * 0.7 + depth * 1.8, -t * 0.7 + depth * 2.1, H * y0, H * hh, pc));
      }
    }
  }
  return out;
}

function patternTiles(patternId) {
  const spec = patternSpec(patternId);
  if (!spec) return {};
  return { tileW: spec.tileW * PATTERN_REPEAT.x, tileH: spec.tileH * PATTERN_REPEAT.y };
}

/** Close each roof triangle into a thin volume so the slope has a top, a soffit side, and an edge. */
function thickenRoofPositions(positions, thicknessIn = 1.75) {
  const out = [];
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const a = [positions[i], positions[i + 1], positions[i + 2]];
    const b = [positions[i + 3], positions[i + 4], positions[i + 5]];
    const c = [positions[i + 6], positions[i + 7], positions[i + 8]];
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const lift = (p) => [p[0] + nx * thicknessIn, p[1] + ny * thicknessIn, p[2] + nz * thicknessIn];
    const A = lift(a);
    const B = lift(b);
    const C = lift(c);
    const tri = (p, q, r) => out.push(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]);
    tri(A, B, C);
    tri(a, c, b);
    const side = (p0, p1, q0, q1) => {
      tri(p0, p1, q1);
      tri(p0, q1, q0);
    };
    side(a, b, A, B);
    side(b, c, B, C);
    side(c, a, C, A);
  }
  return out;
}

function boardPositions(a, b, across, acrossAmt, third, thirdAmt) {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (len < 1 || acrossAmt < 0.2 || thirdAmt < 0.2) return [];
  const add = (p, dir, amt) => ({ x: p.x + dir.x * amt, y: p.y + dir.y * amt, z: p.z + dir.z * amt });
  const a2 = add(a, across, acrossAmt);
  const b2 = add(b, across, acrossAmt);
  const a3 = add(a, third, thirdAmt);
  const b3 = add(b, third, thirdAmt);
  const a4 = add(a2, third, thirdAmt);
  const b4 = add(b2, third, thirdAmt);
  const faces = [
    [a, b, b2, a2],
    [a3, a4, b4, b3],
    [a, a3, b3, b],
    [a2, b2, b4, a4],
    [a, a2, a4, a3],
    [b, b3, b4, b2],
  ];
  const out = [];
  for (const [p, q, r, s] of faces) {
    out.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z, p.x, p.y, p.z, r.x, r.y, r.z, s.x, s.y, s.z);
  }
  return out;
}

function pushBoard(meshes, shape, { part, partId, positions, color, member, openingId = "", roughness = 0.62 }) {
  if (!positions?.length) return;
  meshes.push(stampPart({
    id: `${partId}#${meshes.length}`,
    kind: "trimesh",
    positions,
    color,
    role: part === "ridge" ? "roof" : "trim",
    roughness,
    metalness: 0.03,
    opacity: 1,
    heightIn: 8,
    member,
  }, shape, { part, partId, member, openingId }));
}

function architecturalMeshes(shape) {
  const meshes = [];
  const trim = shape.trim || {};
  const fasciaColor = trim.color || "#f4f1ea";
  const soffitColor = trim.soffitColor || fasciaColor;
  const fasciaIn = Number(trim.fasciaIn) || 8;
  const trimW = Number(trim.widthIn) || 4;
  const oh = Math.max(0, Number(shape.roofOverhangIn) || 0);
  const walls = buildingWalls(shape);
  const down = { x: 0, y: -1, z: 0 };
  if ((shape.roofType || "gable") !== "flat" && oh > 0.5) {
    for (const wall of walls) {
      const outward = { x: wall.nx, y: 0, z: wall.ny };
      const inward = { x: -wall.nx, y: 0, z: -wall.ny };
      const sample = (t) => {
        const along = wall.lengthIn * t;
        const x = wall.x1 + wall.ux * along + wall.nx * oh;
        const z = wall.y1 + wall.uy * along + wall.ny * oh;
        return { x, y: roofPerimeterHeight(shape, x, z), z };
      };
      const a = sample(0);
      const mid = sample(0.5);
      const b = sample(1);
      const peaked = mid.y > Math.max(a.y, b.y) + 3;
      const spans = peaked ? [[a, mid], [mid, b]] : [[a, b]];
      spans.forEach(([p, q], index) => {
        pushBoard(meshes, shape, {
          part: "fascia",
          partId: `${shape.id}:roof:fascia:${wall.index}`,
          member: "fascia",
          color: fasciaColor,
          positions: boardPositions(p, q, inward, 1.5, down, fasciaIn),
        });
        pushBoard(meshes, shape, {
          part: "soffit",
          partId: `${shape.id}:roof:soffit:${wall.index}`,
          member: "soffit",
          color: soffitColor,
          positions: boardPositions(p, q, inward, peaked ? 6 : oh, down, 1),
        });
        const lipA = { x: p.x, y: p.y - fasciaIn, z: p.z };
        const lipB = { x: q.x, y: q.y - fasciaIn, z: q.z };
        pushBoard(meshes, shape, {
          part: "eave",
          partId: `${shape.id}:roof:eave:${wall.index}`,
          member: "eave",
          color: fasciaColor,
          positions: boardPositions(lipA, lipB, inward, 1.25, down, 1.25),
        });
      });
    }
  }
  const ridge = buildingRidgeSegment(shape);
  if (ridge && oh >= 0) {
    const side = Math.abs(ridge[1].x - ridge[0].x) >= Math.abs(ridge[1].z - ridge[0].z) ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    const a = { x: ridge[0].x - side.x * 3, y: ridge[0].y + 1.2, z: ridge[0].z - side.z * 3 };
    const b = { x: ridge[1].x - side.x * 3, y: ridge[1].y + 1.2, z: ridge[1].z - side.z * 3 };
    pushBoard(meshes, shape, {
      part: "ridge",
      partId: `${shape.id}:roof:ridge`,
      member: "ridge",
      color: shape.roofColor || "#4a4b4f",
      roughness: 0.85,
      positions: boardPositions(a, b, side, 6, down, 3),
    });
  }
  for (const wall of walls) {
    const prev = walls[(wall.index + walls.length - 1) % walls.length];
    let bx = wall.nx + prev.nx;
    let bz = wall.ny + prev.ny;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const height = wallHeightTotal(shape, wall.index);
    const origin = { x: wall.x1 + bx * 0.6, y: height, z: wall.y1 + bz * 0.6 };
    const foot = { x: origin.x, y: 0, z: origin.z };
    pushBoard(meshes, shape, {
      part: "trim",
      partId: `${shape.id}:trim:corner:${wall.index}`,
      member: "corner",
      color: fasciaColor,
      positions: boardPositions(origin, foot, { x: wall.ux, y: 0, z: wall.uy }, trimW, { x: bx, y: 0, z: bz }, trimW),
    });
  }
  for (const opening of shape.openings || []) {
    const frame = openingFrame(shape, opening);
    if (!frame) continue;
    const n = { x: frame.n.x, y: 0, z: frame.n.y };
    const u = { x: frame.u.x, y: 0, z: frame.u.y };
    const sill = Number(opening.sillIn) || 0;
    const head = sill + (Number(opening.heightIn) || 80);
    const jamb = (point, side) => boardPositions(
      { x: point.x, y: head, z: point.y },
      { x: point.x, y: sill, z: point.y },
      { x: side * u.x, y: 0, z: side * u.z },
      trimW,
      n,
      1.25,
    );
    const header = boardPositions(
      { x: frame.p1.x, y: head, z: frame.p1.y },
      { x: frame.p2.x, y: head, z: frame.p2.y },
      { x: 0, y: 1, z: 0 },
      trimW,
      n,
      1.25,
    );
    pushBoard(meshes, shape, { part: "trim", partId: `${shape.id}:trim:casing:${opening.id}`, member: "casing", openingId: opening.id, color: fasciaColor, positions: jamb(frame.p1, -1) });
    pushBoard(meshes, shape, { part: "trim", partId: `${shape.id}:trim:casing:${opening.id}`, member: "casing", openingId: opening.id, color: fasciaColor, positions: jamb(frame.p2, 1) });
    pushBoard(meshes, shape, { part: "trim", partId: `${shape.id}:trim:casing:${opening.id}`, member: "casing", openingId: opening.id, color: fasciaColor, positions: header });
  }
  return meshes;
}

function stampPart(mesh, shape, extra = {}) {
  return {
    ...mesh,
    shapeId: shape.id,
    buildingId: shape.id,
    estimated: shape.estimated !== false,
    geometrySource: shape.geometrySource || "unspecified",
    ...extra,
  };
}

function buildingMeshes(shape, k = 1, site = null) {
  const meshes = [];
  const photo = Boolean(shape.photoTextured || site?.imageUrl);
  buildingWallPieces(shape, k).forEach((piece, index) => {
    const finish = wallSiding(shape, piece.wall);
    const spec = sidingType(finish.type);
    meshes.push(stampPart({
      id: `${shape.id}#wp${index}`,
      kind: "prism",
      points: piece.points,
      baseIn: piece.baseIn,
      heightIn: piece.heightIn,
      color: finish.color,
      pattern: photo ? "" : spec.pattern,
      ...patternTiles(photo ? "" : spec.pattern),
      label: shape.label,
      role: "building",
      roughness: spec.roughness,
      metalness: 0.02,
      opacity: 1,
      mapScale: 48,
      photoRole: photo ? "wall" : "",
      wallIndex: piece.wall,
    }, shape, {
      part: "wall",
      partId: `${shape.id}:wall:${piece.wall}`,
    }));
  });
  const firstFinish = wallSiding(shape, 0);
  for (const opening of shape.openings || []) {
    const part = opening.kind === "garage" ? "garage" : opening.kind === "window" ? "window" : "door";
    for (const mesh of openingMeshes(shape, opening, k, wallSiding(shape, opening.wall).color || firstFinish.color)) {
      meshes.push(stampPart(mesh, shape, {
        part,
        partId: `${shape.id}:opening:${opening.id}`,
        openingId: opening.id,
      }));
    }
  }
  const roof = roofMaterial(shape.roofMaterial);
  for (const section of buildingRoofSections(shape, k)) {
    if (!section.triangles.length) continue;
    const flat = section.triangles.flatMap((vertex) => [vertex.x, vertex.y, vertex.z]);
    meshes.push(stampPart({
      id: section.id,
      kind: "trimesh",
      positions: thickenRoofPositions(flat),
      color: shape.roofColor || roof.defaultColor,
      pattern: roof.pattern,
      ...patternTiles(roof.pattern),
      label: `${shape.label} (${section.section})`,
      role: "roof",
      heightIn: Math.max(...section.triangles.map((vertex) => vertex.y)),
      roughness: roof.roughness,
      metalness: roof.metalness,
      opacity: 1,
      photoRole: "",
    }, shape, {
      part: "roof",
      partId: section.id,
    }));
  }
  meshes.push(...architecturalMeshes(shape));
  // Footprint silhouette for facade placement helpers in the 3D view.
  meshes.push({
    id: `${shape.id}#footprint`,
    kind: "meta",
    role: "building-meta",
    points: (shape.points || []).map((p) => ({ x: Number(p.x), y: Number(p.y) })),
    wallHeightIn: Number(shape.wallHeightIn) || 108,
    photoRole: photo ? "facade" : "",
    buildingId: shape.id,
  });
  return meshes;
}
function deckMeshes(shape, geometry) {
  const height = Math.max(0, Number(shape.deckHeightIn ?? 24));
  const slab = Math.min(6, Math.max(2, height || 2));
  const color = parseMeshColor(shape.color || shape.stroke, "#b8935a");
  const k = geometry?.unitSystem === "metric" ? 25.4 : 1;
  const meshes = [
    {
      id: shape.id,
      kind: "prism",
      points: shapePoints(shape).map((p) => ({ x: Number(p.x), y: Number(p.y) })),
      baseIn: Math.max(0, height - slab),
      heightIn: slab,
      color,
      label: shape.label || "Deck",
      role: "deck",
      roughness: 0.7,
      metalness: 0.02,
      opacity: 1,
      mapScale: 24,
    },
  ];
  const pts = shapePoints(shape);
  if (height > 8 && pts.length >= 3) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs) + 3 * k;
    const x1 = Math.max(...xs) - 3 * k;
    const y0 = Math.min(...ys) + 3 * k;
    const y1 = Math.max(...ys) - 3 * k;
    const cols = Math.max(2, Math.ceil((x1 - x0) / (96 * k)) + 1);
    const rows = Math.max(2, Math.ceil((y1 - y0) / (96 * k)) + 1);
    for (let i = 0; i < cols && meshes.length < 40; i += 1) {
      for (let j = 0; j < rows && meshes.length < 40; j += 1) {
        const edge = i === 0 || j === 0 || i === cols - 1 || j === rows - 1;
        if (!edge) continue;
        const cx = x0 + ((x1 - x0) * i) / (cols - 1);
        const cy = y0 + ((y1 - y0) * j) / (rows - 1);
        meshes.push({
          id: `${shape.id}#post${i}-${j}`,
          kind: "prism",
          points: sq(cx, cy, 2 * k),
          baseIn: 0,
          heightIn: height - slab,
          color: "#78716c",
          role: "post",
          roughness: 0.9,
          metalness: 0,
          opacity: 1,
          mapScale: 24,
        });
      }
    }
  }
  const stairs = deckStairGeometry(shape, geometry);
  if (stairs) {
    const [p1, p2, p3] = stairs.rect;
    const along = { x: p3.x - p2.x, y: p3.y - p2.y };
    const run = Math.hypot(along.x, along.y) || 1;
    const dir = { x: along.x / run, y: along.y / run };
    const tread = run / stairs.treads;
    for (let i = 0; i < stairs.treads; i += 1) {
      const s0 = i * tread;
      const s1 = (i + 1) * tread;
      const at = (pt, s) => ({ x: pt.x + dir.x * s, y: pt.y + dir.y * s });
      meshes.push({
        id: `${shape.id}#step${i}`,
        kind: "prism",
        points: [at(p1, s0), at(p2, s0), at(p2, s1), at(p1, s1)],
        baseIn: 0,
        heightIn: Math.max(2, height - (i + 1) * (height / (stairs.treads + 1))),
        color,
        role: "deck",
        roughness: 0.7,
        metalness: 0.02,
        opacity: 1,
        mapScale: 24,
      });
    }
  }
  return meshes;
}

export function buildExtrusionMeshes(geometry = {}) {
  const meshes = [];
  const k = geometry?.unitSystem === "metric" ? 25.4 : 1;
  const site = geometry?.site || null;
  if (site?.imageUrl && Number(site.widthIn) > 0 && Number(site.heightIn) > 0) {
    meshes.push({
      id: "site-ground",
      kind: "ground-photo",
      role: "ground",
      x: Number(site.x) || 0,
      y: Number(site.y) || 0,
      widthIn: Number(site.widthIn),
      heightIn: Number(site.heightIn),
      imageUrl: site.imageUrl,
      lat: site.lat,
      lng: site.lng,
    });
  }
  for (const shape of listShapes(geometry)) {
    if (isBuildingShape(shape)) {
      meshes.push(...buildingMeshes(shape, k, site));
      continue;
    }
    if (isDeckShape(shape)) {
      meshes.push(...deckMeshes(shape, geometry));
      continue;
    }
    if (isBedShape(shape)) {
      meshes.push({
        id: shape.id,
        shapeId: shape.id,
        kind: "prism",
        points: shapePoints(shape).map((p) => ({ x: Number(p.x), y: Number(p.y) })),
        baseIn: 0,
        heightIn: 5,
        color: "#5b3a1e",
        label: shape.label || "Jardín",
        role: "bed",
        roughness: 1,
        metalness: 0,
        opacity: 1,
        mapScale: 24,
      });
      continue;
    }
    if (shape.type === "block") {
      const mat = materialProps(shape);
      meshes.push({
        id: shape.id,
        shapeId: shape.id,
        kind: "cylinder",
        cx: Number(shape.x || 0),
        cy: Number(shape.y || 0),
        r: Math.max(4, Number(shape.r || 12)),
        heightIn: roleHeight(shape),
        color: parseMeshColor(shape.color || shape.stroke || shape.fill, ROLE_FALLBACK.plant),
        ...mat,
      });
      continue;
    }
    const points = footprintPoints(shape);
    if (points.length < 3) continue;
    const mat = materialProps(shape);
    meshes.push({
      id: shape.id,
      shapeId: shape.id,
      kind: "prism",
      points,
      heightIn: roleHeight(shape),
      color: meshColor(shape),
      label: shape.label || shape.productName || shape.type,
      role: roleKind(shape),
      ...mat,
    });
  }
  return meshes;
}

export function sceneBoundsFromMeshes(meshes = []) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxH = 12;
  for (const mesh of meshes) {
    if (mesh.kind === "meta") continue;
    maxH = Math.max(maxH, Number(mesh.heightIn || 0) + (mesh.kind === "trimesh" ? 0 : Number(mesh.baseIn || 0)));
    if (mesh.kind === "ground-photo") {
      minX = Math.min(minX, mesh.x);
      maxX = Math.max(maxX, mesh.x + mesh.widthIn);
      minY = Math.min(minY, mesh.y);
      maxY = Math.max(maxY, mesh.y + mesh.heightIn);
      continue;
    }
    if (mesh.kind === "trimesh") {
      for (let i = 0; i < mesh.positions.length; i += 3) {
        minX = Math.min(minX, mesh.positions[i]);
        maxX = Math.max(maxX, mesh.positions[i]);
        minY = Math.min(minY, mesh.positions[i + 2]);
        maxY = Math.max(maxY, mesh.positions[i + 2]);
      }
      continue;
    }
    if (mesh.kind === "cylinder") {
      minX = Math.min(minX, mesh.cx - mesh.r);
      maxX = Math.max(maxX, mesh.cx + mesh.r);
      minY = Math.min(minY, mesh.cy - mesh.r);
      maxY = Math.max(maxY, mesh.cy + mesh.r);
      continue;
    }
    for (const p of mesh.points || []) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 288, maxY: 288, maxH: 48, cx: 144, cy: 144, span: 288 };
  }
  const span = Math.max(48, maxX - minX, maxY - minY);
  return {
    minX,
    minY,
    maxX,
    maxY,
    maxH,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    span,
  };
}

