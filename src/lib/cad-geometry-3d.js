/**
 * Build extrudable mesh descriptors from CAD geometry JSON (inches).
 * 2D geometry remains source of truth — this only reads shapes.
 */

import { listShapes, shapePoints, wallPolygon } from "./cad-geometry.js";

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
export function buildExtrusionMeshes(geometry = {}) {
  const meshes = [];
  for (const shape of listShapes(geometry)) {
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
    maxH = Math.max(maxH, Number(mesh.heightIn || 0));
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
