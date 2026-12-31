/**
 * New-estimate table helpers: trade catalog filter, labor dedupe,
 * and overhead/profit that show only where the trade and company use them.
 */

import {
  DEFAULT_OVERHEAD_PCT,
  DEFAULT_PROFIT_PCT,
  isLaborService,
  lineCostKind,
} from "./trade-estimate-pricing.js";
import { resolveTradeProfessionKey } from "./trade-profession.js";
import {
  buildCatalogRowsForTrade,
  listTradeEstimateTemplates,
} from "./trade-estimate-templates-core.js";
import { computeOptionLines, optionDefaults } from "./trade-estimate-options.js";

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function truthyPref(value) {
  if (value === true || value === 1) return true;
  const text = String(value || "").trim().toLowerCase();
  return text === "true" || text === "1" || text === "yes" || text === "on";
}

function falsyPref(value) {
  if (value === false || value === 0) return true;
  const text = String(value || "").trim().toLowerCase();
  return text === "false" || text === "0" || text === "no" || text === "off";
}

export function catalogCategoryForTrade(tradeKey, templates = []) {
  const key = resolveTradeProfessionKey(tradeKey) || String(tradeKey || "").trim();
  const match = (Array.isArray(templates) ? templates : []).find((row) => row.key === key);
  return String(match?.catalogCategory || match?.label || "").trim();
}

export function catalogItemBelongsToTrade(item, tradeKey, templates = []) {
  const category = String(item?.category || "").trim();
  if (!category) return false;
  const wanted = catalogCategoryForTrade(tradeKey, templates);
  if (!wanted) return false;
  return category.toLowerCase() === wanted.toLowerCase();
}

export function catalogItemKind(item = {}) {
  const id = String(item.id || item._id || "");
  if (id.startsWith("job-")) return "service";
  return lineCostKind({
    id,
    name: item.name || item.description || "",
    description: item.description || "",
  });
}

export function isLaborLine(row = {}) {
  return (
    lineCostKind({
      id: row.id || "",
      name: row.description || row.label || row.name || "",
      description: row.details || row.description || "",
    }) === "labor" || isLaborService({ id: row.id, name: row.description || row.name || "" })
  );
}

export function tableHasLabor(lineItems = []) {
  return (Array.isArray(lineItems) ? lineItems : []).some(
    (row) =>
      String(row.description || row.label || "").trim() && isLaborLine(row),
  );
}

/** Visit and service trades that price a stop, not a marked-up job. */
const TRADES_WITHOUT_OVERHEAD_PROFIT = new Set([
  "cleaning",
  "carpet_cleaning",
  "dog_walking",
  "concierge",
  "junk_removal",
  "pest_control",
  "pressure_washing",
  "snow_removal",
  "lawn_care",
  "locksmith",
  "appliance_repair",
  "window_cleaning",
  "elevator_maintenance",
  "property_maintenance",
  "handyman",
]);

export function tradeUsesOverheadProfit(tradeKey) {
  const key = resolveTradeProfessionKey(tradeKey) || String(tradeKey || "").trim();
  if (!key) return true;
  return !TRADES_WITHOUT_OVERHEAD_PROFIT.has(key);
}

function prefSet(prefs, keys) {
  return keys.some((key) => prefs[key] != null && prefs[key] !== "");
}

