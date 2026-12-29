/**
 * Contractor materials & plant palette for FieldBase CAD.
 * Coverage rates are field rules of thumb (with joint), not mill specs.
 */

import { buildBrandedProducts, listProductBrands, listProductColors } from "./cad-product-brands.js";

export { listProductBrands, listProductColors };

export const CAD_PRODUCT_CATEGORIES = [
  { id: "decks", label: "Decks" },
  { id: "brick", label: "Brick & masonry" },
  { id: "pavers", label: "Pavers" },
  { id: "stone", label: "Natural stone" },
  { id: "aggregate", label: "Base & rock" },
  { id: "turf", label: "Turf" },
  { id: "mulch", label: "Mulch & soil" },
  { id: "edging", label: "Edging" },
  { id: "walls", label: "Walls" },
  { id: "trees", label: "Trees" },
  { id: "shrubs", label: "Shrubs" },
  { id: "perennials", label: "Perennials" },
  { id: "groundcover", label: "Groundcover" },
  { id: "lighting", label: "Lighting" },
  { id: "irrigation", label: "Irrigation" },
  { id: "features", label: "Site features" },
];

function product(id, name, category, kind, extra = {}) {
  const layerByCategory = {
    decks: "layer-hardscape",
    brick: "layer-hardscape",
    pavers: "layer-hardscape",
    stone: "layer-hardscape",
    aggregate: "layer-hardscape",
    turf: "layer-hardscape",
    mulch: "layer-hardscape",
    edging: "layer-hardscape",
    walls: "layer-walls",
    trees: "layer-plants",
    shrubs: "layer-plants",
    perennials: "layer-plants",
    groundcover: "layer-plants",
    lighting: "layer-lighting",
    irrigation: "layer-plants",
    features: "layer-site",
  };
  const colorByCategory = {
    decks: "#c48a54",
    brick: "#c2410c",
    pavers: "#2dd4bf",
    stone: "#94a3b8",
    aggregate: "#a8a29e",
    turf: "#22c55e",
    mulch: "#78350f",
    edging: "#f59e0b",
    walls: "#fb7185",
    trees: "#16a34a",
    shrubs: "#4ade80",
    perennials: "#86efac",
    groundcover: "#65a30d",
    lighting: "#fde047",
    irrigation: "#38bdf8",
    features: "#e2e8f0",
  };
  return {
    id: `cad-${id}`,
    name,
    category,
    kind,
    unit: extra.unit || (kind === "point" ? "ea" : kind === "linear" ? "lf" : "sq_ft"),
    pcsPerSqFt: extra.pcsPerSqFt || 0,
    depthIn: extra.depthIn || 0,
    radiusIn: extra.radiusIn || (kind === "point" ? 18 : 0),
    thicknessIn: extra.thicknessIn || 0,
    wastePct: extra.wastePct ?? (kind === "point" ? 0 : 10),
    layerId: extra.layerId || layerByCategory[category] || "layer-hardscape",
    symbol: extra.symbol || (kind === "point" ? category : kind),
    color: extra.color || colorByCategory[category] || "#2dd4bf",
    brand: extra.brand || "",
    series: extra.series || "",
    material: extra.material || "",
    colorName: extra.colorName || "",
    pattern: extra.pattern || (category === "decks" ? "deck-boards" : ""),
    boardWidthIn: extra.boardWidthIn || 0,
    source: extra.source || "library",
  };
}

