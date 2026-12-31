/**
 * Overhead, profit/markup, and job-site visual rules for trade calculators.
 */

import { OPTION_LINE_KINDS } from "./trade-estimate-options.js";

export const DEFAULT_OVERHEAD_PCT = 12;
export const DEFAULT_PROFIT_PCT = 18;

export const PRICING_INPUT_FIELDS = [
  { key: "overheadPct", label: "Overhead (%)", type: "number", min: 0, max: 100, step: 0.5 },
  { key: "profitPct", label: "Profit / markup (%)", type: "number", min: 0, max: 100, step: 0.5 },
];

export const INDOOR_TRADE_KEYS = new Set([
  "drywall",
  "cleaning",
  "electrical",
  "hvac",
  "handyman",
  "painting",
  "plumbing",
  "remodeling",
  "flooring",
  "tile",
  "carpet_cleaning",
  "appliance_repair",
  "carpentry",
  "locksmith",
  "elevator_maintenance",
  "concierge",
  "restoration",
  "junk_removal",
  "property_maintenance",
  "pest_control",
  "dog_walking",
]);

export const OUTDOOR_TRADE_KEYS = new Set([
  "concrete",
  "landscaping_hardscaping",
  "roofing",
  "tree_care",
  "lawn_care",
  "chimney",
  "demolition",
  "excavation",
  "fencing",
  "garage_door",
  "irrigation",
  "paving",
  "pool_spa",
  "pressure_washing",
  "snow_removal",
  "well_services",
  "window_cleaning",
  "general",
  "semi_hauling",
]);

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function toCents(n) {
  return Math.round(Number(n) * 100);
}

function fromCents(cents) {
  return Number(cents) / 100;
}