export function companyPricingFromProfile(profile = {}, templateDefaults = {}, tradeKey = "") {
  const prefs =
    profile?.serviceCatalogPreferences && typeof profile.serviceCatalogPreferences === "object"
      ? profile.serviceCatalogPreferences
      : {};

  const overheadExplicitOff =
    falsyPref(prefs.overheadEnabled) ||
    falsyPref(prefs.includeOverhead) ||
    falsyPref(prefs.applyOverhead);
  const profitExplicitOff =
    falsyPref(prefs.profitEnabled) ||
    falsyPref(prefs.includeProfit) ||
    falsyPref(prefs.applyProfit);
  const overheadCompanySet =
    prefSet(prefs, ["overheadPct", "estimateOverheadPct"]) ||
    truthyPref(prefs.overheadEnabled) ||
    truthyPref(prefs.includeOverhead) ||
    truthyPref(prefs.applyOverhead);
  const profitCompanySet =
    prefSet(prefs, ["profitPct", "estimateProfitPct"]) ||
    truthyPref(prefs.profitEnabled) ||
    truthyPref(prefs.includeProfit) ||
    truthyPref(prefs.applyProfit);
  const tradeApplies = tradeUsesOverheadProfit(tradeKey);
  const overheadApplies = overheadExplicitOff ? false : overheadCompanySet || tradeApplies;
  const profitApplies = profitExplicitOff ? false : profitCompanySet || tradeApplies;

  const overheadPctRaw = overheadCompanySet
    ? (prefs.overheadPct ?? prefs.estimateOverheadPct)
    : templateDefaults.overheadPct;
  const profitPctRaw = profitCompanySet
    ? (prefs.profitPct ?? prefs.estimateProfitPct)
    : templateDefaults.profitPct;

  const overheadPct = overheadApplies
    ? Math.max(0, num(overheadPctRaw, DEFAULT_OVERHEAD_PCT))
    : 0;
  const profitPct = profitApplies
    ? Math.max(0, num(profitPctRaw, DEFAULT_PROFIT_PCT))
    : 0;

  return {
    overheadApplies,
    profitApplies,
    overheadOn: overheadApplies && overheadPct > 0,
    profitOn: profitApplies && profitPct > 0,
    overheadPct: overheadApplies ? overheadPct : 0,
    profitPct: profitApplies ? profitPct : 0,
  };
}

export function computeSimpleEstimateMarkup(jobCost, pricing = {}) {
  const cost = Math.max(0, round2(jobCost));
  const overheadAmount = pricing.overheadOn
    ? round2(cost * (Math.max(0, num(pricing.overheadPct, 0)) / 100))
    : 0;
  const afterOverhead = round2(cost + overheadAmount);
  const profitAmount = pricing.profitOn
    ? round2(afterOverhead * (Math.max(0, num(pricing.profitPct, 0)) / 100))
    : 0;
  return {
    jobCost: cost,
    overheadAmount,
    profitAmount,
    totalMarkup: round2(overheadAmount + profitAmount),
    markedPretax: round2(afterOverhead + profitAmount),
  };
}

