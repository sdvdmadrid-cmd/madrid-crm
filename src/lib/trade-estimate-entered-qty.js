/**
 * Keep calculator quantities tied to fields the contractor can see and edit.
 * Derived labor hours are replaced with entered hours. Suggested quantities
 * (fence posts from the fence run, for example) are visible, editable values.
 */

import { isLaborService } from "./trade-estimate-pricing.js";

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function num(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Trades that send a crew: labor is men × hours × rate. */
export const CREW_TRADES = new Set([
  "appliance_repair",
  "carpentry",
  "carpet_cleaning",
  "chimney",
  "cleaning",
  "concrete",
  "demolition",
  "drywall",
  "electrical",
  "excavation",
  "fencing",
  "flooring",
  "garage_door",
  "general",
  "handyman",
  "hvac",
  "irrigation",
  "junk_removal",
  "landscaping_hardscaping",
  "lawn_care",
  "painting",
  "paving",
  "plumbing",
  "pressure_washing",
  "property_maintenance",
  "remodeling",
  "restoration",
  "roofing",
  "snow_removal",
  "tile",
  "tree_care",
  "well_services",
  "window_cleaning",
]);

/** Trades whose unit prices already cover the normal labor. */
const EXTRA_LABOR_TRADES = new Set([
  "carpet_cleaning",
  "chimney",
  "dog_walking",
  "elevator_maintenance",
  "excavation",
  "general",
  "junk_removal",
  "lawn_care",
  "locksmith",
  "pest_control",
  "pool_spa",
  "pressure_washing",
  "semi_hauling",
]);

const LABOR_LINE_BY_TRADE = {
  handyman: { hoursKey: "serviceHours", id: "labor-handyman", name: "Labor — handyman service" },
  property_maintenance: { hoursKey: "visitHours", id: "labor-property", name: "Labor — property maintenance visit" },
  appliance_repair: { hoursKey: "laborHours", id: "labor-appliance", name: "Labor — repair & test" },
};

export function enteredHours(inputs = {}, key = "laborHours") {
  return Math.max(0, round2(num(inputs[key], 0)));
}

export function laborRateFromInputs(inputs = {}) {
  if (inputs.laborRatePerHour != null && inputs.laborRatePerHour !== "") {
    return Math.max(0, num(inputs.laborRatePerHour, 0));
  }
  if (inputs.hourlyRate != null && inputs.hourlyRate !== "") {
    return Math.max(0, num(inputs.hourlyRate, 0));
  }
  return 0;
}

/** Blank or 0 men with hours entered counts as one man. */
export function crewMen(inputs = {}, key = "men") {
  const men = Math.max(0, round2(num(inputs[key], 0)));
  return men > 0 ? men : 1;
}

function crewLine(id, name, men, hours, rate, note = "") {
  const total = round2(men * hours);
  const math = `${men} ${men === 1 ? "man" : "men"} × ${hours} ${hours === 1 ? "hour" : "hours"} = ${total} ${total === 1 ? "hour" : "hours"}`;
  return {
    id,
    name,
    description: note ? `${note}. ${math}` : math,
    qty: total,
    unitPrice: round2(rate),
    price: round2(total * rate),
  };
}

const KEPT_LABOR_LINES = {
  semi_hauling: new Set(["labor-semi-hourly", "labor-semi-wait", "labor-semi-travel"]),
  concierge: new Set(["labor-concierge", "labor-concierge-wait"]),
};

function enteredLaborLines(key, inputs) {
  const rate = laborRateFromInputs(inputs);
  const lines = [];
  if (key === "concierge") return lines;
  if (key === "tree_care") {
    const climb = enteredHours(inputs, "climbHours");
    const ground = enteredHours(inputs, "groundHours");
    if (climb > 0) {
      lines.push(
        crewLine("labor-tree-climb", "Labor — climb & cut", crewMen(inputs, "climbers"), climb, rate, "Climb, rig, sectional removal or prune"),
      );
    }
    if (ground > 0) {
      lines.push(
        crewLine("labor-tree", "Labor — ground crew", crewMen(inputs), ground, rate, "Chip, drag, rake, haul"),
      );
    }
    return lines;
  }

  const line = LABOR_LINE_BY_TRADE[key] || { hoursKey: "laborHours", id: "labor-entered", name: "Labor" };
  const hours = enteredHours(inputs, line.hoursKey);
  if (key === "lawn_care") {
    const hedge = enteredHours(inputs, "hedgeTrimHours");
    if (hedge > 0) {
      lines.push(crewLine("labor-hedge", "Labor — hedge & shrub trim", crewMen(inputs), hedge, rate));
    }
  }
  if (hours > 0) {
    if (CREW_TRADES.has(key)) {
      lines.push(crewLine(line.id, line.name, crewMen(inputs), hours, rate));
    } else {
      lines.push({
        id: line.id,
        name: line.name,
        description: `${hours} hour(s) entered for this job`,
        qty: hours,
        unitPrice: round2(rate),
        price: round2(hours * rate),
      });
    }
  }
  return lines;
}

export function applyEnteredLaborHours(tradeKey, result = {}, inputs = {}) {
  const key = String(tradeKey || result.tradeKey || "").trim();
  const keptIds = KEPT_LABOR_LINES[key];
  const kept = (Array.isArray(result.services) ? result.services : []).filter(
    (row) => !isLaborService(row) || keptIds?.has(String(row.id || "")),
  );
  // A line with no quantity or no price is not part of the quote.
  const services = [...kept, ...enteredLaborLines(key, inputs)].filter(
    (row) => num(row.qty, 1) > 0 && num(row.price, 0) > 0,
  );
  return {
    ...result,
    services,
    laborHours: round2(
      services.filter((row) => isLaborService(row)).reduce((sum, row) => sum + num(row.qty, 0), 0),
    ),
    subtotal: round2(services.reduce((sum, row) => sum + num(row.price, 0), 0)),
  };
}

export function extraEnteredQtyFields(tradeKey) {
  const key = String(tradeKey || "").trim();
  if (!key) return [];
  const count = (fieldKey, label) => ({ key: fieldKey, label, type: "number", min: 0, step: 1 });
  const hours = (fieldKey, label) => ({ key: fieldKey, label, type: "number", min: 0, step: 0.25 });
  if (key === "tree_care") {
    return [
      count("climbers", "Climbers"),
      hours("climbHours", "Climb & cut hours"),
      count("men", "Ground men"),
      hours("groundHours", "Ground crew hours"),
      count("stumpCount", "Stumps to grind"),
    ];
  }
  const fields = [];
  if (key === "fencing") fields.push(count("postCount", "Posts"));
  if (CREW_TRADES.has(key)) fields.push(count("men", "Men"));
  if (!["handyman", "property_maintenance", "concierge"].includes(key)) {
    fields.push(hours("laborHours", EXTRA_LABOR_TRADES.has(key) ? "Extra labor hours" : "Labor hours"));
  }
  return fields;
}

/* ---------- Suggested quantities ---------- */

const same = (sourceKey) => (v) => num(v[sourceKey]);
const ceilPer = (sourceKey, per) => (v) => Math.ceil(num(v[sourceKey]) / per);
const half = (n) => Math.round(n * 2) / 2;
const slabArea = (v) => round2(num(v.lengthFt) * num(v.widthFt));

/** Evaluated in order, so a later suggestion can use an earlier one. */
const SUGGESTED_QTY = {
  carpet_cleaning: { protectorSqFt: same("carpetSqFt") },
  cleaning: { deepCleanQty: same("floorSqFt") },
  concrete: {
    formLumberLf: (v) => round2(2 * (num(v.lengthFt) + num(v.widthFt))),
    gravelBaseTons: (v) => half(((slabArea(v) * (4 / 12)) / 27) * 1.4),
    stampedQty: slabArea,
    oldConcreteQty: slabArea,
  },
  demolition: {
    // Dumpsters already carry the debris away, so it is not hauled twice.
    debrisCy: (v) => (num(v.dumpsterCount) > 0 ? 0 : half(num(v.demoSqFt) * 0.03)),
  },
  drywall: { insulationQty: same("wallSqFt"), oldDrywallQty: same("wallSqFt") },
  fencing: {
    postCount: (v) =>
      num(v.fenceLf) > 0 && num(v.postSpacingFt) > 0
        ? Math.ceil(num(v.fenceLf) / num(v.postSpacingFt)) + 1
        : 0,
    railLf: same("fenceLf"),
    oldFenceQty: same("fenceLf"),
    fenceStainQty: same("fenceLf"),
    postCapQty: same("postCount"),
  },
  flooring: {
    floorPrepSqFt: same("floorSqFt"),
    oldFlooringQty: same("floorSqFt"),
    refinishQty: same("floorSqFt"),
  },
  general: { demolitionQty: same("projectSqFt"), finalCleanQty: same("projectSqFt") },
  irrigation: {
    headCount: (v) => num(v.zoneCount) * 6,
    valveCount: same("zoneCount"),
  },
  lawn_care: { aerationSqFt: same("lawnSqFt") },
  paving: {
    asphaltTons: (v) => half(num(v.paveSqFt) * 0.015),
    baseTons: (v) => half(num(v.paveSqFt) * 0.0225),
    tackGallons: ceilPer("paveSqFt", 100),
    sealcoatSqFt: same("paveSqFt"),
    oldAsphaltQty: same("paveSqFt"),
  },
  remodeling: { flooringSqFt: same("roomSqFt") },
  tile: {
    backerSheetCount: ceilPer("tileSqFt", 15),
    thinsetBagCount: ceilPer("tileSqFt", 30),
    groutBagCount: ceilPer("tileSqFt", 60),
    oldTileQty: same("tileSqFt"),
    waterproofingQty: same("tileSqFt"),
    levelingQty: same("tileSqFt"),
    groutSealQty: same("tileSqFt"),
  },
};

/**
 * Suggested values for the trade's job size. `lockedKeys` are quantities the
 * contractor typed; those are never replaced.
 */
export function suggestedQuantities(tradeKey, values = {}, lockedKeys = new Set()) {
  const rules = SUGGESTED_QTY[String(tradeKey || "").trim()];
  const out = {};
  if (!rules) return out;
  const current = { ...values };
  for (const [key, rule] of Object.entries(rules)) {
    if (lockedKeys.has(key)) continue;
    out[key] = Math.max(0, rule(current));
    current[key] = out[key];
  }
  return out;
}