const GENERIC_PRODUCTS = [
  product("deck-pt", "Pressure-treated deck boards", "decks", "area", { boardWidthIn: 5.5, wastePct: 10, color: "#b8935a", material: "wood" }),
  product("deck-cedar", "Cedar deck boards", "decks", "area", { boardWidthIn: 5.5, wastePct: 10, color: "#c47a4a", material: "wood" }),
  product("deck-composite", "Composite deck boards", "decks", "area", { boardWidthIn: 5.5, wastePct: 8, color: "#8a7560", material: "composite" }),
  product("deck-pvc", "PVC deck boards", "decks", "area", { boardWidthIn: 5.5, wastePct: 8, color: "#a89c8c", material: "pvc" }),
  product("brick-modular-clay", "Modular clay brick", "brick", "area", { pcsPerSqFt: 6.75 }),
  product("brick-used", "Used / reclaimed brick", "brick", "area", { pcsPerSqFt: 6.5 }),
  product("brick-engineer", "Engineer brick", "brick", "area", { pcsPerSqFt: 5.5 }),
  product("brick-king", "King brick", "brick", "area", { pcsPerSqFt: 4.5 }),
  product("brick-queen", "Queen brick", "brick", "area", { pcsPerSqFt: 5.2 }),
  product("brick-norman", "Norman brick", "brick", "area", { pcsPerSqFt: 4.8 }),
  product("brick-utility", "Utility brick", "brick", "area", { pcsPerSqFt: 3.0 }),
  product("brick-thin-veneer", "Thin brick veneer", "brick", "area", { pcsPerSqFt: 6.75 }),
  product("brick-fire", "Fire brick", "brick", "area", { pcsPerSqFt: 6.0 }),
  product("brick-paver-4x8", "Clay brick paver 4×8", "brick", "area", { pcsPerSqFt: 4.5 }),
  product("brick-paver-8x8", "Clay brick paver 8×8", "brick", "area", { pcsPerSqFt: 2.25 }),
  product("cmu-8x8x16", "CMU 8×8×16", "brick", "area", { pcsPerSqFt: 1.125 }),
  product("cmu-splitface", "Split-face CMU", "brick", "area", { pcsPerSqFt: 1.125 }),
  product("belgian-block", "Belgian block", "brick", "area", { pcsPerSqFt: 1.5 }),
  product("cobblestone", "Cobblestone", "brick", "area", { pcsPerSqFt: 2.2 }),

  product("paver-holland-6x9", "Holland paver 6×9", "pavers", "area", { pcsPerSqFt: 2.67 }),
  product("paver-6x6", "Concrete paver 6×6", "pavers", "area", { pcsPerSqFt: 4.0 }),
  product("paver-12x12", "Concrete paver 12×12", "pavers", "area", { pcsPerSqFt: 1.0 }),
  product("paver-plaza-12x12", "Plaza paver 12×12", "pavers", "area", { pcsPerSqFt: 1.0 }),
  product("paver-16x16", "Concrete paver 16×16", "pavers", "area", { pcsPerSqFt: 0.56 }),
  product("paver-permeable", "Permeable paver", "pavers", "area", { pcsPerSqFt: 2.0 }),
  product("paver-porcelain-24", "Porcelain paver 24×24", "pavers", "area", { pcsPerSqFt: 0.25 }),
  product("paver-turfstone", "Turfstone / grass paver", "pavers", "area", { pcsPerSqFt: 0.5 }),
  product("paver-circle-kit", "Circle kit paver", "pavers", "area", { pcsPerSqFt: 2.4 }),
  product("paver-bullnose", "Bullnose coping", "pavers", "linear", { unit: "lf" }),
  product("paver-soldier", "Soldier-course paver", "pavers", "linear", { unit: "lf", pcsPerSqFt: 0 }),

  product("flagstone-irregular", "Irregular flagstone", "stone", "area", { pcsPerSqFt: 1, wastePct: 15 }),
  product("bluestone-12x24", "Bluestone 12×24 thermal", "stone", "area", { pcsPerSqFt: 0.5 }),
  product("limestone-flag", "Limestone flagging", "stone", "area", { pcsPerSqFt: 0.7 }),
  product("sandstone-flag", "Sandstone flagging", "stone", "area", { pcsPerSqFt: 0.7 }),
  product("granite-sett", "Granite sett", "stone", "area", { pcsPerSqFt: 2.5 }),
  product("fieldstone", "Fieldstone", "stone", "area", { wastePct: 18 }),
  product("slate-flag", "Slate flagging", "stone", "area", { pcsPerSqFt: 0.8 }),
  product("stepping-stone", "Stepping stone 18 in", "stone", "point", { radiusIn: 9, symbol: "stone" }),

  product("base-class5", "Class 5 / road base", "aggregate", "area", { depthIn: 6, wastePct: 15 }),
  product("base-ca6", "CA-6 crushed stone", "aggregate", "area", { depthIn: 6, wastePct: 15 }),
  product("limestone-34", "Crushed limestone ¾ in", "aggregate", "area", { depthIn: 4 }),
  product("setting-sand", "Setting bed sand", "aggregate", "area", { depthIn: 1 }),
  product("screenings", "Stone screenings", "aggregate", "area", { depthIn: 1 }),
  product("pea-gravel", "Pea gravel", "aggregate", "area", { depthIn: 3 }),
  product("river-rock-1-3", "River rock 1–3 in", "aggregate", "area", { depthIn: 3 }),
  product("river-rock-3-6", "River rock 3–6 in", "aggregate", "area", { depthIn: 4 }),
  product("dg", "Decomposed granite", "aggregate", "area", { depthIn: 3 }),
  product("rip-rap", "Rip rap", "aggregate", "area", { depthIn: 12, wastePct: 20 }),

  product("sod-kbg", "Kentucky bluegrass sod", "turf", "area", { wastePct: 5 }),
  product("sod-fescue", "Tall fescue sod", "turf", "area", { wastePct: 5 }),
  product("sod-zoysia", "Zoysia sod", "turf", "area", { wastePct: 5 }),
  product("seed-mix", "Lawn seed mix", "turf", "area", { wastePct: 8 }),
  product("artificial-turf", "Artificial turf", "turf", "area", { wastePct: 8 }),

  product("mulch-hardwood-3", "Hardwood mulch 3 in", "mulch", "area", { depthIn: 3, wastePct: 12 }),
  product("mulch-dyed-brown", "Dyed brown mulch 3 in", "mulch", "area", { depthIn: 3, wastePct: 12 }),
  product("mulch-cedar", "Cedar mulch 3 in", "mulch", "area", { depthIn: 3 }),
  product("pine-straw", "Pine straw", "mulch", "area", { wastePct: 10 }),
  product("compost", "Compost 2 in", "mulch", "area", { depthIn: 2 }),
  product("topsoil", "Topsoil 4 in", "mulch", "area", { depthIn: 4, wastePct: 15 }),
  product("playground-chips", "Playground chips", "mulch", "area", { depthIn: 8 }),
  product("rubber-mulch", "Rubber mulch", "mulch", "area", { depthIn: 3 }),

  product("edging-steel", "Steel landscape edging", "edging", "linear"),
  product("edging-aluminum", "Aluminum edging", "edging", "linear"),
  product("edging-plastic", "Plastic edging", "edging", "linear"),
  product("edging-brick-soldier", "Brick soldier-course edge", "edging", "linear"),
  product("edging-stone", "Natural stone edge", "edging", "linear"),

  product("srw-block", "Segmental retaining wall block", "walls", "linear", { thicknessIn: 12 }),
  product("limestone-wall", "Limestone garden wall", "walls", "linear", { thicknessIn: 16 }),
  product("timber-6x6", "Timber 6×6 wall", "walls", "linear", { thicknessIn: 6 }),
  product("boulder-wall", "Boulder retaining wall", "walls", "linear", { thicknessIn: 24 }),
  product("wall-cap", "Wall cap unit", "walls", "linear"),

  product("tree-maple-2", "Maple 2 in caliper", "trees", "point", { radiusIn: 48, symbol: "tree" }),
  product("tree-oak-2", "Oak 2 in caliper", "trees", "point", { radiusIn: 54, symbol: "tree" }),
  product("tree-birch", "River birch", "trees", "point", { radiusIn: 42, symbol: "tree" }),
  product("tree-crabapple", "Crabapple", "trees", "point", { radiusIn: 36, symbol: "tree" }),
  product("tree-serviceberry", "Serviceberry", "trees", "point", { radiusIn: 30, symbol: "tree" }),
  product("tree-spruce-6", "Spruce 6 ft", "trees", "point", { radiusIn: 30, symbol: "conifer" }),
  product("tree-pine-6", "Pine 6 ft", "trees", "point", { radiusIn: 30, symbol: "conifer" }),
  product("tree-arborvitae-5", "Arborvitae 5 ft", "trees", "point", { radiusIn: 18, symbol: "conifer" }),
  product("tree-cherry", "Ornamental cherry", "trees", "point", { radiusIn: 36, symbol: "tree" }),
  product("tree-locust", "Honey locust", "trees", "point", { radiusIn: 48, symbol: "tree" }),
  product("tree-linden", "Linden", "trees", "point", { radiusIn: 48, symbol: "tree" }),
  product("tree-redbud", "Redbud", "trees", "point", { radiusIn: 30, symbol: "tree" }),
  product("tree-magnolia", "Magnolia", "trees", "point", { radiusIn: 36, symbol: "tree" }),
  product("tree-pear", "Ornamental pear", "trees", "point", { radiusIn: 30, symbol: "tree" }),

  product("shrub-boxwood", "Boxwood", "shrubs", "point", { radiusIn: 14, symbol: "shrub" }),
  product("shrub-hydrangea", "Hydrangea", "shrubs", "point", { radiusIn: 18, symbol: "shrub" }),
  product("shrub-spirea", "Spirea", "shrubs", "point", { radiusIn: 16, symbol: "shrub" }),
  product("shrub-juniper", "Juniper shrub", "shrubs", "point", { radiusIn: 16, symbol: "shrub" }),
  product("shrub-yew", "Yew", "shrubs", "point", { radiusIn: 18, symbol: "shrub" }),
  product("shrub-lilac", "Lilac", "shrubs", "point", { radiusIn: 24, symbol: "shrub" }),
  product("shrub-rose", "Shrub rose", "shrubs", "point", { radiusIn: 14, symbol: "shrub" }),
  product("shrub-azalea", "Azalea", "shrubs", "point", { radiusIn: 12, symbol: "shrub" }),
  product("shrub-rhodo", "Rhododendron", "shrubs", "point", { radiusIn: 20, symbol: "shrub" }),
  product("shrub-viburnum", "Viburnum", "shrubs", "point", { radiusIn: 22, symbol: "shrub" }),
  product("shrub-ninebark", "Ninebark", "shrubs", "point", { radiusIn: 20, symbol: "shrub" }),
  product("shrub-dogwood", "Red twig dogwood", "shrubs", "point", { radiusIn: 20, symbol: "shrub" }),

  product("per-hosta", "Hosta", "perennials", "point", { radiusIn: 10, symbol: "plant" }),
  product("per-daylily", "Daylily", "perennials", "point", { radiusIn: 10, symbol: "plant" }),
  product("per-rudbeckia", "Black-eyed Susan", "perennials", "point", { radiusIn: 10, symbol: "plant" }),
  product("per-coneflower", "Coneflower", "perennials", "point", { radiusIn: 10, symbol: "plant" }),
  product("per-karl", "Karl Foerster grass", "perennials", "point", { radiusIn: 12, symbol: "plant" }),
  product("per-catmint", "Catmint", "perennials", "point", { radiusIn: 10, symbol: "plant" }),
  product("per-salvia", "Salvia", "perennials", "point", { radiusIn: 10, symbol: "plant" }),
  product("per-sedum", "Sedum", "perennials", "point", { radiusIn: 8, symbol: "plant" }),
  product("per-lavender", "Lavender", "perennials", "point", { radiusIn: 10, symbol: "plant" }),

  product("gc-pachysandra", "Pachysandra", "groundcover", "area", { pcsPerSqFt: 1.0 }),
  product("gc-vinca", "Vinca / periwinkle", "groundcover", "area", { pcsPerSqFt: 1.0 }),
  product("gc-jenny", "Creeping Jenny", "groundcover", "area", { pcsPerSqFt: 1.5 }),
  product("gc-juniper", "Juniper groundcover", "groundcover", "area", { pcsPerSqFt: 0.25 }),
  product("gc-thyme", "Creeping thyme", "groundcover", "area", { pcsPerSqFt: 1.2 }),

  product("light-path", "Path light", "lighting", "point", { radiusIn: 8, symbol: "light" }),
  product("light-well", "Well light", "lighting", "point", { radiusIn: 6, symbol: "light" }),
  product("light-spot", "Spot / flood light", "lighting", "point", { radiusIn: 8, symbol: "light" }),
  product("light-deck", "Deck / step light", "lighting", "point", { radiusIn: 4, symbol: "light" }),
  product("light-transformer", "Lighting transformer", "lighting", "point", { radiusIn: 10, symbol: "box" }),

  product("irr-spray", "Spray head", "irrigation", "point", { radiusIn: 6, symbol: "spray" }),
  product("irr-rotor", "Rotor head", "irrigation", "point", { radiusIn: 8, symbol: "spray" }),
  product("irr-drip", "Drip emitter", "irrigation", "point", { radiusIn: 3, symbol: "spray" }),
  product("irr-valve", "Valve box", "irrigation", "point", { radiusIn: 8, symbol: "box" }),
  product("irr-line", "Irrigation lateral", "irrigation", "linear", { layerId: "layer-plants" }),

  product("feat-firepit", "Fire pit kit", "features", "point", { radiusIn: 24, symbol: "fire" }),
  product("feat-fountain", "Fountain", "features", "point", { radiusIn: 18, symbol: "feature" }),
  product("feat-boulder", "Specimen boulder", "features", "point", { radiusIn: 16, symbol: "stone" }),
  product("feat-pot", "Planter pot", "features", "point", { radiusIn: 10, symbol: "plant" }),
  product("feat-bench", "Garden bench", "features", "point", { radiusIn: 18, symbol: "box" }),
  product("feat-fence", "Fence panel", "features", "linear"),
];

