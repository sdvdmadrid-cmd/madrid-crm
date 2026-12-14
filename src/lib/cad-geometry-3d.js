/**
 * Build extrudable mesh descriptors from CAD geometry JSON (inches).
 * 2D geometry remains source of truth — this only reads shapes.
 */

import { listShapes, shapePoints, wallPolygon } from "./cad-geometry.js";
import { buildingRoofTriangles, buildingWallPieces, openingFrame, isBuildingShape } from "./cad-building.js";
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

/** Walls (with door/window cut-outs), door/glass leaves and a simple roof for one building. */
function buildingMeshes(shape, k = 1) {
  const meshes = [];
  const wallColor = shape.buildingType === "garage" ? "#cbd5e1" : "#e7e5e4";
  buildingWallPieces(shape, k).forEach((piece, index) => {
    meshes.push({
      id: `${shape.id}#wp${index}`,
      kind: "prism",
      points: piece.points,
      baseIn: piece.baseIn,
      heightIn: piece.heightIn,
      color: wallColor,
      label: shape.label,
      role: "building",
      roughness: 0.9,
      metalness: 0.02,
      opacity: 1,
      mapScale: 48,
    });
  });
  for (const opening of shape.openings || []) {
    const frame = openingFrame(shape, opening, k);
    if (!frame) continue;
    const { p1, p2, n } = frame;
    const t = 2 * k;
    const mid = (p) => ({ x: p.x - n.x * frame.thickness * 0.5, y: p.y - n.y * frame.thickness * 0.5 });
    const a = mid(p1);
    const b = mid(p2);
    meshes.push({
      id: `${shape.id}#op-${opening.id}`,
      kind: "prism",
      points: [a, b, { x: b.x - n.x * t, y: b.y - n.y * t }, { x: a.x - n.x * t, y: a.y - n.y * t }],
      baseIn: Number(opening.sillIn || 0),
      heightIn: Number(opening.heightIn || 80),
      color: opening.kind === "window" ? "#7dd3fc" : opening.kind === "garage" ? "#a8a29e" : "#7c4a2d",
      label: opening.label,
      role: "opening",
      roughness: 0.5,
      metalness: 0.05,
      opacity: opening.kind === "window" ? 0.65 : 1,
      mapScale: 48,
    });
  }
  const tris = buildingRoofTriangles(shape);
  if (tris.length) {
    meshes.push({
      id: `${shape.id}#roof`,
      kind: "trimesh",
      positions: tris.flatMap((v) => [v.x, v.y, v.z]),
      color: shape.roofType === "flat" ? "#78716c" : "#7c3f2e",
      label: `${shape.label} (techo)`,
      role: "roof",
      heightIn: Math.max(...tris.map((v) => v.y)),
      roughness: 0.85,
      metalness: 0.02,
      opacity: 1,
    });
  }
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
  for (const shape of listShapes(geometry)) {
    if (isBuildingShape(shape)) {
      meshes.push(...buildingMeshes(shape, k));
      continue;
    }
    if (isDeckShape(shape)) {
      meshes.push(...deckMeshes(shape, geometry));
      continue;
    }
    if (isBedShape(shape)) {
      meshes.push({
        id: shape.id,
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
    maxH = Math.max(maxH, Number(mesh.heightIn || 0) + (mesh.kind === "trimesh" ? 0 : Number(mesh.baseIn || 0)));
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