function num(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clampPct(value, fallback) {
  const n = num(value, fallback);
  return Math.min(100, Math.max(0, n));
}

export function isOverheadOrProfitLine(row = {}) {
  const id = String(row.id || "").toLowerCase();
  if (id === "overhead" || id === "profit-markup") return true;
  const name = String(row.name || row.description || row.label || "").trim();
  if (/^overhead(\s*\(\s*\d+(\.\d+)?\s*%\s*\))?$/i.test(name)) return true;
  if (/^profit\s*\/\s*markup(\s*\(\s*\d+(\.\d+)?\s*%\s*\))?$/i.test(name)) return true;
  return false;
}

export function isDiscountLine(row = {}) {
  return String(row.id || "").toLowerCase() === "discount";
}

export function lineItemAmount(row = {}) {
  const qty = num(row.qty ?? row.quantity, 1) || 1;
  if (row.price !== undefined && row.price !== null && row.price !== "") {
    const price = Number(row.price);
    if (Number.isFinite(price)) return round2(price);
  }
  if (row.amount !== undefined && row.amount !== null && row.amount !== "") {
    const amount = Number(row.amount);
    if (Number.isFinite(amount)) return round2(amount);
  }
  const unit = num(row.unitPrice ?? row.price, 0);
  return round2(qty * unit);
}

export function isLaborService(row = {}) {
  const id = String(row.id || "").toLowerCase();
  const name = String(row.name || "").toLowerCase();
  return (
    id === "overhead" ||
    id === "profit-markup" ||
    id.startsWith("labor") ||
    id.includes("labor") ||
    name.startsWith("labor") ||
    name.includes("labor —") ||
    name.includes("visit time") ||
    name.includes("wait time")
  );
}

const MATERIAL_LINE_IDS = new Set([
  "mat",
  "concrete-ready-mix",
  "concrete-gravel-base",
  "concrete-forms",
  "rebar-grid",
  "wire-mesh",
  "concrete-vapor",
  "concrete-expansion",
  "concrete-cure",
  "drywall-sheets",
  "joint-compound",
  "drywall-tape",
  "drywall-screws",
  "drywall-mr-sheets",
  "drywall-corner-bead",
  "sod",
  "mulch",
  "pavers",
  "landscape-fabric",
  "plants",
  "landscape-lighting",
  "topsoil",
  "bed-edging",
  "landscape-drain",
  "cleaning-supplies",
  "protection",
  "romex-wire",
  "devices",
  "breakers",
  "device-boxes",
  "gfci-afci",
  "detectors",
  "conduit",
  "panel-upgrade",
  "hvac-unit",
  "refrigerant",
  "thermostat",
  "hvac-pad",
  "hvac-condensate",
  "hvac-disconnect",
  "hvac-filters",
  "hvac-lineset",
  "hardware-kit",
  "lumber-allowance",
  "handyman-patch",
  "handyman-caulk",
  "handyman-door-hw",
  "primer",
  "finish-paint",
  "prep-kit",
  "paint-caulk",
  "paint-exterior",
  "pipe",
  "fittings-kit",
  "fixtures",
  "drain-pipe",
  "shutoffs",
  "traps",
  "water-heater",
  "shingles",
  "underlayment",
  "drip-edge",
  "ridge-cap",
  "ice-water",
  "flashing",
  "roof-nails",
  "tree-cable",
  "cabinets",
  "countertops",
  "flooring",
  "remodel-backsplash",
  "remodel-trim",
  "remodel-protection",
  "lawn-fert",
  "lawn-seed",
  "appliance-parts",
  "appliance-seals",
  "appliance-belts",
  "appliance-drain-pump",
  "carpentry-lumber",
  "carpentry-trim",
  "carpentry-doors",
  "carpentry-hardware",
  "carpentry-fasteners",
  "carpentry-blocking",
  "carpentry-sheathing",
  "carpentry-crown",
  "carpentry-adhesive",
  "chimney-cap",
  "chimney-liner",
  "chimney-flashing",
  "chimney-damper",
  "demo-dust",
  "demo-blades",
  "dog-bags",
  "elevator-parts",
  "elevator-rollers",
  "elevator-lamps",
  "excavation-fill",
  "excavation-fabric",
  "excavation-gravel",
  "fence-panels",
  "fence-posts",
  "fence-concrete",
  "fence-rails",
  "fence-hinges",
  "fence-latch",
  "fence-gates",
  "flooring-material",
  "flooring-underlayment",
  "flooring-moisture",
  "flooring-shoe",
  "flooring-adhesive",
  "flooring-transitions",
  "garage-rollers",
  "garage-seal",
  "garage-springs",
  "garage-opener",
  "garage-cables",
  "garage-photo-eyes",
  "garage-remotes",
  "irrigation-heads",
  "irrigation-valves",
  "irrigation-pipe",
  "irrigation-controller",
  "irrigation-fittings",
  "irrigation-wire",
  "irrigation-rain",
  "irrigation-backflow",
  "locksmith-hardware",
  "locksmith-keys",
  "locksmith-deadbolt",
  "paving-base",
  "paving-asphalt",
  "paving-tack",
  "paving-edge",
  "pest-bait",
  "pest-glue",
  "pool-chemicals",
  "pool-filter",
  "pool-salt-cell",
  "pool-shock",
  "wash-detergent",
  "maint-supplies",
  "maint-filters",
  "maint-bulbs",
  "maint-batteries",
  "maint-weatherstrip",
  "maint-caulk",
  "resto-containment",
  "resto-ppe",
  "snow-salt",
  "snow-sand",
  "tile-material",
  "tile-backer",
  "tile-thinset",
  "tile-grout",
  "tile-spacers",
  "tile-sealant",
  "tile-trim",
  "well-pump",
  "well-tank",
  "well-drop-pipe",
  "well-pitless",
  "well-splice",
  "well-switch",
  "well-check",
]);

const SERVICE_LINE_IDS = new Set([
  "tree-service",
  "tree-prune",
  "chip-haul",
  "stump-grind",
  "irrigation",
  "lawn-maintenance",
  "lawn-mow",
  "lawn-edge",
  "lawn-aeration",
  "lawn-weed",
  "lawn-leaves",
  "dump-fees",
  "hauling",
  "junk-appliances",
  "junk-mattress",
  "junk-stairs",
  "junk-donation-sort",
  "cleaning-oven",
  "cleaning-fridge",
  "cleaning-interior-glass",
  "permits",
  "dumpster",
  "temp-toilet",
  "temp-power",
  "scaffold",
  "dump-fees-gc",
  "concrete-pump",
  "drywall-texture",
  "handyman-trip",
  "paint-trim",
  "paint-doors",
  "drain-camera",
  "roof-dumpster",
  "demo-disposal",
  "remodel-dumpster",
  "appliance-trip",
  "appliance-diagnostic",
  "appliance-haul",
  "carpet-extract",
  "carpet-stairs",
  "carpet-furniture",
  "carpet-deodorizer",
  "carpet-pet",
  "carpet-protector",
  "chimney-sweep",
  "chimney-inspect",
  "chimney-crown",
  "demo-dumpster",
  "demo-dump-fees",
  "demo-temp-fence",
  "dog-walks",
  "dog-extra",
  "dog-keys",
  "dog-feed",
  "elevator-pm",
  "elevator-callback",
  "elevator-oil",
  "excavation-haul",
  "excavation-machine",
  "excavation-dewater",
  "excavation-compact",
  "flooring-prep",
  "concierge-errands",
  "concierge-mileage",
  "concierge-grocery",
  "locksmith-trip",
  "locksmith-rekey",
  "locksmith-lockout",
  "locksmith-after-hours",
  "paving-mill",
  "paving-seal",
  "pest-treatment",
  "pest-rodent",
  "pest-wasp",
  "pest-monitor",
  "pool-visit",
  "pool-cover",
  "pool-spa-visit",
  "wash-house",
  "wash-flatwork",
  "wash-deck",
  "wash-fence",
  "wash-plants",
  "resto-airmovers",
  "resto-dehu",
  "resto-antimicrobial",
  "resto-tearout",
  "resto-moisture-map",
  "snow-plow",
  "snow-walks",
  "snow-haul",
  "snow-after-hours",
  "well-chlorinate",
  "window-panes",
  "window-screens",
  "window-tracks",
  "window-hard-water",
  "window-skylight",
  "semi-haul-loads",
  "semi-haul-loaded-miles",
  "semi-haul-empty-miles",
  "semi-haul-dump",
  "semi-haul-mobilization",
  "semi-haul-night",
  "semi-haul-fuel",
  "semi-haul-permits",
  "semi-haul-overweight",
  "ductwork",
  "concrete-saw-cut",
  "cleaning-general",
  "cleaning-bathrooms",
  "cleaning-bedrooms",
  "gc-build-out",
  "gc-management",
  "junk-by-yard",
  "carpet-rooms",
  "demo-tear-out",
  "demo-haul",
  "excavation-dig",
  "garage-call",
  "concierge-visits",
  "concierge-after-hours",
  "pest-perimeter",
  "maint-visit",
  "resto-extraction",
]);

const MATERIAL_NAME_RE =
  /\b(materials?|supplies?|shingles?|underlayment|lumber|paint|primer|pipe|wire|gravel|mulch|asphalt|tile|grout|concrete|rebar|mesh|fixtures?|cabinets?|chemicals?|salt|detergent|filters?|fasteners?|hardware|panels?|posts?|pumps?|tanks?|refrigerant|sheets?|sod|pavers?|plants?)\b/i;

const SERVICE_NAME_RE =
  /\b(removal|prune|haul|mowing|sweep|visit|trip|diagnostic|inspection|plow|extraction|treatment|walks?|fees?|permits?|mobilization|disposal|service call|tear-?off|dumpster)\b/i;

export function lineCostKind(row = {}) {
  if (isOverheadOrProfitLine(row) || isDiscountLine(row)) return "other";
  if (isLaborService(row)) return "labor";
  const id = String(row.id || "").trim().toLowerCase();
  const optionKind = OPTION_LINE_KINDS.get(String(row.id || "").trim());
  if (optionKind) return optionKind;
  if (MATERIAL_LINE_IDS.has(id)) return "material";
  if (SERVICE_LINE_IDS.has(id) || id.startsWith("semi-haul")) return "service";
  const name = `${row.name || ""} ${row.description || ""}`;
  if (SERVICE_NAME_RE.test(name)) return "service";
  if (MATERIAL_NAME_RE.test(name)) return "material";
  return "service";
}

export function tradeUsesOutdoorVisual(tradeKey) {
  const key = String(tradeKey || "").trim();
  if (!key) return true;
  if (INDOOR_TRADE_KEYS.has(key)) return false;
  if (OUTDOOR_TRADE_KEYS.has(key)) return true;
  return true;
}

export function withPricingDefaults(defaultInputs = {}) {
  return {
    overheadPct: DEFAULT_OVERHEAD_PCT,
    profitPct: DEFAULT_PROFIT_PCT,
    ...defaultInputs,
    overheadPct:
      defaultInputs.overheadPct == null ? DEFAULT_OVERHEAD_PCT : defaultInputs.overheadPct,
    profitPct: defaultInputs.profitPct == null ? DEFAULT_PROFIT_PCT : defaultInputs.profitPct,
  };
}

function withLineAmount(row, amount) {
  const qtyRaw = num(row.qty ?? row.quantity, 1);
  const qty = qtyRaw > 0 ? qtyRaw : 1;
  const price = round2(amount);
  const unitPrice = qty ? price / qty : price;
  const next = {
    ...row,
    qty,
    unitPrice,
    price,
  };
  if (row.quantity !== undefined || row.qty === undefined) {
    next.quantity = qty;
  }
  if (row.amount !== undefined) {
    next.amount = price ? String(price) : "";
  }
  return next;
}

/**
 * Spread `extraAmount` across `lines` in proportion to each line's current
 * amount. Leftover cents go to the largest remainders so the new line
 * totals add up exactly to the previous sum plus the extra.
 */
export function spreadAmountAcrossLines(lines = [], extraAmount = 0) {
  const rows = Array.isArray(lines) ? lines : [];
  if (!rows.length) return [];

  const extraCents = toCents(extraAmount);
  const weights = rows.map((row) => Math.max(0, toCents(lineItemAmount(row))));
  const weightSum = weights.reduce((sum, cents) => sum + cents, 0);

  if (extraCents === 0) {
    return rows.map((row, index) => withLineAmount(row, fromCents(weights[index])));
  }

  if (weightSum <= 0) {
    const next = rows.map((row) => withLineAmount(row, 0));
    next[0] = withLineAmount(rows[0], fromCents(extraCents));
    return next;
  }

  const raw = weights.map((weight) => (extraCents * weight) / weightSum);
  const floors = raw.map((value) => Math.floor(value + 1e-9));
  let leftover = extraCents - floors.reduce((sum, cents) => sum + cents, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - floors[index] }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);

  const allocated = [...floors];
  for (let i = 0; leftover > 0 && i < order.length; i += 1) {
    allocated[order[i].index] += 1;
    leftover -= 1;
  }
  // Negative leftover is extremely unlikely; pull cents back from the
  // smallest remainders if floating-point rounding ever overshoots.
  for (let i = order.length - 1; leftover < 0 && i >= 0; i -= 1) {
    if (allocated[order[i].index] > 0) {
      allocated[order[i].index] -= 1;
      leftover += 1;
    }
  }

  return rows.map((row, index) =>
    withLineAmount(row, fromCents(weights[index] + allocated[index])),
  );
}