export const CAD_PRODUCTS = [...GENERIC_PRODUCTS, ...buildBrandedProducts(product)];

const BY_ID = new Map(CAD_PRODUCTS.map((item) => [item.id, item]));

export function getCadProduct(id) {
  return BY_ID.get(String(id || "")) || null;
}

export function productSnapshot(product) {
  if (!product) return {};
  return {
    productId: product.id,
    productName: product.name,
    productKind: product.kind,
    pcsPerSqFt: product.pcsPerSqFt || 0,
    depthIn: product.depthIn || 0,
    wastePct: product.wastePct || 0,
    symbol: product.symbol,
    color: product.color,
    brand: product.brand || "",
    series: product.series || "",
    material: product.material || "",
    colorName: product.colorName || "",
    pattern: product.pattern || "",
    boardWidthIn: product.boardWidthIn || 0,
  };
}

export function toolForProduct(product) {
  if (!product) return "select";
  if (product.kind === "point") return "stamp";
  if (product.kind === "linear") return product.category === "walls" ? "wall" : "line";
  return "rect";
}

export function cubicYardsFromArea(areaSqFt, depthIn) {
  if (!(areaSqFt > 0) || !(depthIn > 0)) return 0;
  return (areaSqFt * depthIn) / 324;
}

export function productTakeoffLines(shape = {}, { areaSqIn = 0, lengthIn = 0, unitSystem = "imperial" } = {}) {
  const product = getCadProduct(shape.productId) || {
    id: shape.productId,
    name: shape.productName || shape.label,
    kind: shape.productKind,
    pcsPerSqFt: Number(shape.pcsPerSqFt || 0),
    depthIn: Number(shape.depthIn || 0),
    wastePct: Number(shape.wastePct || 0),
    unit: shape.takeoffUnit,
  };
  if (!shape.productId && !shape.productName) return [];

  const waste = 1 + Number(product.wastePct || 0) / 100;
  const lines = [];
  const name = product.name || shape.label || "Material";
  const areaSqFt = unitSystem === "metric" ? areaSqIn / 1_000_000 : areaSqIn / 144;
  const length = unitSystem === "metric" ? lengthIn / 1000 : lengthIn / 12;
  const kind = product.kind || shape.productKind || shape.type;

  if (kind === "point" || shape.type === "block") {
    lines.push({
      label: name,
      qty: 1,
      unit: "ea",
      productId: product.id || shape.productId,
      sourceShapeIds: [shape.id],
    });
    return lines;
  }

  if (kind === "linear" || shape.type === "line" || shape.type === "wall") {
    lines.push({
      label: name,
      qty: Number((length * waste).toFixed(4)),
      unit: unitSystem === "metric" ? "m" : "lf",
      productId: product.id || shape.productId,
      sourceShapeIds: [shape.id],
    });
    return lines;
  }

  lines.push({
    label: name,
    qty: Number(areaSqFt.toFixed(4)),
    unit: unitSystem === "metric" ? "m2" : "sq_ft",
    productId: product.id || shape.productId,
    sourceShapeIds: [shape.id],
  });
  const pcs = Number(product.pcsPerSqFt || shape.pcsPerSqFt || 0);
  if (pcs > 0) {
    lines.push({
      label: `${name} (pcs + waste)`,
      qty: Number((areaSqFt * pcs * waste).toFixed(4)),
      unit: "ea",
      productId: product.id || shape.productId,
      sourceShapeIds: [shape.id],
    });
  }
  const boardWidth = Number(product.boardWidthIn || shape.boardWidthIn || 0);
  if (boardWidth > 0) {
    const lf = areaSqFt / (boardWidth / 12);
    lines.push({
      label: `${name} (boards + waste)`,
      qty: Number((lf * waste).toFixed(4)),
      unit: unitSystem === "metric" ? "m" : "lf",
      productId: product.id || shape.productId,
      sourceShapeIds: [shape.id],
    });
  }
  const depth = Number(product.depthIn || shape.depthIn || 0);
  if (depth > 0) {
    lines.push({
      label: `${name} (${depth} in)`,
      qty: Number((cubicYardsFromArea(areaSqFt, depth) * waste).toFixed(4)),
      unit: "cy",
      productId: product.id || shape.productId,
      sourceShapeIds: [shape.id],
    });
  }
  return lines;
}