const TRADE_JOB_LISTS = {
  roofing: [
    "New roof",
    "Roof replacement per square",
    "Tear-off per square",
    "New roof installation",
    "Roof repair per square",
  ],
  concrete: [
    "New concrete per sq ft",
    "New concrete slab per sq ft",
    "Concrete driveway per sq ft",
    "Concrete sidewalk per sq ft",
    "Concrete patio per sq ft",
    "Concrete steps per sq ft",
  ],
  drywall: ["New drywall", "Drywall hang and finish", "Ceiling drywall", "Drywall repair"],
  landscaping_hardscaping: ["New landscape", "New patio", "Sod installation", "Retaining wall"],
  cleaning: ["Standard house clean", "Deep clean", "Move-out clean"],
  general: ["New construction", "Room addition"],
  electrical: ["New electrical service", "Panel upgrade", "Outlet and switch install", "Lighting install", "Electrical troubleshooting"],
  hvac: ["New HVAC system", "AC replacement", "Furnace replacement", "HVAC repair"],
  handyman: ["Handyman visit", "Home repairs"],
  painting: ["Interior paint", "Exterior paint", "New paint"],
  plumbing: ["New plumbing", "Water heater replacement", "Drain cleaning", "Fixture install"],
  tree_care: ["Tree removal", "Stump grinding", "Tree trimming"],
  junk_removal: ["Junk removal", "Full property cleanout"],
  remodeling: ["Kitchen remodel", "Bathroom remodel", "Basement finish", "Whole-house remodel"],
  lawn_care: ["Weekly mowing", "Seasonal cleanup", "Fertilizer application", "Aeration"],
  appliance_repair: ["Appliance repair", "Washer repair", "Refrigerator repair", "Dryer repair"],
  carpentry: ["New deck", "Interior trim", "Cabinet install", "Door install"],
  carpet_cleaning: ["Carpet cleaning", "Upholstery cleaning", "Stain treatment"],
  chimney: ["Chimney repair", "Chimney rebuild", "Chimney sweep", "Chimney cap install"],
  demolition: ["Interior demolition", "Garage demolition", "Concrete demolition"],
  excavation: ["Site excavation", "Foundation dig", "Trench excavation"],
  fencing: ["New fence", "Fence replacement", "Fence repair"],
  flooring: ["New flooring", "Floor replacement", "Hardwood install", "Vinyl plank install"],
  garage_door: ["New garage door", "Garage door replacement", "Garage door opener", "Garage door repair"],
  irrigation: ["New irrigation system", "Irrigation repair", "Sprinkler head replacement", "Irrigation startup"],
  paving: ["New asphalt", "Driveway paving", "Asphalt repair", "Sealcoat"],
  pest_control: ["Pest inspection", "Pest treatment", "Termite treatment", "Rodent control"],
  pool_spa: ["Pool opening", "Pool closing", "Pool cleaning", "Pool repair"],
  pressure_washing: ["House wash", "Driveway wash", "Deck wash"],
  snow_removal: ["Snow plow visit", "Sidewalk snow removal", "Ice treatment"],
  tile: ["New tile floor", "Shower tile", "Backsplash tile", "Tile repair"],
  well_services: ["New well pump", "Well drilling", "Well repair", "Pressure tank replacement"],
  window_cleaning: ["Window cleaning visit", "Interior window cleaning", "Exterior window cleaning"],
  semi_hauling: ["Semi haul trip", "Material delivery"],
  dog_walking: ["Dog walking visit", "Pet sitting visit"],
  elevator_maintenance: ["Elevator inspection", "Elevator repair call"],
  concierge: ["Concierge visit", "Property errand"],
  locksmith: ["Lock change", "Lockout service"],
  property_maintenance: ["Maintenance visit", "Property inspection"],
  restoration: ["Water damage restoration", "Fire damage restoration"],
};