/**
 * Fold Overhead / Profit lines into the remaining materials and labor
 * rows. Stored document totals are not changed; only the line breakdown
 * used for display or apply is rewritten.
 */
export function foldOverheadAndProfitLines(services = []) {
  const rows = Array.isArray(services) ? services : [];
  const markupRows = [];
  const visible = [];
  const discounts = [];

  for (const row of rows) {
    if (isOverheadOrProfitLine(row)) markupRows.push(row);
    else if (isDiscountLine(row)) discounts.push(row);
    else visible.push(row);
  }

  if (!markupRows.length) return rows;

  const extra = markupRows.reduce((sum, row) => sum + lineItemAmount(row), 0);
  const baked = spreadAmountAcrossLines(visible, extra);
  return [...baked, ...discounts];
}

/**
 * Customer estimate and invoice lines. Overhead and profit stay unnamed.
 * If stored lines still use the contractor's entered rates, spread the
 * document subtotal across those lines so the customer total matches.
 */
export function customerDocumentServices(services = [], documentSubtotal) {
  const folded = foldOverheadAndProfitLines(services);
  const target = Number(documentSubtotal);
  if (!Number.isFinite(target) || target <= 0) return folded;

  const discounts = [];
  const visible = [];
  for (const row of folded) {
    if (isDiscountLine(row)) discounts.push(row);
    else visible.push(row);
  }
  const current = round2(
    folded.reduce((sum, row) => sum + lineItemAmount(row), 0),
  );
  if (Math.abs(current - target) <= 0.009 || !visible.length) return folded;
  const extra = round2(target - current);
  return [...spreadAmountAcrossLines(visible, extra), ...discounts];
}