const PLACEABLE =
  /\b(brick|paver|stone|mulch|sod|turf|gravel|rock|tree|shrub|plant|bush|edging|retaining|wall|light|irrigation|soil|compost|flagstone|cobble|cmu|block|deck|trex|unilock|wood|composite)\b/i;

export function mapCatalogServiceToCadProduct(row = {}) {
  const name = String(row.name || "").trim();
  if (!name || !PLACEABLE.test(`${name} ${row.category || ""} ${row.description || ""}`)) {
    return null;
  }
  const unit = String(row.unit || "").toLowerCase();
  let kind = "area";
  if (/ea|each|plant|tree/.test(unit) || /tree|shrub|plant|light/.test(name)) kind = "point";
  else if (/lf|lin|foot|m$/.test(unit) || /edg|wall|fence/.test(name)) kind = "linear";
  let category = "features";
  if (/brick|cmu|mason/.test(name)) category = "brick";
  else if (/paver/.test(name)) category = "pavers";
  else if (/stone|flag|boulder/.test(name)) category = "stone";
  else if (/gravel|rock|base|sand/.test(name)) category = "aggregate";
  else if (/sod|turf|seed/.test(name)) category = "turf";
  else if (/mulch|soil|compost/.test(name)) category = "mulch";
  else if (/tree/.test(name)) category = "trees";
  else if (/shrub|bush/.test(name)) category = "shrubs";
  else if (/plant|perennial/.test(name)) category = "perennials";
  else if (/light/.test(name)) category = "lighting";
  else if (/irrig/.test(name)) category = "irrigation";
  else if (/wall/.test(name)) category = "walls";
  else if (/deck|trex|timbertech|fiberon/.test(name)) category = "decks";
  return {
    id: `tenant-${row.id || row._id}`,
    name,
    category,
    kind,
    unit: kind === "point" ? "ea" : kind === "linear" ? "lf" : "sq_ft",
    pcsPerSqFt: 0,
    depthIn: /mulch/.test(name) ? 3 : 0,
    radiusIn: kind === "point" ? 18 : 0,
    wastePct: kind === "point" ? 0 : 10,
    layerId: kind === "point" ? "layer-plants" : "layer-hardscape",
    symbol: kind === "point" ? (/tree/.test(name) ? "tree" : "plant") : kind,
    color: "#7dd3c7",
    source: "tenant",
    catalogId: row.id || row._id,
  };
}

export function mergeCadProducts(tenantRows = []) {
  const extras = tenantRows.map(mapCatalogServiceToCadProduct).filter(Boolean);
  return [...CAD_PRODUCTS, ...extras];
}