export function buildEstimatePickerRowsForTrade(tradeKey) {
  const key = resolveTradeProfessionKey(tradeKey) || String(tradeKey || "").trim();
  const templates = listTradeEstimateTemplates();
  const template = templates.find((row) => row.key === key);
  if (!template) return [];
  const category = template.catalogCategory || template.label;
  const rows = [];
  const seen = new Set();
  const push = (row) => {
    const name = String(row.name || "").trim();
    if (!name) return;
    const stamp = name.toLowerCase();
    if (seen.has(stamp)) return;
    seen.add(stamp);
    const price = num(row.unitPrice ?? row.priceMin ?? row.price, 0);
    rows.push({
      id: row.id || `trade-${key}-${rows.length + 1}`,
      name,
      description: row.description || name,
      category,
      unit: row.unit || "service",
      priceMin: price,
      priceMax: price,
    });
  };

  for (const name of TRADE_JOB_LISTS[key] || []) {
    push({
      id: `job-${key}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      description: name,
      unitPrice: 0,
    });
  }
  for (const row of buildCatalogRowsForTrade(key)) push(row);
  const optionInputs = { ...optionDefaults(key) };
  for (const [field, value] of Object.entries(optionInputs)) {
    if (/Qty$/i.test(field) && Number(value) === 0) optionInputs[field] = 1;
  }
  for (const row of computeOptionLines(key, optionInputs)) {
    push({
      id: row.id,
      name: row.name,
      description: row.description || row.name,
      unitPrice: row.unitPrice,
    });
  }
  const laborRate = num(template.defaultInputs?.laborRatePerHour, 0);
  if (laborRate > 0 && !rows.some((row) => catalogItemKind(row) === "labor")) {
    push({
      id: `labor-${key}`,
      name: `Labor — ${template.label}`,
      description: "Labor hours",
      unitPrice: laborRate,
    });
  }
  return rows;
}

export function mergeEstimateCatalog(
  tradeKey,
  tenantItems = [],
  templates = [],
  { allTemplates = false } = {},
) {
  const selected = resolveTradeProfessionKey(tradeKey);
  if (!allTemplates && !String(tradeKey || "").trim()) return [];
  const keys = allTemplates
    ? (Array.isArray(templates) ? templates : listTradeEstimateTemplates()).map((row) => row.key)
    : [selected];
  const tenant = (Array.isArray(tenantItems) ? tenantItems : []).filter((item) =>
    allTemplates || catalogItemBelongsToTrade(item, tradeKey, templates),
  );
  const stocked = keys.flatMap((key) => buildEstimatePickerRowsForTrade(key));
  const byName = new Map();
  const stampFor = (row) =>
    allTemplates
      ? `${String(row.category || "").trim()}::${String(row.name || "").trim()}`.toLowerCase()
      : String(row.name || "").trim().toLowerCase();
  for (const row of stocked) {
    byName.set(stampFor(row), row);
  }
  for (const item of tenant) {
    const key = stampFor(item);
    if (!key || key.endsWith("::")) continue;
    byName.set(key, {
      ...byName.get(key),
      ...item,
      id: item.id || item._id || byName.get(key)?.id,
    });
  }
  return Array.from(byName.values());
}

const UNIT_KEYS = {
  square: { qtyKey: "squares", priceKey: "pricePerSquare", unit: "square" },
  sqft: { qtyKey: "sqFt", priceKey: "pricePerSqFt", unit: "sq ft" },
  yard: { qtyKey: "yards", priceKey: "pricePerYard", unit: "yard" },
  ton: { qtyKey: "tons", priceKey: "pricePerTon", unit: "ton" },
  linft: { qtyKey: "linFt", priceKey: "pricePerLinFt", unit: "lin ft" },
  hour: { qtyKey: "hours", priceKey: "pricePerHour", unit: "hour" },
  each: { qtyKey: "each", priceKey: "pricePerEach", unit: "each" },
  sheet: { qtyKey: "sheets", priceKey: "pricePerSheet", unit: "sheet" },
  gallon: { qtyKey: "gallons", priceKey: "pricePerGallon", unit: "gallon" },
  roll: { qtyKey: "rolls", priceKey: "pricePerRoll", unit: "roll" },
  lb: { qtyKey: "pounds", priceKey: "pricePerPound", unit: "lb" },
  mile: { qtyKey: "miles", priceKey: "pricePerMile", unit: "mile" },
  bag: { qtyKey: "bags", priceKey: "pricePerBag", unit: "bag" },
  visit: { qtyKey: "visits", priceKey: "pricePerVisit", unit: "visit" },
  ksqft: { qtyKey: "thousandSqFt", priceKey: "pricePerThousandSqFt", unit: "1000 sq ft" },
};

function unitFromText(text = "") {
  const value = String(text || "").toLowerCase();
  if (!value) return "";
  if (/\bsquares?\b/.test(value) && !/sq\.?\s*ft|square feet/.test(value)) return "square";
  if (/1,?000\s*sq\.?\s*ft/.test(value)) return "ksqft";
  if (/sq\.?\s*ft|square feet/.test(value)) return "sqft";
  if (/\blf\b|linear|lin\.?\s*ft/.test(value)) return "linft";
  if (/\btons?\b/.test(value)) return "ton";
  if (/\bcy\b|cubic yards?/.test(value)) return "yard";
  if (/\bgals?\b|\bgallons?\b|\b\d+\s*gal\b/.test(value)) return "gallon";
  if (/\brolls?\b/.test(value)) return "roll";
  if (/\bsheets?\b/.test(value)) return "sheet";
  if (/\blbs?\b|\bpounds?\b/.test(value)) return "lb";
  if (/\bmiles?\b/.test(value)) return "mile";
  if (/\bbags?\b/.test(value)) return "bag";
  if (/\bvisits?\b/.test(value)) return "visit";
  return "";
}

export function resolveEstimateLineUnit(row = {}, tradeKey = "") {
  const name = String(row.label || row.name || row.description || "")
    .trim()
    .toLowerCase();
  const details = String(row.details || row.description || "").trim();
  const kind =
    row.kind ||
    catalogItemKind({
      id: row.catalogId || row.id || "",
      name: row.label || row.name || row.description || "",
      description: row.details || "",
    });
  const trade = resolveTradeProfessionKey(tradeKey || row.tradeKey) || String(tradeKey || row.tradeKey || "").trim();

  if (!name) return "";
  if (kind === "labor" || /^labor\b/.test(name)) return "hour";
  if (/sq\.?\s*ft|square feet/.test(name)) return "sqft";
  if (/\bper square\b/.test(name)) return "square";
  if (/\bmiles?\b/.test(name)) return "mile";
  if (/\bbags?\b/.test(name)) return "bag";
  if (/weekly mowing/.test(name)) return "ksqft";
  if (/house wash|driveway wash/.test(name)) return "sqft";
  if (/thinset|grout/.test(name) && kind === "material") return "bag";
  if (/\btons?\b/.test(name) && !/system equipment/.test(name)) return "ton";
  if (/cubic yards?|\bcy\b/.test(name)) return "yard";
  if (/linear|lin\.?\s*ft|\blf\b/.test(name)) return "linft";
  if (/ready-mix|ready mix|mulch|topsoil|fill dirt|structural fill|\bsand\b/.test(name)) return "yard";
  if (/gravel|hot-mix|aggregate|decorative stone|paver base/.test(name)) return "ton";
  if (/ridge/.test(name)) return "linft";
  if (/shingle|underlayment|ice and water|\bfelt\b/.test(name)) return "square";
  if (/pipe boot/.test(name)) return "each";
  if (/wire mesh/.test(name)) return "sqft";
  if (/gutter|drip edge|downspout|rebar|expansion joint|form lumber|saw-cut|pipe|wire|trim|bead|railing|fence panel|crack fill/.test(name)) {
    return "linft";
  }
  if (/decking sheet|drywall sheet|backer board|subfloor sheet/.test(name)) return "sheet";
  if (/joint compound|tack coat|sealer|curing compound|primer|finish paint/.test(name)) return "gallon";
  if (/wire mesh|\bsod\b|flooring|\btile\b|stamped|insulation|weed fabric|membrane|wall block|countertop/.test(name)) {
    return "sqft";
  }
  if (/vent|pipe boot|skylight|flashing kit|permit|dumpster|stone steps|door/.test(name)) return "each";
  if (/paint|stain|drywall|floor|deck wash|patio|wallpaper/.test(name) && kind === "service") {
    if (/trim|casing|gutter/.test(name)) return "linft";
    if (/door|cabinet/.test(name)) return "each";
    return "sqft";
  }
  const fromDetails = unitFromText(details);
  if (fromDetails) return fromDetails;
  if (kind === "service" && trade === "roofing") return "square";
  if (
    kind === "service" &&
    (trade === "concrete" ||
      trade === "drywall" ||
      trade === "flooring" ||
      trade === "painting" ||
      trade === "tile" ||
      trade === "paving")
  ) {
    if (/stall|stripe|permit/.test(name)) return "each";
    return "sqft";
  }
  if (kind === "service" && /patio|deck|retaining wall/.test(name)) return "sqft";
  if (kind === "material") return "each";
  return "";
}

export function estimateLineUnitLabels(row = {}, tradeKey = "") {
  const stored = String(row.unit || "")
    .trim()
    .toLowerCase();
  const fromStored = Object.values(UNIT_KEYS).find((item) => item.unit === stored);
  if (fromStored) return fromStored;
  const key = resolveEstimateLineUnit(row, tradeKey);
  return UNIT_KEYS[key] || { qtyKey: "qty", priceKey: "unitPrice", unit: "" };
}

export function catalogPrice(item = {}) {
  const min = num(item.priceMin, NaN);
  const max = num(item.priceMax, NaN);
  if (Number.isFinite(min) && min > 0) return round2(min);
  if (Number.isFinite(max) && max > 0) return round2(max);
  return 0;
}