export function customerFacingServices(result) {
  if (Array.isArray(result?.services) && result.services.some(isOverheadOrProfitLine)) {
    return foldOverheadAndProfitLines(result.services);
  }
  if (Array.isArray(result?.costServices) && result.costServices.length) {
    return result.costServices;
  }
  return foldOverheadAndProfitLines(result?.services || []);
}

export function applyOverheadAndProfit(result, inputs = {}) {
  const overheadPct = clampPct(inputs.overheadPct, DEFAULT_OVERHEAD_PCT);
  const profitPct = clampPct(inputs.profitPct, DEFAULT_PROFIT_PCT);
  const baseServices = (result?.services || []).filter(
    (row) => !isOverheadOrProfitLine(row),
  );

  let materialsTotal = 0;
  let servicesTotal = 0;
  let laborTotal = 0;
  for (const row of baseServices) {
    const price = lineItemAmount(row);
    const kind = lineCostKind(row);
    if (kind === "labor") laborTotal += price;
    else if (kind === "material") materialsTotal += price;
    else servicesTotal += price;
  }
  materialsTotal = round2(materialsTotal);
  servicesTotal = round2(servicesTotal);
  laborTotal = round2(laborTotal);
  const jobCost = round2(materialsTotal + servicesTotal + laborTotal);
  const overheadAmount = round2(jobCost * (overheadPct / 100));
  const afterOverhead = round2(jobCost + overheadAmount);
  const profitAmount = round2(afterOverhead * (profitPct / 100));
  const grandTotal = round2(afterOverhead + profitAmount);

  return {
    ...result,
    costServices: baseServices,
    services: baseServices,
    materialsTotal,
    servicesTotal,
    laborTotal,
    jobCost,
    overheadPct,
    profitPct,
    overheadAmount,
    profitAmount,
    grandTotal,
    subtotal: grandTotal,
  };
}
