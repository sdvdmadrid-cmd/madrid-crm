/**
 * House materials catalog for the Design Studio: siding, roofing, doors and windows.
 *
 * Original, generic, procedural assets only (no proprietary images, brands or SKUs).
 * Every pattern is a tiny vector "recipe" (`PATTERN_OPS`) that renders both as an SVG <pattern>
 * on the plan/elevation and as a canvas texture in Three.js.
 *
 * Leaf module: no imports (cad-building / cad-house-takeoff / UI depend on it).
 */

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

// ───────── colors ─────────

export const HEX_RE = /^#[0-9a-f]{6}$/i;

/** Accept "#abc" / "#aabbcc" (any case); fall back when invalid. Custom hex values come from the eyedropper. */
export function normalizeHex(value, fallback = "") {
  const text = String(value || "").trim();
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`.toLowerCase();
  }
  return HEX_RE.test(text) ? text.toLowerCase() : fallback;
}

export const PAINT_COLORS = [
  { id: "white", label: "Blanco", hex: "#f3f1ea" },
  { id: "cream", label: "Crema", hex: "#e6d9bd" },
  { id: "sand", label: "Arena", hex: "#d7c4a0" },
  { id: "butter", label: "Amarillo mantequilla", hex: "#e8d58a" },
  { id: "light-gray", label: "Gris claro", hex: "#c9ced3" },
  { id: "stone-gray", label: "Gris piedra", hex: "#9aa1a8" },
  { id: "charcoal", label: "Gris carbón", hex: "#4b5058" },
  { id: "sky", label: "Azul cielo", hex: "#9bb8d3" },
  { id: "blue", label: "Azul", hex: "#4f7396" },
  { id: "navy", label: "Azul marino", hex: "#2f4660" },
  { id: "sage", label: "Verde salvia", hex: "#8fa58a" },
  { id: "forest", label: "Verde bosque", hex: "#3f5b46" },
  { id: "terracotta", label: "Terracota", hex: "#b5653f" },
  { id: "barn-red", label: "Rojo granero", hex: "#8c2f2b" },
  { id: "brown", label: "Café", hex: "#6b4e3a" },
  { id: "black", label: "Negro", hex: "#25282b" },
];

export const BRICK_COLORS = [
  { id: "brick-red", label: "Rojo ladrillo", hex: "#a4452f" },
  { id: "brick-dark", label: "Rojo oscuro", hex: "#7d3226" },
  { id: "brick-orange", label: "Naranja", hex: "#b8693f" },
  { id: "brick-brown", label: "Café", hex: "#6e4a38" },
  { id: "brick-tan", label: "Arena", hex: "#c2a07a" },
  { id: "brick-gray", label: "Gris", hex: "#8b8680" },
];

export const STONE_COLORS = [
  { id: "stone-gray", label: "Gris", hex: "#8d9094" },
  { id: "stone-sand", label: "Arena", hex: "#b8a98d" },
  { id: "stone-brown", label: "Café", hex: "#7a6a58" },
  { id: "stone-slate", label: "Pizarra", hex: "#5f666b" },
  { id: "stone-beige", label: "Beige", hex: "#cdbfa2" },
];

export const STUCCO_COLORS = [
  { id: "stucco-white", label: "Blanco", hex: "#efece4" },
  { id: "stucco-cream", label: "Crema", hex: "#e3d6b8" },
  { id: "stucco-sand", label: "Arena", hex: "#cdb995" },
  { id: "stucco-gray", label: "Gris", hex: "#b5b6b3" },
  { id: "stucco-terracotta", label: "Terracota", hex: "#c58a62" },
  { id: "stucco-sage", label: "Verde claro", hex: "#aab79b" },
];

const PALETTES = { paint: PAINT_COLORS, brick: BRICK_COLORS, stone: STONE_COLORS, stucco: STUCCO_COLORS };

// ───────── procedural pattern recipes ─────────
// Coordinates are fractions (0..1) of the tile. Tones: "dark" = shadow line, "light" = highlight.

const lines = (count, tone = "dark", w = 1) =>
  Array.from({ length: count }, (_, i) => ({ t: "l", x1: 0, y1: (i + 1) / count, x2: 1, y2: (i + 1) / count, tone, w }));

function brickOps() {
  // 4 courses; running bond (offset every second course)
  const ops = [];
  const rows = 4;
  for (let r = 0; r < rows; r += 1) {
    ops.push({ t: "l", x1: 0, y1: (r + 1) / rows, x2: 1, y2: (r + 1) / rows, tone: "dark", w: 1.4 });
    const shift = r % 2 === 0 ? 0 : 0.125;
    for (let c = 0; c < 2; c += 1) {
      const x = shift + c * 0.5;
      ops.push({ t: "l", x1: x || 0.0001, y1: r / rows, x2: x || 0.0001, y2: (r + 1) / rows, tone: "dark", w: 1.2 });
    }
  }
  return ops;
}

function stoneOps() {
  // random ledgestone: uneven courses with irregular joints (deterministic)
  const rows = [
    { y: 0, h: 0.3, cuts: [0.31, 0.62, 0.86] },
    { y: 0.3, h: 0.22, cuts: [0.18, 0.47, 0.71] },
    { y: 0.52, h: 0.28, cuts: [0.36, 0.58, 0.9] },
    { y: 0.8, h: 0.2, cuts: [0.12, 0.44, 0.69] },
  ];
  const ops = [];
  for (const row of rows) {
    ops.push({ t: "l", x1: 0, y1: row.y + row.h, x2: 1, y2: row.y + row.h, tone: "dark", w: 1.6 });
    for (const x of row.cuts) ops.push({ t: "l", x1: x, y1: row.y, x2: x, y2: row.y + row.h, tone: "dark", w: 1.3 });
    ops.push({ t: "r", x: row.cuts[0] + 0.01, y: row.y + 0.02, w: 0.2, h: 0.05, tone: "light" });
  }
  return ops;
}

function shakeOps() {
  const rows = 4;
  const ops = [];
  for (let r = 0; r < rows; r += 1) {
    const y = (r + 1) / rows;
    ops.push({ t: "l", x1: 0, y1: y, x2: 1, y2: y, tone: "dark", w: 1.5 });
    const shift = r % 2 === 0 ? 0 : 0.08;
    for (const x of [0.17, 0.4, 0.58, 0.83]) {
      const px = (x + shift) % 1;
      ops.push({ t: "l", x1: px, y1: r / rows, x2: px, y2: y, tone: "dark", w: 1 });
    }
  }
  return ops;
}

function speckleOps() {
  const ops = [];
  let seed = 7;
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (let i = 0; i < 70; i += 1) {
    ops.push({ t: "r", x: rnd(), y: rnd(), w: 0.025, h: 0.025, tone: i % 2 ? "dark" : "light" });
  }
  return ops;
}

function battenOps() {
  // 12-inch boards, 1.5-inch battens over the seams
  const ops = [];
  for (const x of [0, 0.5]) {
    ops.push({ t: "r", x: x + 0.46, y: 0, w: 0.08, h: 1, tone: "light" });
    ops.push({ t: "l", x1: x + 0.46, y1: 0, x2: x + 0.46, y2: 1, tone: "dark", w: 1.2 });
    ops.push({ t: "l", x1: x + 0.54, y1: 0, x2: x + 0.54, y2: 1, tone: "dark", w: 1 });
  }
  return ops;
}

export const PATTERN_OPS = {
  "vinyl-lap": { tileW: 24, tileH: 16, ops: lines(4, "dark", 1.2) },
  "dutch-lap": {
    tileW: 24,
    tileH: 18,
    ops: [
      ...lines(4, "dark", 1.6),
      ...Array.from({ length: 4 }, (_, i) => ({ t: "l", x1: 0, y1: (i + 1) / 4 - 0.09, x2: 1, y2: (i + 1) / 4 - 0.09, tone: "dark", w: 0.8 })),
    ],
  },
  "board-batten": { tileW: 24, tileH: 24, ops: battenOps() },
  shake: { tileW: 28, tileH: 28, ops: shakeOps() },
  "fiber-cement": {
    tileW: 24,
    tileH: 28,
    ops: [...lines(4, "dark", 1), ...Array.from({ length: 4 }, (_, i) => ({ t: "l", x1: 0, y1: i / 4 + 0.02, x2: 1, y2: i / 4 + 0.02, tone: "light", w: 0.8 }))],
  },
  brick: { tileW: 16, tileH: 10.67, ops: brickOps() },
  stone: { tileW: 36, tileH: 24, ops: stoneOps() },
  stucco: { tileW: 24, tileH: 24, ops: speckleOps() },
  clapboard: {
    tileW: 24,
    tileH: 20,
    ops: [
      ...lines(4, "dark", 1.6),
      ...Array.from({ length: 4 }, (_, i) => ({ t: "l", x1: 0, y1: i / 4 + 0.03, x2: 1, y2: i / 4 + 0.03, tone: "light", w: 1 })),
    ],
  },
  // roofing
  "asphalt-shingle": {
    tileW: 36,
    tileH: 20,
    ops: [
      ...lines(4, "dark", 1.3),
      ...[0, 1, 2, 3].flatMap((r) =>
        [0.25, 0.5, 0.75, 1].map((x) => ({ t: "l", x1: (x - (r % 2) * 0.125) % 1 || 1, y1: r / 4, x2: (x - (r % 2) * 0.125) % 1 || 1, y2: r / 4 + 0.25, tone: "dark", w: 0.7 })),
      ),
    ],
  },
  "metal-seam": {
    tileW: 16,
    tileH: 24,
    ops: [
      { t: "l", x1: 0.02, y1: 0, x2: 0.02, y2: 1, tone: "dark", w: 1.6 },
      { t: "l", x1: 0.06, y1: 0, x2: 0.06, y2: 1, tone: "light", w: 1 },
    ],
  },
  "roof-tile": {
    tileW: 18,
    tileH: 16,
    ops: [
      ...lines(2, "dark", 1.4),
      ...[0.25, 0.5, 0.75, 1].map((x) => ({ t: "l", x1: x, y1: 0, x2: x, y2: 0.5, tone: "dark", w: 1 })),
      ...[0.125, 0.375, 0.625, 0.875].map((x) => ({ t: "l", x1: x, y1: 0.5, x2: x, y2: 1, tone: "dark", w: 1 })),
    ],
  },
  "slate-look": {
    tileW: 24,
    tileH: 20,
    ops: [
      ...lines(4, "dark", 1.2),
      ...[0, 1, 2, 3].flatMap((r) =>
        [0.33, 0.66, 1].map((x) => ({ t: "l", x1: (x - (r % 2) * 0.17 + 1) % 1 || 1, y1: r / 4, x2: (x - (r % 2) * 0.17 + 1) % 1 || 1, y2: r / 4 + 0.25, tone: "dark", w: 0.8 })),
      ),
    ],
  },
  membrane: {
    tileW: 60,
    tileH: 40,
    ops: [
      { t: "l", x1: 0, y1: 0.5, x2: 1, y2: 0.5, tone: "dark", w: 0.8 },
      { t: "l", x1: 0.5, y1: 0, x2: 0.5, y2: 1, tone: "dark", w: 0.8 },
    ],
  },
  // openings
  "door-panels": {
    tileW: 36,
    tileH: 80,
    ops: [
      { t: "r", x: 0.14, y: 0.06, w: 0.72, h: 0.18, tone: "dark" },
      { t: "r", x: 0.14, y: 0.3, w: 0.72, h: 0.16, tone: "dark" },
      { t: "r", x: 0.14, y: 0.52, w: 0.72, h: 0.18, tone: "dark" },
      { t: "r", x: 0.14, y: 0.76, w: 0.72, h: 0.18, tone: "dark" },
    ],
  },
  "garage-sections": { tileW: 24, tileH: 24, ops: lines(4, "dark", 1.4) },
};

/** Which procedural pattern a siding type / roof material uses. */
export function patternSpec(patternId) {
  return PATTERN_OPS[patternId] || null;
}

/** One texture covers several tiles so the repeat is a full brick bond, not a single joint. */
export const PATTERN_REPEAT = { x: 2, y: 3 };

function hexRgb(hex) {
  const n = parseInt(String(hex || "#888888").replace("#", "").slice(0, 6), 16);
  const safe = Number.isFinite(n) ? n : 0x888888;
  return [(safe >> 16) & 255, (safe >> 8) & 255, safe & 255];
}

function patternHash(n) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * RGBA pixels for one repeating finish. Tile size is in inches for the whole image,
 * so a 16 in brick module stays 16 in on the wall.
 */
export function patternImage(patternId, hex, size = 96) {
  const spec = patternSpec(patternId);
  if (!spec || size < 8) return null;
  const rgb = hexRgb(hex);
  const data = new Uint8Array(size * size * 4);
  const ops = spec.ops || [];
  const rx = PATTERN_REPEAT.x;
  const ry = PATTERN_REPEAT.y;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const tileRow = Math.floor(v * ry);
    const tileV = v * ry - tileRow;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const tileCol = Math.floor(u * rx);
      const tileU = u * rx - tileCol;
      let tone = "";
      for (let i = 0; i < ops.length; i += 1) {
        const op = ops[i];
        if (op.t === "l") {
          const dx = op.x2 - op.x1;
          const dy = op.y2 - op.y1;
          const len2 = dx * dx + dy * dy || 1e-6;
          const t = Math.max(0, Math.min(1, ((tileU - op.x1) * dx + (tileV - op.y1) * dy) / len2));
          const dist = Math.hypot(tileU - (op.x1 + dx * t), tileV - (op.y1 + dy * t));
          if (dist < 0.012 + (op.w || 1) * 0.0035) {
            tone = op.tone;
            break;
          }
        } else if (op.t === "r" && tileU >= op.x && tileU <= op.x + op.w && tileV >= op.y && tileV <= op.y + op.h) {
          tone = op.tone;
          break;
        }
      }
      const jitter = (patternHash(tileCol * 17 + tileRow * 31 + Math.floor(tileU * 5) + Math.floor(tileV * 5) * 7) - 0.5) * 16;
      const shift = tone === "dark" ? -46 + jitter * 0.25 : tone === "light" ? 26 + jitter * 0.25 : jitter;
      const o = (y * size + x) * 4;
      data[o] = Math.max(0, Math.min(255, rgb[0] + shift));
      data[o + 1] = Math.max(0, Math.min(255, rgb[1] + shift));
      data[o + 2] = Math.max(0, Math.min(255, rgb[2] + shift));
      data[o + 3] = 255;
    }
  }
  return {
    data,
    width: size,
    height: size,
    tileW: spec.tileW * rx,
    tileH: spec.tileH * ry,
  };
}

export const DEFAULT_TRIM = { color: "#f4f1ea", widthIn: 4, fasciaIn: 8, soffitColor: "#f7f5f0" };

/** Trim is paint: casing, corners, fascia, and soffit. Width is the board face in inches. */
export function normalizeTrim(input = {}) {
  return {
    color: normalizeHex(input?.color, "") || DEFAULT_TRIM.color,
    widthIn: clamp(num(input?.widthIn, DEFAULT_TRIM.widthIn), 2, 12),
    fasciaIn: clamp(num(input?.fasciaIn, DEFAULT_TRIM.fasciaIn), 4, 16),
    soffitColor: normalizeHex(input?.soffitColor, "") || DEFAULT_TRIM.soffitColor,
  };
}

// ───────── siding ─────────

export const SIDING_TYPES = [
  { id: "vinyl-lap", label: "Vinyl horizontal (lap)", palette: "paint", pattern: "vinyl-lap", exposureIn: 4, wastePct: 10, roughness: 0.55 },
  { id: "dutch-lap", label: "Dutch lap", palette: "paint", pattern: "dutch-lap", exposureIn: 4.5, wastePct: 10, roughness: 0.55 },
  { id: "board-batten", label: "Board & batten", palette: "paint", pattern: "board-batten", exposureIn: 12, wastePct: 12, roughness: 0.7 },
  { id: "shake", label: "Shake / shingle", palette: "paint", pattern: "shake", exposureIn: 7, wastePct: 12, roughness: 0.85 },
  { id: "fiber-cement", label: "Fibrocemento (plank)", palette: "paint", pattern: "fiber-cement", exposureIn: 7, wastePct: 10, roughness: 0.8 },
  { id: "brick", label: "Ladrillo (veneer)", palette: "brick", pattern: "brick", exposureIn: 2.67, wastePct: 8, roughness: 0.95 },
  { id: "stone", label: "Piedra (veneer)", palette: "stone", pattern: "stone", exposureIn: 8, wastePct: 12, roughness: 1 },
  { id: "stucco", label: "Estuco", palette: "stucco", pattern: "stucco", exposureIn: 0, wastePct: 8, roughness: 1 },
  { id: "clapboard", label: "Clapboard (tabla biselada)", palette: "paint", pattern: "clapboard", exposureIn: 5, wastePct: 10, roughness: 0.7 },
];

export const DEFAULT_SIDING = { type: "vinyl-lap", color: "#e6d9bd" };

export function sidingType(id) {
  return SIDING_TYPES.find((item) => item.id === id) || SIDING_TYPES[0];
}

export function sidingPalette(typeId) {
  return PALETTES[sidingType(typeId).palette] || PAINT_COLORS;
}

/** Find a catalog color by hex across all palettes (for display names). */
export function colorName(hex) {
  const wanted = normalizeHex(hex);
  if (!wanted) return "";
  for (const palette of Object.values(PALETTES)) {
    const hit = palette.find((item) => item.hex === wanted);
    if (hit) return hit.label;
  }
  for (const list of [ROOF_COLOR_LISTS.asphalt, ROOF_COLOR_LISTS.metal, ROOF_COLOR_LISTS.tile, ROOF_COLOR_LISTS.slate, ROOF_COLOR_LISTS.membrane, DOOR_COLORS, WINDOW_COLORS]) {
    const hit = list.find((item) => item.hex === wanted);
    if (hit) return hit.label;
  }
  return "Personalizado";
}

export function normalizeFinish(input, fallback = DEFAULT_SIDING) {
  const type = SIDING_TYPES.some((item) => item.id === input?.type) ? input.type : fallback.type;
  const palette = sidingPalette(type);
  const color = normalizeHex(input?.color, "") || (type === fallback.type ? fallback.color : palette[0].hex);
  return { type, color };
}

// ───────── roofing ─────────

export const ROOF_COLOR_LISTS = {
  asphalt: [
    { id: "asphalt-black", label: "Negro", hex: "#2b2b2d" },
    { id: "asphalt-charcoal", label: "Gris carbón", hex: "#4a4b4f" },
    { id: "asphalt-slate", label: "Gris pizarra", hex: "#6c7076" },
    { id: "asphalt-brown", label: "Café", hex: "#5a4333" },
    { id: "asphalt-weathered", label: "Madera envejecida", hex: "#7a6a58" },
    { id: "asphalt-green", label: "Verde", hex: "#3d5a45" },
    { id: "asphalt-blue", label: "Azul grisáceo", hex: "#4f6272" },
    { id: "asphalt-red", label: "Rojo teja", hex: "#7a3a30" },
  ],
  metal: [
    { id: "metal-black", label: "Negro", hex: "#2a2c2e" },
    { id: "metal-gray", label: "Gris", hex: "#8a9096" },
    { id: "metal-bronze", label: "Bronce", hex: "#5a4636" },
    { id: "metal-red", label: "Rojo", hex: "#8c3a2f" },
    { id: "metal-blue", label: "Azul", hex: "#3d5873" },
    { id: "metal-green", label: "Verde", hex: "#3f6b52" },
    { id: "metal-white", label: "Blanco", hex: "#e4e4e0" },
    { id: "metal-galvalume", label: "Galvalume", hex: "#b9bec2" },
  ],
  tile: [
    { id: "tile-terracotta", label: "Terracota", hex: "#b5573a" },
    { id: "tile-brown", label: "Café", hex: "#6a4a3a" },
    { id: "tile-gray", label: "Gris", hex: "#7d8185" },
    { id: "tile-sand", label: "Arena", hex: "#c9a77a" },
  ],
  slate: [
    { id: "slate-gray", label: "Gris", hex: "#5a6068" },
    { id: "slate-black", label: "Negro", hex: "#2f3236" },
    { id: "slate-green", label: "Verde", hex: "#4d6657" },
    { id: "slate-purple", label: "Morado", hex: "#5d5266" },
  ],
  membrane: [
    { id: "membrane-white", label: "Blanco (TPO)", hex: "#e9ebec" },
    { id: "membrane-gray", label: "Gris", hex: "#8a8d90" },
    { id: "membrane-black", label: "Negro (EPDM)", hex: "#2b2c2d" },
  ],
};

export const ROOF_MATERIALS = [
  { id: "asphalt", label: "Shingle asfáltico", colors: "asphalt", pattern: "asphalt-shingle", wastePct: 10, roughness: 0.9, metalness: 0.02, defaultColor: "#4a4b4f" },
  { id: "metal", label: "Metal standing seam", colors: "metal", pattern: "metal-seam", wastePct: 8, roughness: 0.35, metalness: 0.6, defaultColor: "#2a2c2e" },
  { id: "tile", label: "Teja", colors: "tile", pattern: "roof-tile", wastePct: 12, roughness: 0.8, metalness: 0.02, defaultColor: "#b5573a" },
  { id: "slate", label: "Look pizarra", colors: "slate", pattern: "slate-look", wastePct: 12, roughness: 0.75, metalness: 0.05, defaultColor: "#5a6068" },
  { id: "membrane", label: "Membrana plana", colors: "membrane", pattern: "membrane", wastePct: 8, roughness: 0.7, metalness: 0.02, defaultColor: "#e9ebec" },
];

export function roofMaterial(id) {
  return ROOF_MATERIALS.find((item) => item.id === id) || ROOF_MATERIALS[0];
}

export function roofPalette(materialId) {
  return ROOF_COLOR_LISTS[roofMaterial(materialId).colors] || ROOF_COLOR_LISTS.asphalt;
}

/** Roof shapes. `shed` is new; labels in Spanish. */
export const ROOF_SHAPES = [
  { id: "gable", label: "A dos aguas", defaultPitch: 6, wastePct: 0 },
  { id: "hip", label: "A cuatro aguas", defaultPitch: 5, wastePct: 3 },
  { id: "shed", label: "Una agua (shed)", defaultPitch: 3, wastePct: 0 },
  { id: "flat", label: "Plano", defaultPitch: 0, wastePct: 0 },
];

export const DEFAULT_OVERHANG_IN = 12;
export const PITCH_OPTIONS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12];

export function roofShape(id) {
  return ROOF_SHAPES.find((item) => item.id === id) || ROOF_SHAPES[0];
}

/** Slope factor for a rise-over-12 pitch. */
export function pitchFactor(pitch) {
  const rise = Math.max(0, num(pitch));
  return Math.sqrt(1 + (rise / 12) ** 2);
}

/** Total waste % for roofing: material base + shape complexity. */
export function roofWastePct(material, shape) {
  return roofMaterial(material).wastePct + roofShape(shape).wastePct;
}

export function normalizeRoofFields(input = {}) {
  const shapeId = ROOF_SHAPES.some((item) => item.id === input.roofType) ? input.roofType : "gable";
  const shape = roofShape(shapeId);
  const material = ROOF_MATERIALS.some((item) => item.id === input.roofMaterial) ? input.roofMaterial : "asphalt";
  const mat = roofMaterial(material);
  const color = normalizeHex(input.roofColor, "") || (material === "asphalt" ? "#4a4b4f" : mat.defaultColor);
  const pitch = shapeId === "flat" ? 0 : clamp(num(input.roofPitch, shape.defaultPitch), 1, 18);
  const overhangIn = clamp(num(input.roofOverhangIn, DEFAULT_OVERHANG_IN), 0, 48);
  return { roofType: shapeId, roofMaterial: material, roofColor: color, roofPitch: pitch, roofOverhangIn: overhangIn };
}

// ───────── doors & windows ─────────

export const DOOR_COLORS = [
  { id: "door-white", label: "Blanco", hex: "#f1efe9" },
  { id: "door-almond", label: "Almendra", hex: "#e0d3b6" },
  { id: "door-tan", label: "Arena", hex: "#c8b08a" },
  { id: "door-gray", label: "Gris", hex: "#8b9097" },
  { id: "door-black", label: "Negro", hex: "#26282b" },
  { id: "door-red", label: "Rojo", hex: "#a52a2a" },
  { id: "door-navy", label: "Azul marino", hex: "#2f4660" },
  { id: "door-blue", label: "Azul", hex: "#3f6f9a" },
  { id: "door-green", label: "Verde", hex: "#3f6b4d" },
  { id: "door-brown", label: "Café", hex: "#5a3a28" },
  { id: "door-oak", label: "Roble (madera)", hex: "#9a6a3d" },
  { id: "door-walnut", label: "Nogal (madera)", hex: "#5c3d28" },
];

export const WINDOW_COLORS = [
  { id: "win-white", label: "Blanco", hex: "#f4f3ee" },
  { id: "win-almond", label: "Almendra", hex: "#e0d3b6" },
  { id: "win-tan", label: "Arena", hex: "#c8b08a" },
  { id: "win-gray", label: "Gris", hex: "#8b9097" },
  { id: "win-bronze", label: "Bronce", hex: "#4e3b2c" },
  { id: "win-black", label: "Negro", hex: "#202225" },
  { id: "win-wood", label: "Madera", hex: "#9a6a3d" },
];

/** In/out opening styles. `kind` is the structural kind used by walls/plan/3D cut-outs. */
export const OPENING_STYLES = {
  "entry-panel": { kind: "door", label: "Entrada con paneles", widthIn: 36, heightIn: 80, sillIn: 0, leaves: 1, glass: "none", panels: true },
  "entry-glass": { kind: "door", label: "Entrada con vidrio (glass-lite)", widthIn: 36, heightIn: 80, sillIn: 0, leaves: 1, glass: "lite", panels: true },
  "entry-double": { kind: "door", label: "Puerta doble", widthIn: 72, heightIn: 80, sillIn: 0, leaves: 2, glass: "none", panels: true },
  french: { kind: "door", label: "Puerta francesa", widthIn: 72, heightIn: 80, sillIn: 0, leaves: 2, glass: "full", panels: false },
  sliding: { kind: "slider", label: "Puerta corrediza", widthIn: 72, heightIn: 80, sillIn: 0, leaves: 2, glass: "full", panels: false },
  "garage-single": { kind: "garage", label: "Garaje sencillo 9×7", widthIn: 108, heightIn: 84, sillIn: 0, leaves: 1, glass: "none", panels: false },
  "garage-double": { kind: "garage", label: "Garaje doble 16×8", widthIn: 192, heightIn: 96, sillIn: 0, leaves: 1, glass: "none", panels: false },
  "garage-16x7": { kind: "garage", label: "Garaje 16×7", widthIn: 192, heightIn: 84, sillIn: 0, leaves: 1, glass: "none", panels: false },
  "single-hung": { kind: "window", label: "Single hung", widthIn: 36, heightIn: 48, sillIn: 36, glass: "full", sash: 2 },
  "double-hung": { kind: "window", label: "Double hung", widthIn: 36, heightIn: 54, sillIn: 34, glass: "full", sash: 2 },
  casement: { kind: "window", label: "Casement (batiente)", widthIn: 30, heightIn: 48, sillIn: 36, glass: "full", sash: 1 },
  "window-slider": { kind: "window", label: "Corrediza (slider)", widthIn: 60, heightIn: 36, sillIn: 42, glass: "full", sash: 2 },
  picture: { kind: "window", label: "Fija (picture)", widthIn: 48, heightIn: 48, sillIn: 30, glass: "full", sash: 1 },
  bay: { kind: "window", label: "Bay (saliente)", widthIn: 72, heightIn: 54, sillIn: 30, glass: "full", sash: 3, projectionIn: 16 },
  arched: { kind: "window", label: "Arqueada", widthIn: 36, heightIn: 66, sillIn: 30, glass: "full", sash: 1, arched: true },
};

export const DEFAULT_STYLE_BY_KIND = {
  door: "entry-panel",
  slider: "sliding",
  window: "double-hung",
  garage: "garage-single",
};

export const WINDOW_GRIDS = [
  { id: "none", label: "Sin retícula" },
  { id: "colonial", label: "Colonial (6 sobre 6)" },
  { id: "prairie", label: "Prairie (borde)" },
  { id: "top", label: "Retícula superior" },
];

export function stylesForKind(kind) {
  return Object.entries(OPENING_STYLES)
    .filter(([, spec]) => spec.kind === kind || (kind === "door" && (spec.kind === "slider")))
    .map(([id, spec]) => ({ id, ...spec }));
}

export function openingStyle(id) {
  return OPENING_STYLES[id] || null;
}

/** Valid style for a kind (falls back to the default style of that kind). */
export function coerceStyle(kind, style) {
  const spec = OPENING_STYLES[style];
  if (spec && spec.kind === kind) return style;
  return DEFAULT_STYLE_BY_KIND[kind] || "entry-panel";
}

export function defaultOpeningColor(kind) {
  return kind === "window" ? "#f4f3ee" : kind === "garage" ? "#e0d3b6" : kind === "slider" ? "#f1efe9" : "#a52a2a";
}

export function normalizeOpeningLook(opening = {}, kind = "door") {
  const style = coerceStyle(kind, opening.style);
  const grid = WINDOW_GRIDS.some((item) => item.id === opening.grid) && kind === "window" ? opening.grid : "none";
  return {
    style,
    color: normalizeHex(opening.color, "") || defaultOpeningColor(kind),
    grid,
  };
}

/** Human label for a style id. */
export function openingStyleLabel(id) {
  return OPENING_STYLES[id]?.label || id;
}

// ───────── assist (AI) vocabulary ─────────

const COLOR_WORDS = [
  ["blanc", "#f3f1ea"],
  ["crema", "#e6d9bd"],
  ["beige", "#d7c4a0"],
  ["arena", "#d7c4a0"],
  ["amarill", "#e8d58a"],
  ["gris claro", "#c9ced3"],
  ["gris oscuro", "#4b5058"],
  ["carb", "#4b5058"],
  ["gris", "#9aa1a8"],
  ["celeste", "#9bb8d3"],
  ["azul marino", "#2f4660"],
  ["azul oscuro", "#2f4660"],
  ["azul", "#4f7396"],
  ["verde oscuro", "#3f5b46"],
  ["verde", "#8fa58a"],
  ["terracota", "#b5653f"],
  ["naranja", "#c9792f"],
  ["roj", "#a52a2a"],
  ["caf", "#6b4e3a"],
  ["marr", "#6b4e3a"],
  ["negr", "#25282b"],
  ["madera", "#9a6a3d"],
];

/** Spanish color word → hex (first match wins; specific phrases listed first). */
export function colorFromWord(word = "") {
  const text = String(word || "").toLowerCase();
  const hit = COLOR_WORDS.find(([key]) => text.includes(key));
  return hit ? hit[1] : "";
}

/** Roof/siding palettes want slightly darker tones for the same color word. */
export function roofColorFromWord(word = "") {
  const text = String(word || "").toLowerCase();
  const table = [
    ["negr", "#2b2b2d"],
    ["gris oscuro", "#4a4b4f"],
    ["carb", "#4a4b4f"],
    ["gris", "#6c7076"],
    ["caf", "#5a4333"],
    ["marr", "#5a4333"],
    ["verd", "#3d5a45"],
    ["azul", "#4f6272"],
    ["roj", "#7a3a30"],
    ["terracota", "#b5573a"],
    ["blanc", "#e9ebec"],
  ];
  const hit = table.find(([key]) => text.includes(key));
  return hit ? hit[1] : "";
}

export function sidingTypeFromWord(text = "") {
  const t = String(text || "").toLowerCase();
  if (/ladrillo|brick/.test(t)) return "brick";
  if (/piedra|stone/.test(t)) return "stone";
  if (/estuco|stucco/.test(t)) return "stucco";
  if (/batten|tabl[oó]n|board/.test(t)) return "board-batten";
  if (/shake|shingle|teja de madera/.test(t)) return "shake";
  if (/fibro|fiber/.test(t)) return "fiber-cement";
  if (/dutch/.test(t)) return "dutch-lap";
  if (/clapboard/.test(t)) return "clapboard";
  if (/vinil|vinyl|siding|lap/.test(t)) return "vinyl-lap";
  return "";
}

export function roofMaterialFromWord(text = "") {
  const t = String(text || "").toLowerCase();
  if (/metal|l[aá]mina|standing/.test(t)) return "metal";
  if (/pizarra|slate/.test(t)) return "slate";
  if (/\bteja\b|tile/.test(t)) return "tile";
  if (/membran|plano|tpo|epdm/.test(t)) return "membrane";
  return "";
}
