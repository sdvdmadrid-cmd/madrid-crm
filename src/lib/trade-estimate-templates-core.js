/**
 * Trade-based estimate templates with material quantity calculations (client + server safe).
 */

import { buildScopeModulesForTrade } from "./trade-estimate-scope-layout.js";

export function sanitizeTradeEstimateInputs(raw = {}) {
  const out = {};
  for (const [key, value] of Object.entries(raw || {})) {
    if (typeof value === "boolean") {
      out[key] = value;
      continue;
    }
    if (value === "" || value === null || value === undefined) {
      continue;
    }
    const n = Number(value);
    out[key] = Number.isFinite(n) ? n : value;
  }
  return out;
}

export const TRADE_TEMPLATE_REGISTRY = {
  concrete: {
    key: "concrete",
    label: "Concrete / Flatwork",
    catalogCategory: "Concrete",
    defaultInputs: {
      lengthFt: 20,
      widthFt: 12,
      depthIn: 4,
      rebarSpacingIn: 12,
      includeRebar: true,
      includeWireMesh: true,
      laborRatePerHour: 65,
      concretePricePerCy: 185,
      rebarPricePerLf: 0.85,
      meshPricePerRoll: 120,
    },
    inputFields: [
      { key: "lengthFt", label: "Length (ft)", type: "number", min: 1, step: 0.5 },
      { key: "widthFt", label: "Width (ft)", type: "number", min: 1, step: 0.5 },
      { key: "depthIn", label: "Slab depth (in)", type: "number", min: 2, step: 0.5 },
      {
        key: "rebarSpacingIn",
        label: "Rebar spacing (in OC)",
        type: "number",
        min: 6,
        step: 1,
      },
      { key: "includeWireMesh", label: "Include wire mesh (barrilla)", type: "boolean" },
      { key: "concretePricePerCy", label: "Concrete ($/CY)", type: "number", min: 0, step: 1 },
      { key: "rebarPricePerLf", label: "Rebar ($/LF)", type: "number", min: 0, step: 0.05 },
      { key: "meshPricePerRoll", label: "Mesh roll ($)", type: "number", min: 0, step: 1 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  drywall: {
    key: "drywall",
    label: "Drywall / Interiors",
    catalogCategory: "Drywall",
    defaultInputs: {
      wallSqFt: 400,
      ceilingSqFt: 0,
      sheetWidthFt: 4,
      sheetHeightFt: 8,
      wastePct: 12,
      laborRatePerHour: 55,
      sheetPrice: 14,
      compoundBucketPrice: 18,
      tapeRollPrice: 8,
      screwBoxPrice: 12,
    },
    inputFields: [
      { key: "wallSqFt", label: "Wall area (sq ft)", type: "number", min: 1, step: 1 },
      { key: "ceilingSqFt", label: "Ceiling area (sq ft)", type: "number", min: 0, step: 1 },
      { key: "sheetWidthFt", label: "Sheet width (ft)", type: "number", min: 4, step: 1 },
      { key: "sheetHeightFt", label: "Sheet height (ft)", type: "number", min: 4, step: 1 },
      { key: "wastePct", label: "Waste (%)", type: "number", min: 0, max: 30, step: 1 },
      { key: "sheetPrice", label: "Sheet ($)", type: "number", min: 0, step: 0.5 },
      { key: "compoundBucketPrice", label: "Mud bucket 5gal ($)", type: "number", min: 0, step: 1 },
      { key: "tapeRollPrice", label: "Tape roll ($)", type: "number", min: 0, step: 1 },
      { key: "screwBoxPrice", label: "Screw box ($)", type: "number", min: 0, step: 1 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  landscaping_hardscaping: {
    key: "landscaping_hardscaping",
    label: "Landscaping / Hardscaping",
    catalogCategory: "Landscaping",
    defaultInputs: {
      includeLawn: false,
      includeSod: true,
      includeMulch: true,
      includePavers: true,
      includePlants: false,
      includeLighting: false,
      includeIrrigation: false,
      lawnSqFt: 5000,
      mowingVisits: 1,
      mowingPricePerVisit: 85,
      sodSqFt: 800,
      mulchCy: 6,
      paverSqFt: 120,
      plantCount: 12,
      plantPriceEach: 45,
      lightFixtureCount: 6,
      lightFixturePrice: 120,
      irrigationZones: 4,
      irrigationZonePrice: 350,
      laborRatePerHour: 50,
      sodPricePerSqFt: 0.45,
      mulchPricePerCy: 55,
      paverPricePerSqFt: 14,
      fabricRollPrice: 45,
    },
    inputFields: [
      { key: "lawnSqFt", label: "Maintainable lawn (sq ft)", type: "number", min: 0, step: 50 },
      { key: "mowingVisits", label: "Mowing visits in scope", type: "number", min: 0, step: 1 },
      { key: "mowingPricePerVisit", label: "Mowing ($/visit)", type: "number", min: 0, step: 5 },
      { key: "sodSqFt", label: "New sod (sq ft)", type: "number", min: 0, step: 10 },
      { key: "sodPricePerSqFt", label: "Sod ($/sq ft)", type: "number", min: 0, step: 0.05 },
      { key: "mulchCy", label: "Mulch (CY)", type: "number", min: 0, step: 0.5 },
      { key: "mulchPricePerCy", label: "Mulch ($/CY)", type: "number", min: 0, step: 1 },
      { key: "paverSqFt", label: "Paver patio (sq ft)", type: "number", min: 0, step: 1 },
      { key: "paverPricePerSqFt", label: "Pavers ($/sq ft)", type: "number", min: 0, step: 0.5 },
      { key: "fabricRollPrice", label: "Landscape fabric roll ($)", type: "number", min: 0, step: 1 },
      { key: "plantCount", label: "Plants / shrubs (count)", type: "number", min: 0, step: 1 },
      { key: "plantPriceEach", label: "Plant material ($/each)", type: "number", min: 0, step: 5 },
      { key: "lightFixtureCount", label: "Light fixtures", type: "number", min: 0, step: 1 },
      { key: "lightFixturePrice", label: "Fixture ($/each)", type: "number", min: 0, step: 5 },
      { key: "irrigationZones", label: "Irrigation zones", type: "number", min: 0, step: 1 },
      { key: "irrigationZonePrice", label: "Zone install ($/zone)", type: "number", min: 0, step: 25 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  cleaning: {
    key: "cleaning",
    label: "Cleaning Services",
    catalogCategory: "Cleaning",
    defaultInputs: {
      floorSqFt: 1800,
      bathrooms: 2,
      kitchenDeepClean: true,
      laborRatePerHour: 42,
      suppliesKitPrice: 35,
    },
    inputFields: [
      { key: "floorSqFt", label: "Floor area (sq ft)", type: "number", min: 100, step: 50 },
      { key: "bathrooms", label: "Bathrooms", type: "number", min: 0, step: 1 },
      { key: "kitchenDeepClean", label: "Kitchen deep clean", type: "boolean" },
      { key: "suppliesKitPrice", label: "Supplies kit ($)", type: "number", min: 0, step: 5 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  general: {
    key: "general",
    label: "General Contractor",
    catalogCategory: "General Contracting",
    defaultInputs: {
      projectSqFt: 400,
      projectWeeks: 2,
      dumpsterCount: 1,
      permitFee: 450,
      laborRatePerHour: 85,
      dumpsterPrice: 550,
      protectionMaterialsPrice: 280,
    },
    inputFields: [
      { key: "projectSqFt", label: "Project area (sq ft)", type: "number", min: 50, step: 10 },
      { key: "projectWeeks", label: "Duration (weeks)", type: "number", min: 1, step: 1 },
      { key: "dumpsterCount", label: "Dumpster rentals", type: "number", min: 0, step: 1 },
      { key: "permitFee", label: "Permits / fees ($)", type: "number", min: 0, step: 50 },
      { key: "dumpsterPrice", label: "Dumpster ($ each)", type: "number", min: 0, step: 25 },
      { key: "protectionMaterialsPrice", label: "Dust protection kit ($)", type: "number", min: 0, step: 25 },
      { key: "laborRatePerHour", label: "GC labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  electrical: {
    key: "electrical",
    label: "Electrical",
    catalogCategory: "Electrical",
    defaultInputs: {
      circuitCount: 4,
      wireRunLf: 120,
      outletCount: 8,
      panelUpgrade: false,
      laborRatePerHour: 95,
      wirePricePerLf: 1.25,
      outletPrice: 18,
      breakerPrice: 12,
      panelUpgradePrice: 2200,
    },
    inputFields: [
      { key: "circuitCount", label: "New circuits", type: "number", min: 0, step: 1 },
      { key: "wireRunLf", label: "Wire run (LF)", type: "number", min: 0, step: 5 },
      { key: "outletCount", label: "Devices (outlets/switches)", type: "number", min: 0, step: 1 },
      { key: "panelUpgrade", label: "200A panel upgrade", type: "boolean" },
      { key: "wirePricePerLf", label: "Romex 12/2 ($/LF)", type: "number", min: 0, step: 0.05 },
      { key: "outletPrice", label: "Device ($ each)", type: "number", min: 0, step: 1 },
      { key: "breakerPrice", label: "Breaker ($ each)", type: "number", min: 0, step: 1 },
      { key: "panelUpgradePrice", label: "Panel upgrade ($)", type: "number", min: 0, step: 50 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  hvac: {
    key: "hvac",
    label: "HVAC",
    catalogCategory: "HVAC",
    defaultInputs: {
      systemTons: 3,
      ductLf: 40,
      includeDuctwork: true,
      refrigerantLbs: 6,
      replaceThermostat: true,
      laborRatePerHour: 90,
      unitPricePerTon: 950,
      ductPricePerLf: 18,
      refrigerantPricePerLb: 45,
      thermostatPrice: 220,
    },
    inputFields: [
      { key: "systemTons", label: "System size (tons)", type: "number", min: 1.5, step: 0.5 },
      { key: "ductLf", label: "Duct rework (LF)", type: "number", min: 0, step: 5 },
      { key: "refrigerantLbs", label: "Refrigerant (lbs)", type: "number", min: 0, step: 1 },
      { key: "replaceThermostat", label: "Smart thermostat", type: "boolean" },
      { key: "unitPricePerTon", label: "Equipment ($/ton)", type: "number", min: 0, step: 25 },
      { key: "ductPricePerLf", label: "Duct ($/LF)", type: "number", min: 0, step: 1 },
      { key: "refrigerantPricePerLb", label: "Refrigerant ($/lb)", type: "number", min: 0, step: 1 },
      { key: "thermostatPrice", label: "Thermostat ($)", type: "number", min: 0, step: 10 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  handyman: {
    key: "handyman",
    label: "Handyman",
    catalogCategory: "Handyman",
    defaultInputs: {
      serviceHours: 6,
      taskCount: 4,
      lumberAllowance: 120,
      hardwareKitPrice: 45,
      laborRatePerHour: 75,
    },
    inputFields: [
      { key: "serviceHours", label: "On-site hours", type: "number", min: 1, step: 0.5 },
      { key: "taskCount", label: "Distinct tasks", type: "number", min: 1, step: 1 },
      { key: "lumberAllowance", label: "Lumber allowance ($)", type: "number", min: 0, step: 10 },
      { key: "hardwareKitPrice", label: "Fasteners/hardware kit ($)", type: "number", min: 0, step: 5 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  painting: {
    key: "painting",
    label: "Painting",
    catalogCategory: "Painting",
    defaultInputs: {
      wallSqFt: 900,
      ceilingSqFt: 200,
      coats: 2,
      laborRatePerHour: 55,
      paintPricePerGallon: 42,
      primerPricePerGallon: 38,
      prepKitPrice: 65,
    },
    inputFields: [
      { key: "wallSqFt", label: "Wall area (sq ft)", type: "number", min: 1, step: 10 },
      { key: "ceilingSqFt", label: "Ceiling area (sq ft)", type: "number", min: 0, step: 10 },
      { key: "coats", label: "Finish coats", type: "number", min: 1, max: 4, step: 1 },
      { key: "paintPricePerGallon", label: "Finish paint ($/gal)", type: "number", min: 0, step: 1 },
      { key: "primerPricePerGallon", label: "Primer ($/gal)", type: "number", min: 0, step: 1 },
      { key: "prepKitPrice", label: "Masking & prep kit ($)", type: "number", min: 0, step: 5 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  plumbing: {
    key: "plumbing",
    label: "Plumbing",
    catalogCategory: "Plumbing",
    defaultInputs: {
      fixtureCount: 2,
      includeFixtures: true,
      supplyPipeLf: 60,
      installWaterHeater: false,
      laborRatePerHour: 110,
      fixturePrice: 285,
      pipePricePerLf: 4.5,
      waterHeaterPrice: 1450,
      fittingsKitPrice: 85,
    },
    inputFields: [
      { key: "fixtureCount", label: "Fixtures (sink/toilet/tub)", type: "number", min: 0, step: 1 },
      { key: "supplyPipeLf", label: "Supply/ drain pipe (LF)", type: "number", min: 0, step: 5 },
      { key: "installWaterHeater", label: "Water heater install", type: "boolean" },
      { key: "fixturePrice", label: "Fixture avg ($ each)", type: "number", min: 0, step: 25 },
      { key: "pipePricePerLf", label: "PEX/pipe ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "waterHeaterPrice", label: "Water heater ($)", type: "number", min: 0, step: 50 },
      { key: "fittingsKitPrice", label: "Valves & fittings kit ($)", type: "number", min: 0, step: 5 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  roofing: {
    key: "roofing",
    label: "Roofing",
    catalogCategory: "Roofing",
    defaultInputs: {
      roofSqFt: 2400,
      pitchFactor: 1.15,
      laborRatePerHour: 68,
      shinglePricePerSquare: 125,
      underlaymentRollPrice: 65,
      dripEdgePricePerLf: 2.5,
      ridgeCapPricePerLf: 6,
    },
    inputFields: [
      { key: "roofSqFt", label: "Roof footprint (sq ft)", type: "number", min: 100, step: 50 },
      { key: "pitchFactor", label: "Pitch waste factor", type: "number", min: 1, step: 0.05 },
      { key: "shinglePricePerSquare", label: "Shingles ($/square)", type: "number", min: 0, step: 5 },
      { key: "underlaymentRollPrice", label: "Underlayment roll ($)", type: "number", min: 0, step: 5 },
      { key: "dripEdgePricePerLf", label: "Drip edge ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "ridgeCapPricePerLf", label: "Ridge cap ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  tree_care: {
    key: "tree_care",
    label: "Tree Care",
    catalogCategory: "Tree Care",
    defaultInputs: {
      treeCount: 2,
      avgHeightFt: 35,
      grindStumps: true,
      laborRatePerHour: 125,
      treeRemovalPriceEach: 650,
      chipHaulPrice: 280,
      stumpGrindPriceEach: 175,
    },
    inputFields: [
      { key: "treeCount", label: "Trees to remove/trim", type: "number", min: 1, step: 1 },
      { key: "avgHeightFt", label: "Avg height (ft)", type: "number", min: 10, step: 5 },
      { key: "grindStumps", label: "Stump grinding", type: "boolean" },
      { key: "treeRemovalPriceEach", label: "Tree service ($ each)", type: "number", min: 0, step: 25 },
      { key: "chipHaulPrice", label: "Chip & haul ($)", type: "number", min: 0, step: 25 },
      { key: "stumpGrindPriceEach", label: "Stump grind ($ each)", type: "number", min: 0, step: 25 },
      { key: "laborRatePerHour", label: "Crew labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  junk_removal: {
    key: "junk_removal",
    label: "Junk Removal / Hauling",
    catalogCategory: "Junk Removal",
    defaultInputs: {
      debrisCy: 8,
      truckLoads: 1,
      laborRatePerHour: 70,
      dumpFeePerLoad: 120,
      truckLoadPrice: 350,
    },
    inputFields: [
      { key: "debrisCy", label: "Estimated debris (CY)", type: "number", min: 1, step: 0.5 },
      { key: "truckLoads", label: "Truck loads", type: "number", min: 1, step: 1 },
      { key: "dumpFeePerLoad", label: "Disposal fee ($/load)", type: "number", min: 0, step: 10 },
      { key: "truckLoadPrice", label: "Hauling ($/load)", type: "number", min: 0, step: 25 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  remodeling: {
    key: "remodeling",
    label: "Remodeling",
    catalogCategory: "Remodeling",
    defaultInputs: {
      includeCabinets: true,
      includeCountertops: true,
      includeFlooring: true,
      roomSqFt: 180,
      cabinetLf: 14,
      countertopSqFt: 32,
      flooringSqFt: 180,
      laborRatePerHour: 78,
      cabinetPricePerLf: 285,
      countertopPricePerSqFt: 68,
      flooringPricePerSqFt: 8.5,
      demoDisposalPrice: 450,
    },
    inputFields: [
      { key: "roomSqFt", label: "Room area (sq ft)", type: "number", min: 50, step: 5 },
      { key: "cabinetLf", label: "Cabinets (LF)", type: "number", min: 0, step: 1 },
      { key: "countertopSqFt", label: "Countertops (sq ft)", type: "number", min: 0, step: 1 },
      { key: "flooringSqFt", label: "New flooring (sq ft)", type: "number", min: 0, step: 5 },
      { key: "cabinetPricePerLf", label: "Cabinets ($/LF)", type: "number", min: 0, step: 10 },
      { key: "countertopPricePerSqFt", label: "Countertops ($/sq ft)", type: "number", min: 0, step: 1 },
      { key: "flooringPricePerSqFt", label: "Flooring ($/sq ft)", type: "number", min: 0, step: 0.25 },
      { key: "demoDisposalPrice", label: "Demo & disposal ($)", type: "number", min: 0, step: 25 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
};

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function cubicYardsFromSlab({ lengthFt, widthFt, depthIn }) {
  const l = Math.max(0, num(lengthFt));
  const w = Math.max(0, num(widthFt));
  const d = Math.max(0, num(depthIn));
  if (l <= 0 || w <= 0 || d <= 0) return 0;
  return round2((l * w * (d / 12)) / 27);
}

export function rebarLinearFeet({ lengthFt, widthFt, spacingIn = 12 }) {
  const l = Math.max(0, num(lengthFt));
  const w = Math.max(0, num(widthFt));
  const spacingFt = Math.max(0.5, num(spacingIn, 12) / 12);
  if (l <= 0 || w <= 0) return 0;
  const barsAlongLength = Math.floor(w / spacingFt) + 1;
  const barsAlongWidth = Math.floor(l / spacingFt) + 1;
  return round2(barsAlongLength * l + barsAlongWidth * w);
}

export function wireMeshRolls({ areaSqFt, rollSqFt = 750, wasteFactor = 1.1 }) {
  const area = Math.max(0, num(areaSqFt));
  if (area <= 0) return 0;
  return Math.ceil((area * wasteFactor) / rollSqFt);
}

export function computeConcreteTradeEstimate(inputs = {}) {
  const lengthFt = num(inputs.lengthFt, 20);
  const widthFt = num(inputs.widthFt, 12);
  const depthIn = num(inputs.depthIn, 4);
  const areaSqFt = round2(lengthFt * widthFt);
  const cubicYards = cubicYardsFromSlab({ lengthFt, widthFt, depthIn });
  const rebarLf = rebarLinearFeet({
    lengthFt,
    widthFt,
    spacingIn: num(inputs.rebarSpacingIn, 12),
  });
  const includeMesh = inputs.includeWireMesh !== false;
  const meshRolls = includeMesh ? wireMeshRolls({ areaSqFt }) : 0;

  const concretePricePerCy = num(inputs.concretePricePerCy, 185);
  const rebarPricePerLf = num(inputs.rebarPricePerLf, 0.85);
  const meshPricePerRoll = num(inputs.meshPricePerRoll, 120);
  const laborRate = num(inputs.laborRatePerHour, 65);
  const laborHours = round2(Math.max(2, cubicYards * 1.5 + 2));

  const includeRebar = inputs.includeRebar !== false;
  const services = [
    {
      id: "concrete-ready-mix",
      name: "Ready-mix concrete",
      description: `${cubicYards} CY (${lengthFt}×${widthFt} ft @ ${depthIn}" depth)`,
      qty: cubicYards,
      unitPrice: concretePricePerCy,
      price: round2(cubicYards * concretePricePerCy),
    },
  ];

  if (includeRebar) {
    services.push({
      id: "rebar-grid",
      name: "#4 Rebar (grid)",
      description: `${rebarLf} LF @ ${num(inputs.rebarSpacingIn, 12)}" OC`,
      qty: rebarLf,
      unitPrice: rebarPricePerLf,
      price: round2(rebarLf * rebarPricePerLf),
    });
  }

  if (includeMesh && meshRolls > 0) {
    services.push({
      id: "wire-mesh",
      name: "Wire mesh (barrilla)",
      description: `~${areaSqFt} sq ft coverage`,
      qty: meshRolls,
      unitPrice: meshPricePerRoll,
      price: round2(meshRolls * meshPricePerRoll),
    });
  }

  services.push({
    id: "labor-pour-finish",
    name: "Labor — pour & finish",
    description: "Setup, pour, bull float, finish",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });

  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));

  return {
    tradeKey: "concrete",
    inputs: { lengthFt, widthFt, depthIn, areaSqFt, cubicYards, rebarLf, meshRolls },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Concrete flatwork ${lengthFt}×${widthFt} ft, ${depthIn}" slab. Includes material takeoff for CY, rebar, and ${includeMesh ? "wire mesh" : "no mesh"}.`,
  };
}

export function computeDrywallTradeEstimate(inputs = {}) {
  const wallSqFt = num(inputs.wallSqFt, 400);
  const ceilingSqFt = num(inputs.ceilingSqFt, 0);
  const sheetW = num(inputs.sheetWidthFt, 4);
  const sheetH = num(inputs.sheetHeightFt, 8);
  const sheetArea = Math.max(1, sheetW * sheetH);
  const wastePct = num(inputs.wastePct, 12);
  const totalSqFt = wallSqFt + ceilingSqFt;
  const sheets = Math.ceil((totalSqFt * (1 + wastePct / 100)) / sheetArea);

  const compoundBuckets = Math.max(1, Math.ceil(totalSqFt * 0.002));
  const tapeRolls = Math.max(1, Math.ceil(totalSqFt / 500));
  const screwBoxes = Math.max(1, Math.ceil(totalSqFt / 1000));

  const sheetPrice = num(inputs.sheetPrice, 14);
  const compoundBucketPrice = num(inputs.compoundBucketPrice, 18);
  const tapeRollPrice = num(inputs.tapeRollPrice, 8);
  const screwBoxPrice = num(inputs.screwBoxPrice, 12);
  const laborRate = num(inputs.laborRatePerHour, 55);
  const laborHours = round2(Math.max(4, totalSqFt / 40));

  const services = [
    {
      id: "drywall-sheets",
      name: "Drywall sheets",
      description: `${sheetW}×${sheetH} ft (${wastePct}% waste)`,
      qty: sheets,
      unitPrice: sheetPrice,
      price: round2(sheets * sheetPrice),
    },
    {
      id: "joint-compound",
      name: "Joint compound (5 gal)",
      qty: compoundBuckets,
      unitPrice: compoundBucketPrice,
      price: round2(compoundBuckets * compoundBucketPrice),
    },
    {
      id: "drywall-tape",
      name: "Paper tape rolls",
      qty: tapeRolls,
      unitPrice: tapeRollPrice,
      price: round2(tapeRolls * tapeRollPrice),
    },
    {
      id: "drywall-screws",
      name: "Drywall screw boxes",
      qty: screwBoxes,
      unitPrice: screwBoxPrice,
      price: round2(screwBoxes * screwBoxPrice),
    },
    {
      id: "labor-hang-finish",
      name: "Labor — hang & finish",
      qty: laborHours,
      unitPrice: laborRate,
      price: round2(laborHours * laborRate),
    },
  ];

  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));

  return {
    tradeKey: "drywall",
    inputs: { wallSqFt, ceilingSqFt, totalSqFt, sheets },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Drywall scope ~${totalSqFt} sq ft (walls ${wallSqFt}, ceiling ${ceilingSqFt}). Materials: sheets, mud, tape, screws.`,
  };
}

function serviceRow(id, name, description, qty, unitPrice) {
  const q = num(qty);
  const u = num(unitPrice);
  return {
    id,
    name,
    description: description || "",
    qty: round2(q),
    unitPrice: round2(u),
    price: round2(q * u),
  };
}

function landscapeModuleEnabled(inputs, enableKey, legacyQty = 0) {
  if (enableKey && inputs[enableKey] === false) return false;
  if (enableKey && inputs[enableKey] === true) return true;
  return legacyQty > 0;
}

export function computeLandscapingTradeEstimate(inputs = {}) {
  const lawnSqFt = num(inputs.lawnSqFt, 0);
  const sodSqFt = num(inputs.sodSqFt, 0);
  const mulchCy = num(inputs.mulchCy, 0);
  const paverSqFt = num(inputs.paverSqFt, 0);
  const plantCount = num(inputs.plantCount, 0);
  const lightFixtureCount = num(inputs.lightFixtureCount, 0);
  const irrigationZones = num(inputs.irrigationZones, 0);
  const laborRate = num(inputs.laborRatePerHour, 50);
  const fabricRolls = paverSqFt > 0 ? Math.ceil((paverSqFt * 1.1) / 400) : 0;

  const useLawn = landscapeModuleEnabled(inputs, "includeLawn", lawnSqFt);
  const useSod = landscapeModuleEnabled(inputs, "includeSod", sodSqFt);
  const useMulch = landscapeModuleEnabled(inputs, "includeMulch", mulchCy);
  const usePavers = landscapeModuleEnabled(inputs, "includePavers", paverSqFt);
  const usePlants = landscapeModuleEnabled(inputs, "includePlants", plantCount);
  const useLighting = landscapeModuleEnabled(inputs, "includeLighting", lightFixtureCount);
  const useIrrigation = landscapeModuleEnabled(inputs, "includeIrrigation", irrigationZones);

  let laborHours = 0;
  const services = [];

  if (useLawn && lawnSqFt > 0) {
    const visits = Math.max(1, num(inputs.mowingVisits, 1));
    services.push(
      serviceRow(
        "lawn-maintenance",
        "Lawn mowing & edging",
        `${lawnSqFt} sq ft, ${visits} visit(s)`,
        visits,
        num(inputs.mowingPricePerVisit, 85),
      ),
    );
    laborHours += visits * 1.25;
  }
  if (useSod && sodSqFt > 0) {
    services.push(
      serviceRow(
        "sod",
        "Sod pallets / rolls",
        `${sodSqFt} sq ft new turf`,
        sodSqFt,
        num(inputs.sodPricePerSqFt, 0.45),
      ),
    );
    laborHours += sodSqFt / 300;
  }
  if (useMulch && mulchCy > 0) {
    services.push(
      serviceRow(
        "mulch",
        "Hardwood mulch",
        `${mulchCy} CY bed coverage`,
        mulchCy,
        num(inputs.mulchPricePerCy, 55),
      ),
    );
    laborHours += mulchCy * 0.75;
  }
  if (usePavers && paverSqFt > 0) {
    services.push(
      serviceRow(
        "pavers",
        "Paver material",
        `${paverSqFt} sq ft patio/walk`,
        paverSqFt,
        num(inputs.paverPricePerSqFt, 14),
      ),
    );
    if (fabricRolls > 0) {
      services.push(
        serviceRow(
          "landscape-fabric",
          "Landscape fabric rolls",
          "Under paver base separation",
          fabricRolls,
          num(inputs.fabricRollPrice, 45),
        ),
      );
    }
    laborHours += paverSqFt / 35;
  }
  if (usePlants && plantCount > 0) {
    services.push(
      serviceRow(
        "plants",
        "Plants & shrubs",
        "Material + layout per count",
        plantCount,
        num(inputs.plantPriceEach, 45),
      ),
    );
    laborHours += plantCount * 0.35;
  }
  if (useLighting && lightFixtureCount > 0) {
    services.push(
      serviceRow(
        "landscape-lighting",
        "Landscape lighting fixtures",
        "Low-voltage LED fixtures",
        lightFixtureCount,
        num(inputs.lightFixturePrice, 120),
      ),
    );
    laborHours += lightFixtureCount * 0.5;
  }
  if (useIrrigation && irrigationZones > 0) {
    services.push(
      serviceRow(
        "irrigation",
        "Irrigation zone install",
        "Valves, heads, and controller per zone",
        irrigationZones,
        num(inputs.irrigationZonePrice, 350),
      ),
    );
    laborHours += irrigationZones * 2;
  }

  laborHours = round2(Math.max(services.length ? 4 : 0, laborHours));
  if (laborHours > 0) {
    services.push({
      id: "labor-landscape",
      name: "Labor — install",
      description: "Grading, install, and finish landscape scope",
      qty: laborHours,
      unitPrice: laborRate,
      price: round2(laborHours * laborRate),
    });
  }

  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "landscaping_hardscaping",
    inputs: {
      lawnSqFt,
      sodSqFt,
      mulchCy,
      paverSqFt,
      plantCount,
      lightFixtureCount,
      irrigationZones,
      fabricRolls,
    },
    laborHours,
    services,
    subtotal,
    scopeNotes:
      "Landscape scope: " +
      [
        useLawn && lawnSqFt ? `lawn ${lawnSqFt} sq ft` : null,
        useSod && sodSqFt ? `sod ${sodSqFt} sq ft` : null,
        useMulch && mulchCy ? `mulch ${mulchCy} CY` : null,
        usePavers && paverSqFt ? `pavers ${paverSqFt} sq ft` : null,
        usePlants && plantCount ? `${plantCount} plants` : null,
        useLighting && lightFixtureCount ? `${lightFixtureCount} lights` : null,
        useIrrigation && irrigationZones ? `${irrigationZones} irrigation zones` : null,
      ]
        .filter(Boolean)
        .join(", ") +
      ".",
  };
}

export function computeCleaningTradeEstimate(inputs = {}) {
  const floorSqFt = num(inputs.floorSqFt, 1800);
  const bathrooms = num(inputs.bathrooms, 2);
  const kitchenDeep = inputs.kitchenDeepClean !== false;
  const laborRate = num(inputs.laborRatePerHour, 42);
  const laborHours = round2(
    Math.max(3, floorSqFt / 500 + bathrooms * 0.75 + (kitchenDeep ? 1 : 0)),
  );
  const services = [
    serviceRow(
      "cleaning-supplies",
      "Professional cleaning supplies",
      "Solutions, cloths, PPE for job",
      1,
      num(inputs.suppliesKitPrice, 35),
    ),
    {
      id: "labor-cleaning",
      name: "Labor — deep clean",
      description: `${floorSqFt} sq ft, ${bathrooms} bath${bathrooms === 1 ? "" : "s"}`,
      qty: laborHours,
      unitPrice: laborRate,
      price: round2(laborHours * laborRate),
    },
  ];
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "cleaning",
    inputs: { floorSqFt, bathrooms, kitchenDeep },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Cleaning scope ~${floorSqFt} sq ft with ${bathrooms} bathrooms${kitchenDeep ? " and kitchen deep clean" : ""}.`,
  };
}

export function computeGeneralTradeEstimate(inputs = {}) {
  const projectSqFt = num(inputs.projectSqFt, 400);
  const weeks = num(inputs.projectWeeks, 2);
  const dumpsters = num(inputs.dumpsterCount, 1);
  const laborRate = num(inputs.laborRatePerHour, 85);
  const laborHours = round2(Math.max(16, weeks * 16 + projectSqFt / 50));
  const services = [
    serviceRow(
      "permits",
      "Permits & inspection fees",
      "Municipal permit allowance",
      1,
      num(inputs.permitFee, 450),
    ),
    serviceRow(
      "protection",
      "Dust protection & temp barriers",
      "Floor protection, zip walls, signage",
      1,
      num(inputs.protectionMaterialsPrice, 280),
    ),
  ];
  if (dumpsters > 0) {
    services.push(
      serviceRow(
        "dumpster",
        "Construction dumpster",
        `${dumpsters} rental period(s)`,
        dumpsters,
        num(inputs.dumpsterPrice, 550),
      ),
    );
  }
  services.push({
    id: "labor-gc",
    name: "Labor — GC supervision",
    description: "Coordination, site management, quality control",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "general",
    inputs: { projectSqFt, weeks, dumpsters },
    laborHours,
    services,
    subtotal,
    scopeNotes: `GC project ~${projectSqFt} sq ft, ${weeks} week schedule. Includes permits, protection, and supervision labor.`,
  };
}

export function computeElectricalTradeEstimate(inputs = {}) {
  const circuits = num(inputs.circuitCount, 4);
  const wireLf = num(inputs.wireRunLf, 120);
  const outlets = num(inputs.outletCount, 8);
  const panelUpgrade = inputs.panelUpgrade === true;
  const laborRate = num(inputs.laborRatePerHour, 95);
  const laborHours = round2(Math.max(4, circuits * 1.5 + wireLf / 40 + outlets * 0.25));
  const services = [
    serviceRow(
      "romex-wire",
      "NM-B copper wire",
      `${wireLf} LF homerun & branch`,
      wireLf,
      num(inputs.wirePricePerLf, 1.25),
    ),
    serviceRow(
      "devices",
      "Outlets / switches",
      `${outlets} devices`,
      outlets,
      num(inputs.outletPrice, 18),
    ),
    serviceRow(
      "breakers",
      "Circuit breakers",
      `${circuits} circuits`,
      circuits,
      num(inputs.breakerPrice, 12),
    ),
  ];
  if (panelUpgrade) {
    services.push(
      serviceRow(
        "panel-upgrade",
        "200A panel upgrade",
        "Panel, main breaker, labeling",
        1,
        num(inputs.panelUpgradePrice, 2200),
      ),
    );
  }
  services.push({
    id: "labor-electrical",
    name: "Labor — install & test",
    description: "Rough-in, trim-out, testing",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "electrical",
    inputs: { circuits, wireLf, outlets, panelUpgrade },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Electrical: ${circuits} circuits, ${wireLf} LF wire, ${outlets} devices${panelUpgrade ? ", panel upgrade" : ""}.`,
  };
}

export function computeHvacTradeEstimate(inputs = {}) {
  const tons = num(inputs.systemTons, 3);
  const ductLf = num(inputs.ductLf, 40);
  const refLbs = num(inputs.refrigerantLbs, 6);
  const thermostat = inputs.replaceThermostat !== false;
  const laborRate = num(inputs.laborRatePerHour, 90);
  const laborHours = round2(Math.max(6, tons * 2.5 + ductLf / 15));
  const services = [
    serviceRow(
      "hvac-unit",
      "Split system equipment",
      `${tons} ton condenser + air handler`,
      tons,
      num(inputs.unitPricePerTon, 950),
    ),
    serviceRow(
      "refrigerant",
      "R-410A refrigerant",
      `${refLbs} lbs charge`,
      refLbs,
      num(inputs.refrigerantPricePerLb, 45),
    ),
  ];
  const includeDuct = inputs.includeDuctwork !== false && ductLf > 0;
  if (includeDuct) {
    services.push(
      serviceRow(
        "ductwork",
        "Duct modifications",
        `${ductLf} LF supply/return`,
        ductLf,
        num(inputs.ductPricePerLf, 18),
      ),
    );
  }
  if (thermostat) {
    services.push(
      serviceRow(
        "thermostat",
        "Programmable thermostat",
        "Install and commission",
        1,
        num(inputs.thermostatPrice, 220),
      ),
    );
  }
  services.push({
    id: "labor-hvac",
    name: "Labor — install & commission",
    description: "Set equipment, vacuum, charge, startup",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "hvac",
    inputs: { tons, ductLf, refLbs, thermostat },
    laborHours,
    services,
    subtotal,
    scopeNotes: `HVAC replacement ${tons} ton with ${ductLf} LF duct work and ${refLbs} lbs refrigerant.`,
  };
}

export function computeHandymanTradeEstimate(inputs = {}) {
  const hours = num(inputs.serviceHours, 6);
  const tasks = num(inputs.taskCount, 4);
  const laborRate = num(inputs.laborRatePerHour, 75);
  const laborHours = round2(Math.max(1, hours));
  const services = [
    serviceRow(
      "hardware-kit",
      "Fasteners & hardware kit",
      `${tasks} task allowance`,
      1,
      num(inputs.hardwareKitPrice, 45),
    ),
    serviceRow(
      "lumber-allowance",
      "Lumber / materials allowance",
      "Patch, trim, misc repairs",
      1,
      num(inputs.lumberAllowance, 120),
    ),
    {
      id: "labor-handyman",
      name: "Labor — handyman service",
      description: `${tasks} tasks, ${laborHours} hours on site`,
      qty: laborHours,
      unitPrice: laborRate,
      price: round2(laborHours * laborRate),
    },
  ];
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "handyman",
    inputs: { hours: laborHours, tasks },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Handyman visit: ${tasks} tasks, ${laborHours} labor hours with misc materials.`,
  };
}

export function computePaintingTradeEstimate(inputs = {}) {
  const wallSqFt = num(inputs.wallSqFt, 900);
  const ceilingSqFt = num(inputs.ceilingSqFt, 200);
  const coats = num(inputs.coats, 2);
  const totalSqFt = wallSqFt + ceilingSqFt;
  const coveragePerGal = 350;
  const primerGal = Math.max(1, Math.ceil(totalSqFt / (coveragePerGal * 1.1)));
  const paintGal = Math.max(1, Math.ceil((totalSqFt * coats) / coveragePerGal));
  const laborRate = num(inputs.laborRatePerHour, 55);
  const laborHours = round2(Math.max(6, totalSqFt / 175 + coats));
  const services = [
    serviceRow(
      "primer",
      "Interior primer",
      `${primerGal} gallons`,
      primerGal,
      num(inputs.primerPricePerGallon, 38),
    ),
    serviceRow(
      "finish-paint",
      "Finish paint",
      `${paintGal} gallons, ${coats} coats`,
      paintGal,
      num(inputs.paintPricePerGallon, 42),
    ),
    serviceRow(
      "prep-kit",
      "Masking & prep supplies",
      "Tape, plastic, caulk, sandpaper",
      1,
      num(inputs.prepKitPrice, 65),
    ),
    {
      id: "labor-painting",
      name: "Labor — prep & paint",
      description: `${totalSqFt} sq ft surfaces`,
      qty: laborHours,
      unitPrice: laborRate,
      price: round2(laborHours * laborRate),
    },
  ];
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "painting",
    inputs: { wallSqFt, ceilingSqFt, totalSqFt, primerGal, paintGal, coats },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Paint scope ${totalSqFt} sq ft with primer plus ${coats} finish coats.`,
  };
}

export function computePlumbingTradeEstimate(inputs = {}) {
  const fixtures = num(inputs.fixtureCount, 2);
  const pipeLf = num(inputs.supplyPipeLf, 60);
  const waterHeater = inputs.installWaterHeater === true;
  const laborRate = num(inputs.laborRatePerHour, 110);
  const laborHours = round2(Math.max(4, fixtures * 2 + pipeLf / 25 + (waterHeater ? 4 : 0)));
  const services = [
    serviceRow(
      "pipe",
      "PEX / copper pipe",
      `${pipeLf} LF supply & drain`,
      pipeLf,
      num(inputs.pipePricePerLf, 4.5),
    ),
    serviceRow(
      "fittings-kit",
      "Valves & fittings kit",
      "Shutoffs, tees, elbows, hangers",
      1,
      num(inputs.fittingsKitPrice, 85),
    ),
  ];
  if (inputs.includeFixtures !== false && fixtures > 0) {
    services.push(
      serviceRow(
        "fixtures",
        "Plumbing fixtures",
        `${fixtures} fixtures installed`,
        fixtures,
        num(inputs.fixturePrice, 285),
      ),
    );
  }
  if (waterHeater) {
    services.push(
      serviceRow(
        "water-heater",
        "Tank water heater",
        "40–50 gal install",
        1,
        num(inputs.waterHeaterPrice, 1450),
      ),
    );
  }
  services.push({
    id: "labor-plumbing",
    name: "Labor — rough-in & trim",
    description: "Install, test, cleanup",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "plumbing",
    inputs: { fixtures, pipeLf, waterHeater },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Plumbing: ${fixtures} fixtures, ${pipeLf} LF pipe${waterHeater ? ", water heater" : ""}.`,
  };
}

export function computeRoofingTradeEstimate(inputs = {}) {
  const footprint = num(inputs.roofSqFt, 2400);
  const pitchFactor = Math.max(1, num(inputs.pitchFactor, 1.15));
  const roofSqFt = round2(footprint * pitchFactor);
  const squares = round2(roofSqFt / 100);
  const perimeterLf = round2(4 * Math.sqrt(footprint));
  const ridgeLf = round2(Math.sqrt(footprint));
  const underlaymentRolls = Math.max(1, Math.ceil(roofSqFt / 400));
  const laborRate = num(inputs.laborRatePerHour, 68);
  const laborHours = round2(Math.max(16, squares * 4));
  const services = [
    serviceRow(
      "shingles",
      "Architectural shingles",
      `${squares} squares (~${roofSqFt} sq ft)`,
      squares,
      num(inputs.shinglePricePerSquare, 125),
    ),
    serviceRow(
      "underlayment",
      "Synthetic underlayment",
      `${underlaymentRolls} rolls`,
      underlaymentRolls,
      num(inputs.underlaymentRollPrice, 65),
    ),
    serviceRow(
      "drip-edge",
      "Drip edge metal",
      `${perimeterLf} LF eaves/rakes`,
      perimeterLf,
      num(inputs.dripEdgePricePerLf, 2.5),
    ),
    serviceRow(
      "ridge-cap",
      "Ridge cap shingles",
      `${ridgeLf} LF ridge`,
      ridgeLf,
      num(inputs.ridgeCapPricePerLf, 6),
    ),
    {
      id: "labor-roofing",
      name: "Labor — tear-off & install",
      description: "Remove, dry-in, install, flash",
      qty: laborHours,
      unitPrice: laborRate,
      price: round2(laborHours * laborRate),
    },
  ];
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "roofing",
    inputs: { footprint, roofSqFt, squares, perimeterLf, ridgeLf },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Roofing ~${squares} squares (${roofSqFt} sq ft with pitch factor ${pitchFactor}).`,
  };
}

export function computeTreeCareTradeEstimate(inputs = {}) {
  const trees = num(inputs.treeCount, 2);
  const height = num(inputs.avgHeightFt, 35);
  const grind = inputs.grindStumps !== false;
  const laborRate = num(inputs.laborRatePerHour, 125);
  const heightFactor = Math.max(1, height / 30);
  const laborHours = round2(Math.max(4, trees * 3 * heightFactor));
  const services = [
    serviceRow(
      "tree-service",
      "Tree removal / trim",
      `${trees} trees, avg ${height} ft`,
      trees,
      num(inputs.treeRemovalPriceEach, 650) * heightFactor,
    ),
    serviceRow(
      "chip-haul",
      "Chip & haul debris",
      "Load and haul off-site",
      1,
      num(inputs.chipHaulPrice, 280),
    ),
  ];
  if (grind) {
    services.push(
      serviceRow(
        "stump-grind",
        "Stump grinding",
        `${trees} stumps`,
        trees,
        num(inputs.stumpGrindPriceEach, 175),
      ),
    );
  }
  services.push({
    id: "labor-tree",
    name: "Labor — arborist crew",
    description: "Climb, rig, cut, cleanup",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "tree_care",
    inputs: { trees, height, grind },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Tree care: ${trees} trees (~${height} ft)${grind ? " with stump grinding" : ""}.`,
  };
}

export function computeJunkRemovalTradeEstimate(inputs = {}) {
  const debrisCy = num(inputs.debrisCy, 8);
  const loads = Math.max(1, num(inputs.truckLoads, 1));
  const laborRate = num(inputs.laborRatePerHour, 70);
  const laborHours = round2(Math.max(3, debrisCy * 0.4 + loads));
  const services = [
    serviceRow(
      "dump-fees",
      "Landfill / disposal fees",
      `${loads} load(s), ~${debrisCy} CY`,
      loads,
      num(inputs.dumpFeePerLoad, 120),
    ),
    serviceRow(
      "hauling",
      "Truck hauling",
      `${loads} truck load(s)`,
      loads,
      num(inputs.truckLoadPrice, 350),
    ),
    {
      id: "labor-junk",
      name: "Labor — load & haul",
      description: "On-site labor to load trucks",
      qty: laborHours,
      unitPrice: laborRate,
      price: round2(laborHours * laborRate),
    },
  ];
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "junk_removal",
    inputs: { debrisCy, loads },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Junk removal ~${debrisCy} CY debris across ${loads} truck load(s).`,
  };
}

export function computeRemodelingTradeEstimate(inputs = {}) {
  const roomSqFt = num(inputs.roomSqFt, 180);
  const cabinetLf = num(inputs.cabinetLf, 14);
  const counterSqFt = num(inputs.countertopSqFt, 32);
  const floorSqFt = num(inputs.flooringSqFt, 180);
  const laborRate = num(inputs.laborRatePerHour, 78);
  const laborHours = round2(
    Math.max(24, roomSqFt / 12 + cabinetLf * 1.5 + floorSqFt / 40),
  );
  const services = [
    serviceRow(
      "demo-disposal",
      "Demo & disposal",
      `Kitchen/bath demo for ~${roomSqFt} sq ft`,
      1,
      num(inputs.demoDisposalPrice, 450),
    ),
  ];
  if (inputs.includeCabinets !== false && cabinetLf > 0) {
    services.push(
      serviceRow(
        "cabinets",
        "Cabinet supply",
        `${cabinetLf} LF boxes + hardware`,
        cabinetLf,
        num(inputs.cabinetPricePerLf, 285),
      ),
    );
  }
  if (inputs.includeCountertops !== false && counterSqFt > 0) {
    services.push(
      serviceRow(
        "countertops",
        "Countertops",
        `${counterSqFt} sq ft stone/laminate`,
        counterSqFt,
        num(inputs.countertopPricePerSqFt, 68),
      ),
    );
  }
  if (inputs.includeFlooring !== false && floorSqFt > 0) {
    services.push(
      serviceRow(
        "flooring",
        "Flooring material",
        `${floorSqFt} sq ft`,
        floorSqFt,
        num(inputs.flooringPricePerSqFt, 8.5),
      ),
    );
  }
  services.push({
    id: "labor-remodel",
    name: "Labor — remodel install",
    description: "Demo coordination, set cabinets, finish",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "remodeling",
    inputs: { roomSqFt, cabinetLf, counterSqFt, floorSqFt },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Remodel ~${roomSqFt} sq ft: cabinets ${cabinetLf} LF, counters ${counterSqFt} sq ft, flooring ${floorSqFt} sq ft.`,
  };
}

const TRADE_COMPUTE_FN = {
  concrete: computeConcreteTradeEstimate,
  drywall: computeDrywallTradeEstimate,
  landscaping_hardscaping: computeLandscapingTradeEstimate,
  cleaning: computeCleaningTradeEstimate,
  general: computeGeneralTradeEstimate,
  electrical: computeElectricalTradeEstimate,
  hvac: computeHvacTradeEstimate,
  handyman: computeHandymanTradeEstimate,
  painting: computePaintingTradeEstimate,
  plumbing: computePlumbingTradeEstimate,
  roofing: computeRoofingTradeEstimate,
  tree_care: computeTreeCareTradeEstimate,
  junk_removal: computeJunkRemovalTradeEstimate,
  remodeling: computeRemodelingTradeEstimate,
};

export function listTradeEstimateTemplates() {
  return Object.values(TRADE_TEMPLATE_REGISTRY).map((t) => ({
    key: t.key,
    label: t.label,
    inputFields: t.inputFields,
    scopeModules: buildScopeModulesForTrade(t.key, t.inputFields),
    defaultInputs: t.defaultInputs,
  }));
}

export function computeTradeEstimate(tradeKey, inputs = {}) {
  const key = String(tradeKey || "").trim().toLowerCase();
  const def = TRADE_TEMPLATE_REGISTRY[key];
  if (!def) {
    throw new Error(`No estimate template for trade: ${tradeKey}`);
  }
  const merged = {
    ...def.defaultInputs,
    ...sanitizeTradeEstimateInputs(inputs),
  };
  const compute = TRADE_COMPUTE_FN[key];
  if (!compute) {
    throw new Error(`Template not implemented: ${tradeKey}`);
  }
  return compute(merged);
}

export function buildCatalogRowsForTrade(tradeKey) {
  const key = String(tradeKey || "").trim().toLowerCase();
  const def = TRADE_TEMPLATE_REGISTRY[key];
  if (!def) return [];
  const sample = computeTradeEstimate(key, {});
  return sample.services.map((row) => ({
    name: row.name,
    description: row.description || row.name,
    category: def.catalogCategory,
    unit: row.qty && row.qty !== 1 ? "unit" : "service",
    priceMin: row.unitPrice,
    priceMax: row.unitPrice,
    materials: row.description || "",
  }));
}