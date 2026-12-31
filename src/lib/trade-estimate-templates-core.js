/**
 * Trade-based estimate templates with material quantity calculations (client + server safe).
 */

import { buildScopeModulesForTrade } from "./trade-estimate-scope-layout.js";
import { resolveTradeProfessionKey } from "./trade-profession.js";
import {
  EXTRA_TRADE_COMPUTE_FN,
  EXTRA_TRADE_TEMPLATE_REGISTRY,
} from "./trade-estimate-templates-extra.js";
import {
  applyOverheadAndProfit,
  PRICING_INPUT_FIELDS,
  withPricingDefaults,
} from "./trade-estimate-pricing.js";
import {
  applySimpleIncludeGates,
  buildSimpleScopeModules,
  mergeSimpleDefaults,
} from "./trade-estimate-simple-ui.js";
import {
  applyEnteredLaborHours,
  extraEnteredQtyFields,
  suggestedQuantities,
} from "./trade-estimate-entered-qty.js";
import {
  computeOptionLines,
  optionDefaults,
  optionInputFields,
} from "./trade-estimate-options.js";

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
      includeForms: true,
      includeVaporBarrier: false,
      includePump: false,
      includeJoints: true,
      expansionJointLf: 32,
      controlJointLf: 24,
      formLumberLf: 64,
      gravelBaseTons: 4,
      laborRatePerHour: 65,
      concretePricePerCy: 185,
      rebarPricePerLf: 0.85,
      meshPricePerRoll: 120,
      formLumberPricePerLf: 1.15,
      vaporBarrierPricePerSqFt: 0.18,
      expansionJointPricePerLf: 1.4,
      gravelPricePerTon: 38,
      pumpFee: 450,
      curingCompoundPrice: 42,
      sawCutPricePerLf: 1.25,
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
      { key: "includeWireMesh", label: "Include wire mesh", type: "boolean" },
      { key: "includeForms", label: "Include edge forms", type: "boolean" },
      { key: "includeVaporBarrier", label: "Include vapor barrier", type: "boolean" },
      { key: "includePump", label: "Concrete pump", type: "boolean" },
      { key: "formLumberLf", label: "Form lumber (LF)", type: "number", min: 0, step: 1 },
      { key: "gravelBaseTons", label: "Gravel base (tons)", type: "number", min: 0, step: 0.5 },
      { key: "expansionJointLf", label: "Expansion joint (LF)", type: "number", min: 0, step: 1 },
      { key: "controlJointLf", label: "Control joints (LF)", type: "number", min: 0, step: 1 },
      { key: "concretePricePerCy", label: "Concrete ($/CY)", type: "number", min: 0, step: 1 },
      { key: "rebarPricePerLf", label: "Rebar ($/LF)", type: "number", min: 0, step: 0.05 },
      { key: "meshPricePerRoll", label: "Mesh roll ($)", type: "number", min: 0, step: 1 },
      { key: "formLumberPricePerLf", label: "Form lumber ($/LF)", type: "number", min: 0, step: 0.05 },
      { key: "vaporBarrierPricePerSqFt", label: "Vapor barrier ($/sq ft)", type: "number", min: 0, step: 0.01 },
      { key: "expansionJointPricePerLf", label: "Expansion joint ($/LF)", type: "number", min: 0, step: 0.05 },
      { key: "gravelPricePerTon", label: "Gravel base ($/ton)", type: "number", min: 0, step: 1 },
      { key: "pumpFee", label: "Pump fee ($)", type: "number", min: 0, step: 25 },
      { key: "curingCompoundPrice", label: "Curing compound ($)", type: "number", min: 0, step: 1 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
      { key: "sawCutPricePerLf", label: "Saw-cut joints ($/LF)", type: "number", min: 0, step: 0.05 },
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
      cornerBeadLf: 48,
      cornerBeadPricePerLf: 0.85,
      moistureResistantSheets: 4,
      moistureSheetPrice: 18,
      includeTexture: false,
      texturePricePerSqFt: 0.35,
    },
    inputFields: [
      { key: "wallSqFt", label: "Wall area (sq ft)", type: "number", min: 1, step: 1 },
      { key: "ceilingSqFt", label: "Ceiling area (sq ft)", type: "number", min: 0, step: 1 },
      { key: "sheetWidthFt", label: "Sheet width (ft)", type: "number", min: 4, step: 1 },
      { key: "sheetHeightFt", label: "Sheet height (ft)", type: "number", min: 4, step: 1 },
      { key: "wastePct", label: "Waste (%)", type: "number", min: 0, max: 30, step: 1 },
      { key: "cornerBeadLf", label: "Corner bead (LF)", type: "number", min: 0, step: 1 },
      { key: "moistureResistantSheets", label: "Moisture-resistant sheets", type: "number", min: 0, step: 1 },
      { key: "includeTexture", label: "Texture finish", type: "boolean" },
      { key: "sheetPrice", label: "Sheet ($)", type: "number", min: 0, step: 0.5 },
      { key: "moistureSheetPrice", label: "MR sheet ($)", type: "number", min: 0, step: 0.5 },
      { key: "compoundBucketPrice", label: "Mud bucket 5gal ($)", type: "number", min: 0, step: 1 },
      { key: "tapeRollPrice", label: "Tape roll ($)", type: "number", min: 0, step: 1 },
      { key: "screwBoxPrice", label: "Screw box ($)", type: "number", min: 0, step: 1 },
      { key: "cornerBeadPricePerLf", label: "Corner bead ($/LF)", type: "number", min: 0, step: 0.05 },
      { key: "texturePricePerSqFt", label: "Texture ($/sq ft)", type: "number", min: 0, step: 0.05 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
    ],
  },
  landscaping_hardscaping: {
    key: "landscaping_hardscaping",
    label: "Landscaping / Hardscaping",
    catalogCategory: "Landscaping",
    defaultInputs: {
      includeLawn: false,
      includeSod: false,
      includeMulch: true,
      includePavers: false,
      includePlants: false,
      includeLighting: false,
      includeIrrigation: false,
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
      topsoilCy: 4,
      topsoilPricePerCy: 42,
      bedEdgingLf: 60,
      bedEdgingPricePerLf: 3.5,
      drainLf: 0,
      drainPricePerLf: 6,
      laborRatePerHour: 50,
      men: 1,
      sodPricePerSqFt: 0.45,
      mulchPricePerCy: 55,
      paverPricePerSqFt: 14,
      fabricRollPrice: 45,
    },
    inputFields: [
      { key: "mowingVisits", label: "Mowing visits", type: "number", min: 0, step: 1 },
      { key: "mowingPricePerVisit", label: "Mowing ($/visit)", type: "number", min: 0, step: 5 },
      { key: "sodSqFt", label: "New sod (sq ft)", type: "number", min: 0, step: 10 },
      { key: "sodPricePerSqFt", label: "Sod ($/sq ft)", type: "number", min: 0, step: 0.05 },
      { key: "mulchCy", label: "Mulch (CY)", type: "number", min: 0, step: 0.5 },
      { key: "mulchPricePerCy", label: "Mulch ($/CY)", type: "number", min: 0, step: 1 },
      { key: "paverSqFt", label: "Paver patio or walk (sq ft)", type: "number", min: 0, step: 1 },
      { key: "paverPricePerSqFt", label: "Pavers ($/sq ft)", type: "number", min: 0, step: 0.5 },
      { key: "fabricRollPrice", label: "Landscape fabric roll ($)", type: "number", min: 0, step: 1 },
      { key: "plantCount", label: "Plants & shrubs", type: "number", min: 0, step: 1 },
      { key: "plantPriceEach", label: "Plants & shrubs ($ each)", type: "number", min: 0, step: 5 },
      { key: "lightFixtureCount", label: "Light fixtures", type: "number", min: 0, step: 1 },
      { key: "lightFixturePrice", label: "Light fixtures ($ each)", type: "number", min: 0, step: 5 },
      { key: "irrigationZones", label: "Irrigation zones", type: "number", min: 0, step: 1 },
      { key: "irrigationZonePrice", label: "Zone install ($/zone)", type: "number", min: 0, step: 25 },
      { key: "topsoilCy", label: "Topsoil (CY)", type: "number", min: 0, step: 0.5 },
      { key: "topsoilPricePerCy", label: "Topsoil ($/CY)", type: "number", min: 0, step: 1 },
      { key: "bedEdgingLf", label: "Bed edging (LF)", type: "number", min: 0, step: 1 },
      { key: "bedEdgingPricePerLf", label: "Bed edging ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "drainLf", label: "Landscape drain (LF)", type: "number", min: 0, step: 1 },
      { key: "drainPricePerLf", label: "Drain ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
      { key: "men", label: "Men", type: "number", min: 0, step: 1 },
    ],
  },
  cleaning: {
    key: "cleaning",
    label: "Cleaning Services",
    catalogCategory: "Cleaning",
    defaultInputs: {
      floorSqFt: 1800,
      bathrooms: 2,
      bedrooms: 3,
      kitchenDeepClean: true,
      includeOven: false,
      includeFridge: false,
      includeInteriorGlass: false,
      interiorGlassCount: 12,
      commercialVisit: false,
      laborRatePerHour: 42,
      suppliesKitPrice: 35,
      ovenPrice: 45,
      fridgePrice: 35,
      interiorGlassPriceEach: 4,
      priceBy: "sqft",
      visitCount: 1,
      cleanPricePerSqFt: 0.06,
      bathroomPriceEach: 15,
      bedroomPriceEach: 8,
    },
    inputFields: [
      { key: "floorSqFt", label: "Floor area (sq ft)", type: "number", min: 100, step: 50 },
      { key: "bathrooms", label: "Bathrooms", type: "number", min: 0, step: 1 },
      { key: "bedrooms", label: "Bedrooms / offices", type: "number", min: 0, step: 1 },
      { key: "kitchenDeepClean", label: "Kitchen deep clean", type: "boolean" },
      { key: "includeOven", label: "Oven interior", type: "boolean" },
      { key: "includeFridge", label: "Refrigerator interior", type: "boolean" },
      { key: "includeInteriorGlass", label: "Interior glass wipe", type: "boolean" },
      { key: "interiorGlassCount", label: "Interior glass panes", type: "number", min: 0, step: 1 },
      { key: "commercialVisit", label: "Commercial occupancy", type: "boolean" },
      { key: "suppliesKitPrice", label: "Supplies kit ($)", type: "number", min: 0, step: 5 },
      { key: "ovenPrice", label: "Oven clean ($)", type: "number", min: 0, step: 5 },
      { key: "fridgePrice", label: "Fridge clean ($)", type: "number", min: 0, step: 5 },
      { key: "interiorGlassPriceEach", label: "Interior glass ($/pane)", type: "number", min: 0, step: 0.5 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
      {
        key: "priceBy",
        label: "Price by",
        type: "select",
        options: [
          { value: "sqft", label: "Square feet (labor included)" },
          { value: "hour", label: "Hourly crew" },
        ],
      },
      { key: "visitCount", label: "Cleaning visits", type: "number", min: 0, step: 1 },
      { key: "cleanPricePerSqFt", label: "General cleaning ($/sq ft, labor included)", type: "number", min: 0, step: 0.01 },
      { key: "bathroomPriceEach", label: "Bathroom ($ each, labor included)", type: "number", min: 0, step: 1 },
      { key: "bedroomPriceEach", label: "Bedroom / office ($ each, labor included)", type: "number", min: 0, step: 1 },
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
      tempToiletWeeks: 2,
      tempToiletPricePerWeek: 125,
      tempPowerAllowance: 180,
      scaffoldDays: 0,
      scaffoldPricePerDay: 95,
      extraDumpLoads: 0,
      dumpFeePerLoad: 220,
      buildOutPricePerSqFt: 45,
      managementPricePerWeek: 950,
    },
    inputFields: [
      { key: "projectSqFt", label: "Project area (sq ft)", type: "number", min: 50, step: 10 },
      { key: "projectWeeks", label: "Duration (weeks)", type: "number", min: 1, step: 1 },
      { key: "dumpsterCount", label: "Dumpsters", type: "number", min: 0, step: 1 },
      { key: "permitFee", label: "Permits / fees ($)", type: "number", min: 0, step: 50 },
      { key: "dumpsterPrice", label: "Dumpster ($ each)", type: "number", min: 0, step: 25 },
      { key: "protectionMaterialsPrice", label: "Dust protection kit ($)", type: "number", min: 0, step: 25 },
      { key: "tempToiletWeeks", label: "Temp toilet (weeks)", type: "number", min: 0, step: 1 },
      { key: "tempToiletPricePerWeek", label: "Temp toilet ($/week)", type: "number", min: 0, step: 5 },
      { key: "tempPowerAllowance", label: "Temp power allowance ($)", type: "number", min: 0, step: 10 },
      { key: "scaffoldDays", label: "Scaffold rental (days)", type: "number", min: 0, step: 1 },
      { key: "scaffoldPricePerDay", label: "Scaffold ($/day)", type: "number", min: 0, step: 5 },
      { key: "extraDumpLoads", label: "Extra dump loads", type: "number", min: 0, step: 1 },
      { key: "dumpFeePerLoad", label: "Extra dump fee ($/load)", type: "number", min: 0, step: 10 },
      { key: "laborRatePerHour", label: "GC labor ($/hr)", type: "number", min: 0, step: 1 },
      { key: "buildOutPricePerSqFt", label: "Build-out ($/sq ft, labor included)", type: "number", min: 0, step: 1 },
      { key: "managementPricePerWeek", label: "Project management ($/week)", type: "number", min: 0, step: 25 },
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
      boxCount: 10,
      boxPrice: 3.5,
      gfciCount: 2,
      gfciPrice: 22,
      detectorCount: 3,
      detectorPrice: 38,
      conduitLf: 0,
      conduitPricePerLf: 1.8,
    },
    inputFields: [
      { key: "circuitCount", label: "New circuits", type: "number", min: 0, step: 1 },
      { key: "wireRunLf", label: "Wire run (LF)", type: "number", min: 0, step: 5 },
      { key: "outletCount", label: "Devices (outlets/switches)", type: "number", min: 0, step: 1 },
      { key: "boxCount", label: "Device / junction boxes", type: "number", min: 0, step: 1 },
      { key: "gfciCount", label: "GFCI / AFCI devices", type: "number", min: 0, step: 1 },
      { key: "detectorCount", label: "Smoke / CO detectors", type: "number", min: 0, step: 1 },
      { key: "conduitLf", label: "EMT / conduit (LF)", type: "number", min: 0, step: 5 },
      { key: "panelUpgrade", label: "200A panel upgrade", type: "boolean" },
      { key: "wirePricePerLf", label: "Romex 12/2 ($/LF)", type: "number", min: 0, step: 0.05 },
      { key: "outletPrice", label: "Device ($ each)", type: "number", min: 0, step: 1 },
      { key: "breakerPrice", label: "Breaker ($ each)", type: "number", min: 0, step: 1 },
      { key: "boxPrice", label: "Box ($ each)", type: "number", min: 0, step: 0.25 },
      { key: "gfciPrice", label: "GFCI/AFCI ($ each)", type: "number", min: 0, step: 1 },
      { key: "detectorPrice", label: "Detector ($ each)", type: "number", min: 0, step: 1 },
      { key: "conduitPricePerLf", label: "Conduit ($/LF)", type: "number", min: 0, step: 0.1 },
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
      includeDuctwork: false,
      refrigerantLbs: 6,
      replaceThermostat: false,
      laborRatePerHour: 90,
      unitPricePerTon: 950,
      ductPricePerLf: 18,
      refrigerantPricePerLb: 45,
      thermostatPrice: 220,
      includePad: false,
      padPrice: 85,
      condensateLf: 20,
      condensatePricePerLf: 2.4,
      disconnectPrice: 65,
      filterCount: 2,
      filterPrice: 18,
      linesetLf: 25,
      linesetPricePerLf: 12,
      disconnectCount: 1,
    },
    inputFields: [
      { key: "systemTons", label: "System size (tons)", type: "number", min: 1.5, step: 0.5 },
      { key: "ductLf", label: "Duct rework (LF)", type: "number", min: 0, step: 5 },
      { key: "refrigerantLbs", label: "Refrigerant (lbs)", type: "number", min: 0, step: 1 },
      { key: "replaceThermostat", label: "Smart thermostat", type: "boolean" },
      { key: "includePad", label: "Condenser pad", type: "boolean" },
      { key: "condensateLf", label: "Condensate line (LF)", type: "number", min: 0, step: 1 },
      { key: "filterCount", label: "Filters", type: "number", min: 0, step: 1 },
      { key: "linesetLf", label: "Line set (LF)", type: "number", min: 0, step: 1 },
      { key: "unitPricePerTon", label: "Equipment ($/ton)", type: "number", min: 0, step: 25 },
      { key: "ductPricePerLf", label: "Duct ($/LF)", type: "number", min: 0, step: 1 },
      { key: "refrigerantPricePerLb", label: "Refrigerant ($/lb)", type: "number", min: 0, step: 1 },
      { key: "thermostatPrice", label: "Thermostat ($)", type: "number", min: 0, step: 10 },
      { key: "padPrice", label: "Condenser pad ($)", type: "number", min: 0, step: 5 },
      { key: "condensatePricePerLf", label: "Condensate ($/LF)", type: "number", min: 0, step: 0.1 },
      { key: "disconnectPrice", label: "Disconnect ($ each)", type: "number", min: 0, step: 5 },
      { key: "filterPrice", label: "Filter ($)", type: "number", min: 0, step: 1 },
      { key: "linesetPricePerLf", label: "Line set ($/LF)", type: "number", min: 0, step: 0.5 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
      { key: "disconnectCount", label: "Disconnects", type: "number", min: 0, step: 1 },
    ],
  },
  handyman: {
    key: "handyman",
    label: "Handyman",
    catalogCategory: "Handyman",
    defaultInputs: {
      serviceHours: 0,
      lumberAllowance: 120,
      hardwareKitPrice: 45,
      laborRatePerHour: 75,
      tripCharge: 65,
      caulkTubes: 3,
      caulkPrice: 7,
      doorHardwareCount: 2,
      doorHardwarePrice: 28,
      patchKitPrice: 22,
    },
    inputFields: [
      { key: "serviceHours", label: "Labor hours", type: "number", min: 1, step: 0.5 },
      { key: "tripCharge", label: "Trip / minimum ($)", type: "number", min: 0, step: 5 },
      { key: "lumberAllowance", label: "Lumber allowance ($)", type: "number", min: 0, step: 10 },
      { key: "hardwareKitPrice", label: "Fasteners/hardware kit ($)", type: "number", min: 0, step: 5 },
      { key: "caulkTubes", label: "Caulk / sealant tubes", type: "number", min: 0, step: 1 },
      { key: "caulkPrice", label: "Caulk tube ($)", type: "number", min: 0, step: 0.5 },
      { key: "doorHardwareCount", label: "Door hardware sets", type: "number", min: 0, step: 1 },
      { key: "doorHardwarePrice", label: "Door hardware ($/set)", type: "number", min: 0, step: 1 },
      { key: "patchKitPrice", label: "Patch / filler kit ($)", type: "number", min: 0, step: 1 },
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
      trimLf: 80,
      trimPaintPricePerLf: 1.8,
      doorCount: 4,
      doorPaintPrice: 55,
      caulkTubes: 4,
      caulkPrice: 6.5,
      includeExterior: false,
      exteriorSqFt: 1200,
    },
    inputFields: [
      { key: "wallSqFt", label: "Wall area (sq ft)", type: "number", min: 1, step: 10 },
      { key: "ceilingSqFt", label: "Ceiling area (sq ft)", type: "number", min: 0, step: 10 },
      { key: "coats", label: "Finish coats", type: "number", min: 1, max: 4, step: 1 },
      { key: "trimLf", label: "Trim / casing (LF)", type: "number", min: 0, step: 5 },
      { key: "doorCount", label: "Doors to paint", type: "number", min: 0, step: 1 },
      { key: "caulkTubes", label: "Painter caulk tubes", type: "number", min: 0, step: 1 },
      { key: "includeExterior", label: "Exterior elevations", type: "boolean" },
      { key: "exteriorSqFt", label: "Exterior area (sq ft)", type: "number", min: 0, step: 10 },
      { key: "paintPricePerGallon", label: "Finish paint ($/gal)", type: "number", min: 0, step: 1 },
      { key: "primerPricePerGallon", label: "Primer ($/gal)", type: "number", min: 0, step: 1 },
      { key: "prepKitPrice", label: "Masking & prep kit ($)", type: "number", min: 0, step: 5 },
      { key: "trimPaintPricePerLf", label: "Trim paint ($/LF, labor included)", type: "number", min: 0, step: 0.1 },
      { key: "doorPaintPrice", label: "Door paint ($ each, labor included)", type: "number", min: 0, step: 5 },
      { key: "caulkPrice", label: "Caulk tube ($)", type: "number", min: 0, step: 0.25 },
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
      drainPipeLf: 40,
      drainPipePricePerLf: 3.8,
      shutoffCount: 4,
      shutoffPrice: 14,
      includeCamera: false,
      cameraPrice: 185,
      trapCount: 2,
      trapPrice: 18,
    },
    inputFields: [
      { key: "fixtureCount", label: "Fixtures (sink/toilet/tub)", type: "number", min: 0, step: 1 },
      { key: "supplyPipeLf", label: "Supply pipe (LF)", type: "number", min: 0, step: 5 },
      { key: "drainPipeLf", label: "Drain / vent pipe (LF)", type: "number", min: 0, step: 5 },
      { key: "shutoffCount", label: "Shutoff valves", type: "number", min: 0, step: 1 },
      { key: "trapCount", label: "Traps", type: "number", min: 0, step: 1 },
      { key: "installWaterHeater", label: "Water heater install", type: "boolean" },
      { key: "includeCamera", label: "Drain camera inspection", type: "boolean" },
      { key: "fixturePrice", label: "Fixture avg ($ each)", type: "number", min: 0, step: 25 },
      { key: "pipePricePerLf", label: "PEX/pipe ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "drainPipePricePerLf", label: "DWV pipe ($/LF)", type: "number", min: 0, step: 0.1 },
      { key: "shutoffPrice", label: "Shutoff ($)", type: "number", min: 0, step: 1 },
      { key: "trapPrice", label: "Trap ($)", type: "number", min: 0, step: 1 },
      { key: "waterHeaterPrice", label: "Water heater ($)", type: "number", min: 0, step: 50 },
      { key: "fittingsKitPrice", label: "Valves & fittings kit ($)", type: "number", min: 0, step: 5 },
      { key: "cameraPrice", label: "Camera inspection ($)", type: "number", min: 0, step: 10 },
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
      iceWaterRolls: 2,
      iceWaterRollPrice: 95,
      flashingLf: 24,
      flashingPricePerLf: 4.5,
      nailBoxCount: 3,
      nailBoxPrice: 42,
      includeTearOff: true,
      dumpsterCount: 1,
      dumpsterPrice: 525,
    },
    inputFields: [
      { key: "roofSqFt", label: "Roof footprint (sq ft)", type: "number", min: 100, step: 50 },
      { key: "pitchFactor", label: "Pitch waste factor", type: "number", min: 1, step: 0.05 },
      { key: "includeTearOff", label: "Tear-off existing roof", type: "boolean" },
      { key: "iceWaterRolls", label: "Ice & water rolls", type: "number", min: 0, step: 1 },
      { key: "flashingLf", label: "Flashing (LF)", type: "number", min: 0, step: 1 },
      { key: "nailBoxCount", label: "Coil nail boxes", type: "number", min: 0, step: 1 },
      { key: "dumpsterCount", label: "Dumpsters", type: "number", min: 0, step: 1 },
      { key: "shinglePricePerSquare", label: "Shingles ($/square)", type: "number", min: 0, step: 5 },
      { key: "underlaymentRollPrice", label: "Underlayment roll ($)", type: "number", min: 0, step: 5 },
      { key: "dripEdgePricePerLf", label: "Drip edge ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "ridgeCapPricePerLf", label: "Ridge cap ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "iceWaterRollPrice", label: "Ice & water roll ($)", type: "number", min: 0, step: 5 },
      { key: "flashingPricePerLf", label: "Flashing ($/LF)", type: "number", min: 0, step: 0.25 },
      { key: "nailBoxPrice", label: "Nail box ($)", type: "number", min: 0, step: 1 },
      { key: "dumpsterPrice", label: "Dumpster ($)", type: "number", min: 0, step: 25 },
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
      pruneCount: 1,
      prunePriceEach: 275,
      cableCount: 1,
      cablePriceEach: 185,
      haulLoads: 1,
      stumpCount: 0,
      climbHours: 0,
      groundHours: 0,
    },
    inputFields: [
      { key: "treeCount", label: "Trees to remove", type: "number", min: 0, step: 1 },
      { key: "avgHeightFt", label: "Avg height (ft)", type: "number", min: 10, step: 5 },
      { key: "pruneCount", label: "Trees to prune", type: "number", min: 0, step: 1 },
      { key: "cableCount", label: "Cables / braces", type: "number", min: 0, step: 1 },
      { key: "haulLoads", label: "Chip haul loads", type: "number", min: 0, step: 1 },
      { key: "grindStumps", label: "Stump grinding", type: "boolean" },
      { key: "stumpCount", label: "Stumps to grind", type: "number", min: 0, step: 1 },
      { key: "climbHours", label: "Climb & cut hours", type: "number", min: 0, step: 0.25 },
      { key: "groundHours", label: "Ground crew hours", type: "number", min: 0, step: 0.25 },
      { key: "treeRemovalPriceEach", label: "Tree removal ($ each)", type: "number", min: 0, step: 25 },
      { key: "prunePriceEach", label: "Prune ($ each)", type: "number", min: 0, step: 25 },
      { key: "cablePriceEach", label: "Cable / brace ($)", type: "number", min: 0, step: 10 },
      { key: "chipHaulPrice", label: "Chip & haul ($/load)", type: "number", min: 0, step: 25 },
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
      applianceCount: 1,
      appliancePriceEach: 45,
      mattressCount: 0,
      mattressPriceEach: 35,
      stairFlights: 0,
      stairFeePerFlight: 25,
      priceBy: "load",
      haulPricePerCy: 48,
    },
    inputFields: [
      { key: "debrisCy", label: "Debris (CY)", type: "number", min: 1, step: 0.5 },
      { key: "truckLoads", label: "Truck loads", type: "number", min: 1, step: 1 },
      { key: "applianceCount", label: "Appliances to haul", type: "number", min: 0, step: 1 },
      { key: "mattressCount", label: "Mattresses", type: "number", min: 0, step: 1 },
      { key: "stairFlights", label: "Stair carries (flights)", type: "number", min: 0, step: 1 },
      { key: "dumpFeePerLoad", label: "Disposal fee ($/load)", type: "number", min: 0, step: 10 },
      { key: "truckLoadPrice", label: "Hauling ($/load)", type: "number", min: 0, step: 25 },
      { key: "appliancePriceEach", label: "Appliance haul ($)", type: "number", min: 0, step: 5 },
      { key: "mattressPriceEach", label: "Mattress haul ($)", type: "number", min: 0, step: 5 },
      { key: "stairFeePerFlight", label: "Stair fee ($/flight)", type: "number", min: 0, step: 5 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
      {
        key: "priceBy",
        label: "Price by",
        type: "select",
        options: [
          { value: "load", label: "Truck load" },
          { value: "cy", label: "Cubic yard" },
        ],
      },
      { key: "haulPricePerCy", label: "Haul & disposal ($/CY)", type: "number", min: 0, step: 1 },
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
      backsplashSqFt: 28,
      backsplashPricePerSqFt: 18,
      trimLf: 40,
      trimPricePerLf: 3.2,
      protectionKitPrice: 85,
      dumpsterCount: 1,
      dumpsterPrice: 525,
      demoPricePerSqFt: 2.5,
    },
    inputFields: [
      { key: "roomSqFt", label: "Room area (sq ft)", type: "number", min: 50, step: 5 },
      { key: "cabinetLf", label: "Cabinets (LF)", type: "number", min: 0, step: 1 },
      { key: "countertopSqFt", label: "Countertops (sq ft)", type: "number", min: 0, step: 1 },
      { key: "flooringSqFt", label: "New flooring (sq ft)", type: "number", min: 0, step: 5 },
      { key: "backsplashSqFt", label: "Backsplash (sq ft)", type: "number", min: 0, step: 1 },
      { key: "trimLf", label: "Finish trim (LF)", type: "number", min: 0, step: 1 },
      { key: "dumpsterCount", label: "Dumpsters", type: "number", min: 0, step: 1 },
      { key: "cabinetPricePerLf", label: "Cabinets ($/LF)", type: "number", min: 0, step: 10 },
      { key: "countertopPricePerSqFt", label: "Countertops ($/sq ft)", type: "number", min: 0, step: 1 },
      { key: "flooringPricePerSqFt", label: "Flooring ($/sq ft)", type: "number", min: 0, step: 0.25 },
      { key: "backsplashPricePerSqFt", label: "Backsplash ($/sq ft)", type: "number", min: 0, step: 1 },
      { key: "trimPricePerLf", label: "Trim ($/LF)", type: "number", min: 0, step: 0.1 },
      { key: "protectionKitPrice", label: "Floor / dust protection ($)", type: "number", min: 0, step: 5 },
      { key: "dumpsterPrice", label: "Dumpster ($)", type: "number", min: 0, step: 25 },
      { key: "laborRatePerHour", label: "Labor ($/hr)", type: "number", min: 0, step: 1 },
      { key: "demoPricePerSqFt", label: "Demo & disposal ($/sq ft)", type: "number", min: 0, step: 0.25 },
    ],
  },
  ...EXTRA_TRADE_TEMPLATE_REGISTRY,
};

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function num(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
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
  const includeForms = inputs.includeForms !== false;
  const includeVapor = inputs.includeVaporBarrier === true;
  const includePump = inputs.includePump === true;
  const formLumberLf = num(inputs.formLumberLf, round2(2 * (lengthFt + widthFt)));
  const gravelTons = num(inputs.gravelBaseTons, 4);
  const expansionLf = num(inputs.expansionJointLf, 32);
  const controlLf = num(inputs.controlJointLf, 24);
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

  if (gravelTons > 0) {
    services.push(
      serviceRow("concrete-gravel-base", "Compacted gravel base", `${gravelTons} tons`, gravelTons, num(inputs.gravelPricePerTon, 38)),
    );
  }
  if (includeForms && formLumberLf > 0) {
    services.push(
      serviceRow("concrete-forms", "Form lumber & stakes", `${formLumberLf} LF edge forms`, formLumberLf, num(inputs.formLumberPricePerLf, 1.15)),
    );
  }
  if (includeVapor) {
    services.push(
      serviceRow("concrete-vapor", "Vapor barrier", `${areaSqFt} sq ft 6-mil`, areaSqFt, num(inputs.vaporBarrierPricePerSqFt, 0.18)),
    );
  }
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
      name: "Wire mesh",
      description: `~${areaSqFt} sq ft coverage`,
      qty: meshRolls,
      unitPrice: meshPricePerRoll,
      price: round2(meshRolls * meshPricePerRoll),
    });
  }

  if (expansionLf > 0) {
    services.push(
      serviceRow("concrete-expansion", "Expansion joint", `${expansionLf} LF`, expansionLf, num(inputs.expansionJointPricePerLf, 1.4)),
    );
  }
  if (controlLf > 0) {
    services.push(
      serviceRow("concrete-saw-cut", "Saw-cut control joints", `${controlLf} LF`, controlLf, num(inputs.sawCutPricePerLf, 1.25)),
    );
  }
  if (num(inputs.curingCompoundPrice, 42) > 0 && inputs.includeJoints !== false) {
    services.push(
      serviceRow("concrete-cure", "Curing compound", "Spray cure for slab", 1, num(inputs.curingCompoundPrice, 42)),
    );
  }
  if (includePump) {
    services.push(serviceRow("concrete-pump", "Concrete pump", "Line or boom pump fee", 1, num(inputs.pumpFee, 450)));
  }

  const prepHours = round2(Math.max(2, areaSqFt / 80 + formLumberLf / 20));
  const finishHours = round2(Math.max(2, cubicYards * 1.5 + 2));
  const sawHours = round2(Math.max(0.5, controlLf / 30));
  services.push({
    id: "labor-form-prep",
    name: "Labor — form, base & prep",
    description: "Excavate, base, forms, vapor, steel",
    qty: prepHours,
    unitPrice: laborRate,
    price: round2(prepHours * laborRate),
  });
  services.push({
    id: "labor-pour-finish",
    name: "Labor — pour & finish",
    description: "Setup, pour, bull float, finish",
    qty: finishHours,
    unitPrice: laborRate,
    price: round2(finishHours * laborRate),
  });
  if (controlLf > 0) {
    services.push({
      id: "labor-control-joints",
      name: "Labor — saw control joints",
      description: `${controlLf} LF joints`,
      qty: sawHours,
      unitPrice: laborRate,
      price: round2(sawHours * laborRate),
    });
  }

  const laborHoursTotal = round2(prepHours + finishHours + (controlLf > 0 ? sawHours : 0));
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));

  return {
    tradeKey: "concrete",
    inputs: { lengthFt, widthFt, depthIn, areaSqFt, cubicYards, rebarLf, meshRolls, formLumberLf, gravelTons },
    laborHours: laborHoursTotal,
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

  const compoundBuckets = Math.ceil(totalSqFt * 0.002);
  const tapeRolls = Math.ceil(totalSqFt / 500);
  const screwBoxes = Math.ceil(totalSqFt / 1000);
  const cornerBeadLf = num(inputs.cornerBeadLf, 48);
  const mrSheets = num(inputs.moistureResistantSheets, 0);

  const sheetPrice = num(inputs.sheetPrice, 14);
  const compoundBucketPrice = num(inputs.compoundBucketPrice, 18);
  const tapeRollPrice = num(inputs.tapeRollPrice, 8);
  const screwBoxPrice = num(inputs.screwBoxPrice, 12);
  const laborRate = num(inputs.laborRatePerHour, 55);
  const hangHours = round2(Math.max(3, totalSqFt / 55));
  const finishHours = round2(Math.max(3, totalSqFt / 50));
  const sandHours = round2(Math.max(1.5, totalSqFt / 90));
  const laborHours = round2(hangHours + finishHours + sandHours);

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
  ];
  if (mrSheets > 0) {
    services.push(serviceRow("drywall-mr-sheets", "Moisture-resistant sheets", `${mrSheets} sheets`, mrSheets, num(inputs.moistureSheetPrice, 18)));
  }
  if (cornerBeadLf > 0) {
    services.push(serviceRow("drywall-corner-bead", "Corner bead", `${cornerBeadLf} LF`, cornerBeadLf, num(inputs.cornerBeadPricePerLf, 0.85)));
  }
  if (inputs.includeTexture === true) {
    services.push(serviceRow("drywall-texture", "Texture coat", `${totalSqFt} sq ft`, totalSqFt, num(inputs.texturePricePerSqFt, 0.35)));
  }
  services.push(
    { id: "labor-hang", name: "Labor — hang board", qty: hangHours, unitPrice: laborRate, price: round2(hangHours * laborRate), description: "Measure, cut, screw" },
    { id: "labor-tape-mud", name: "Labor — tape & finish", qty: finishHours, unitPrice: laborRate, price: round2(finishHours * laborRate), description: "Tape, mud, second/third coat" },
    { id: "labor-sand", name: "Labor — sand & cleanup", qty: sandHours, unitPrice: laborRate, price: round2(sandHours * laborRate), description: "Sand, wipe, haul scrap" },
  );

  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));

  return {
    tradeKey: "drywall",
    inputs: { wallSqFt, ceilingSqFt, totalSqFt, sheets, cornerBeadLf, mrSheets },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Drywall scope ~${totalSqFt} sq ft (walls ${wallSqFt}, ceiling ${ceilingSqFt}). Materials: sheets, mud, tape, screws, bead.`,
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
  const mowingVisits = num(inputs.mowingVisits, 0);
  const sodSqFt = num(inputs.sodSqFt, 0);
  const mulchCy = num(inputs.mulchCy, 0);
  const paverSqFt = num(inputs.paverSqFt, 0);
  const plantCount = num(inputs.plantCount, 0);
  const lightFixtureCount = num(inputs.lightFixtureCount, 0);
  const irrigationZones = num(inputs.irrigationZones, 0);
  const topsoilCy = num(inputs.topsoilCy, 0);
  const bedEdgingLf = num(inputs.bedEdgingLf, 0);
  const drainLf = num(inputs.drainLf, 0);
  const fabricRolls = paverSqFt > 0 ? Math.ceil((paverSqFt * 1.1) / 400) : 0;

  const useLawn = landscapeModuleEnabled(inputs, "includeLawn", mowingVisits);
  const useSod = landscapeModuleEnabled(inputs, "includeSod", sodSqFt);
  const useMulch = landscapeModuleEnabled(inputs, "includeMulch", mulchCy);
  const usePavers = landscapeModuleEnabled(inputs, "includePavers", paverSqFt);
  const usePlants = landscapeModuleEnabled(inputs, "includePlants", plantCount);
  const useLighting = landscapeModuleEnabled(inputs, "includeLighting", lightFixtureCount);
  const useIrrigation = landscapeModuleEnabled(inputs, "includeIrrigation", irrigationZones);

  const services = [];

  if (useLawn && mowingVisits > 0) {
    services.push(
      serviceRow(
        "lawn-maintenance",
        "Lawn mowing & edging",
        `${mowingVisits} visit(s)`,
        mowingVisits,
        num(inputs.mowingPricePerVisit, 85),
      ),
    );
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
  }
  if (topsoilCy > 0) {
    services.push(serviceRow("topsoil", "Screened topsoil", `${topsoilCy} CY`, topsoilCy, num(inputs.topsoilPricePerCy, 42)));
  }
  if (bedEdgingLf > 0) {
    services.push(serviceRow("bed-edging", "Bed edging", `${bedEdgingLf} LF`, bedEdgingLf, num(inputs.bedEdgingPricePerLf, 3.5)));
  }
  if (drainLf > 0) {
    services.push(serviceRow("landscape-drain", "Landscape drain", `${drainLf} LF`, drainLf, num(inputs.drainPricePerLf, 6)));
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
  }

  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "landscaping_hardscaping",
    inputs: {
      mowingVisits,
      sodSqFt,
      mulchCy,
      paverSqFt,
      plantCount,
      lightFixtureCount,
      irrigationZones,
      fabricRolls,
    },
    laborHours: 0,
    services,
    subtotal,
    scopeNotes:
      "Landscape scope: " +
      [
        useLawn && mowingVisits ? `${mowingVisits} mowing visit(s)` : null,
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
  const bedrooms = num(inputs.bedrooms, 3);
  const visits = num(inputs.visitCount, 1);
  const byHour = inputs.priceBy === "hour";
  const times = visits > 1 ? ` × ${visits} visits` : "";
  const services = [
    serviceRow(
      "cleaning-general",
      "General cleaning",
      `${floorSqFt} sq ft${times}`,
      floorSqFt * visits,
      num(inputs.cleanPricePerSqFt, 0.06),
    ),
    serviceRow(
      "cleaning-bathrooms",
      "Bathroom cleaning",
      `${bathrooms} bathroom(s)${times}`,
      bathrooms * visits,
      num(inputs.bathroomPriceEach, 15),
    ),
    serviceRow(
      "cleaning-bedrooms",
      "Bedroom / office cleaning",
      `${bedrooms} room(s)${times}`,
      bedrooms * visits,
      num(inputs.bedroomPriceEach, 8),
    ),
    serviceRow(
      "cleaning-supplies",
      "Professional cleaning supplies",
      "Solutions, cloths, PPE for job",
      1,
      num(inputs.suppliesKitPrice, 35),
    ),
  ];
  if (inputs.includeOven === true) {
    services.push(serviceRow("cleaning-oven", "Oven interior clean", "Degrease racks and cavity", 1, num(inputs.ovenPrice, 45)));
  }
  if (inputs.includeFridge === true) {
    services.push(serviceRow("cleaning-fridge", "Refrigerator interior", "Shelves, drawers, seals", 1, num(inputs.fridgePrice, 35)));
  }
  if (inputs.includeInteriorGlass === true) {
    const panes = num(inputs.interiorGlassCount, 12);
    services.push(serviceRow("cleaning-interior-glass", "Interior glass wipe", `${panes} pane(s) inside only`, panes, num(inputs.interiorGlassPriceEach, 4)));
  }
  return {
    tradeKey: "cleaning",
    inputs: { floorSqFt, bathrooms, bedrooms, visits },
    laborHours: 0,
    services,
    subtotal: round2(services.reduce((s, row) => s + num(row.price), 0)),
    scopeNotes: byHour
      ? "Cleaning priced by the hour."
      : `Cleaning scope ~${floorSqFt} sq ft with ${bathrooms} bathroom(s)${times}.`,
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
      "gc-build-out",
      "Build-out",
      `${projectSqFt} sq ft`,
      projectSqFt,
      num(inputs.buildOutPricePerSqFt, 45),
    ),
    serviceRow(
      "gc-management",
      "Project management",
      `${weeks} week(s)`,
      weeks,
      num(inputs.managementPricePerWeek, 950),
    ),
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
  const toiletWeeks = num(inputs.tempToiletWeeks, weeks);
  if (toiletWeeks > 0) {
    services.push(serviceRow("temp-toilet", "Temporary toilet", `${toiletWeeks} week(s)`, toiletWeeks, num(inputs.tempToiletPricePerWeek, 125)));
  }
  const tempPower = num(inputs.tempPowerAllowance, 180);
  if (tempPower > 0) {
    services.push(serviceRow("temp-power", "Temporary power allowance", "Site power / generator hookup", 1, tempPower));
  }
  const scaffoldDays = num(inputs.scaffoldDays, 0);
  if (scaffoldDays > 0) {
    services.push(serviceRow("scaffold", "Scaffold rental", `${scaffoldDays} day(s)`, scaffoldDays, num(inputs.scaffoldPricePerDay, 95)));
  }
  const dumpLoads = num(inputs.extraDumpLoads, 0);
  if (dumpLoads > 0) {
    services.push(serviceRow("dump-fees-gc", "Dump / haul fees", `${dumpLoads} load(s)`, dumpLoads, num(inputs.dumpFeePerLoad, 220)));
  }
  const siteHours = round2(Math.max(8, weeks * 8));
  services.push({
    id: "labor-gc",
    name: "Labor — GC supervision",
    description: "Coordination, site management, quality control",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  services.push({
    id: "labor-gc-site",
    name: "Labor — site logistics",
    description: "Deliveries, protection, punch coordination",
    qty: siteHours,
    unitPrice: laborRate,
    price: round2(siteHours * laborRate),
  });
  const laborHoursTotal = round2(laborHours + siteHours);
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "general",
    inputs: { projectSqFt, weeks, dumpsters, toiletWeeks, scaffoldDays },
    laborHours: laborHoursTotal,
    services,
    subtotal,
    scopeNotes: `GC project ~${projectSqFt} sq ft, ${weeks} week schedule. Includes build-out and project management.`,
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
  const boxes = num(inputs.boxCount, 10);
  if (boxes > 0) {
    services.push(serviceRow("device-boxes", "Device / junction boxes", `${boxes} boxes`, boxes, num(inputs.boxPrice, 3.5)));
  }
  const gfci = num(inputs.gfciCount, 2);
  if (gfci > 0) {
    services.push(serviceRow("gfci-afci", "GFCI / AFCI devices", `${gfci} devices`, gfci, num(inputs.gfciPrice, 22)));
  }
  const detectors = num(inputs.detectorCount, 3);
  if (detectors > 0) {
    services.push(serviceRow("detectors", "Smoke / CO detectors", `${detectors} units`, detectors, num(inputs.detectorPrice, 38)));
  }
  const conduitLf = num(inputs.conduitLf, 0);
  if (conduitLf > 0) {
    services.push(serviceRow("conduit", "EMT / conduit", `${conduitLf} LF`, conduitLf, num(inputs.conduitPricePerLf, 1.8)));
  }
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
  const roughHours = round2(Math.max(2, circuits * 1.1 + wireLf / 50 + boxes * 0.15));
  const trimHours = round2(Math.max(1.5, outlets * 0.3 + gfci * 0.35 + detectors * 0.25));
  services.push({
    id: "labor-electrical-rough",
    name: "Labor — rough-in",
    description: "Boxes, wire, drilling, makeup",
    qty: roughHours,
    unitPrice: laborRate,
    price: round2(roughHours * laborRate),
  });
  services.push({
    id: "labor-electrical",
    name: "Labor — trim-out & test",
    description: "Devices, detectors, testing",
    qty: trimHours,
    unitPrice: laborRate,
    price: round2(trimHours * laborRate),
  });
  const laborHoursTotal = round2(roughHours + trimHours);
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "electrical",
    inputs: { circuits, wireLf, outlets, panelUpgrade, boxes, gfci, detectors, conduitLf },
    laborHours: laborHoursTotal,
    services,
    subtotal,
    scopeNotes: `Electrical: ${circuits} circuits, ${wireLf} LF wire, ${outlets} devices${panelUpgrade ? ", panel upgrade" : ""}.`,
  };
}

export function computeHvacTradeEstimate(inputs = {}) {
  const tons = num(inputs.systemTons, 3);
  const ductLf = num(inputs.ductLf, 40);
  const refLbs = num(inputs.refrigerantLbs, 6);
  const thermostat = inputs.replaceThermostat === true;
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
  const includeDuct = inputs.includeDuctwork === true && ductLf > 0;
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
  if (inputs.includePad === true) {
    services.push(serviceRow("hvac-pad", "Condenser pad", "Level pad and risers", 1, num(inputs.padPrice, 85)));
  }
  const condensateLf = num(inputs.condensateLf, 20);
  if (condensateLf > 0) {
    services.push(serviceRow("hvac-condensate", "Condensate drain", `${condensateLf} LF`, condensateLf, num(inputs.condensatePricePerLf, 2.4)));
  }
  services.push(serviceRow("hvac-disconnect", "Electrical disconnect", "Outdoor disconnect and whip allowance", num(inputs.disconnectCount, 1), num(inputs.disconnectPrice, 65)));
  const filters = num(inputs.filterCount, 2);
  if (filters > 0) {
    services.push(serviceRow("hvac-filters", "Filters", `${filters} filter(s)`, filters, num(inputs.filterPrice, 18)));
  }
  const linesetLf = num(inputs.linesetLf, 25);
  if (linesetLf > 0) {
    services.push(serviceRow("hvac-lineset", "Refrigerant line set", `${linesetLf} LF`, linesetLf, num(inputs.linesetPricePerLf, 12)));
  }
  const installHours = round2(Math.max(4, tons * 2 + ductLf / 20));
  const startupHours = round2(Math.max(1.5, tons * 0.5));
  services.push({
    id: "labor-hvac",
    name: "Labor — install",
    description: "Set equipment, braze, vacuum, duct tie-in",
    qty: installHours,
    unitPrice: laborRate,
    price: round2(installHours * laborRate),
  });
  services.push({
    id: "labor-hvac-startup",
    name: "Labor — charge & startup",
    description: "Charge, pressures, thermostat, airflow",
    qty: startupHours,
    unitPrice: laborRate,
    price: round2(startupHours * laborRate),
  });
  const laborHoursTotal = round2(installHours + startupHours);
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "hvac",
    inputs: { tons, ductLf, refLbs, thermostat, condensateLf, linesetLf },
    laborHours: laborHoursTotal,
    services,
    subtotal,
    scopeNotes: `HVAC replacement ${tons} ton${ductLf > 0 ? ` with ${ductLf} LF duct work` : ""} and ${refLbs} lbs refrigerant.`,
  };
}

export function computeHandymanTradeEstimate(inputs = {}) {
  const services = [
    serviceRow("handyman-trip", "Trip / minimum", "Service call minimum", 1, num(inputs.tripCharge, 65)),
    serviceRow(
      "hardware-kit",
      "Fasteners & hardware kit",
      "Screws, anchors, fasteners",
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
    serviceRow("handyman-patch", "Patch / filler kit", "Spackle, filler, sandpaper", 1, num(inputs.patchKitPrice, 22)),
  ];
  const caulk = num(inputs.caulkTubes, 3);
  if (caulk > 0) {
    services.push(serviceRow("handyman-caulk", "Caulk / sealant", `${caulk} tube(s)`, caulk, num(inputs.caulkPrice, 7)));
  }
  const doorHw = num(inputs.doorHardwareCount, 2);
  if (doorHw > 0) {
    services.push(serviceRow("handyman-door-hw", "Door hardware", `${doorHw} set(s)`, doorHw, num(inputs.doorHardwarePrice, 28)));
  }
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "handyman",
    inputs: { caulk, doorHw },
    laborHours: 0,
    services,
    subtotal,
    scopeNotes: "Handyman visit with misc materials.",
  };
}

export function computePaintingTradeEstimate(inputs = {}) {
  const wallSqFt = num(inputs.wallSqFt, 900);
  const ceilingSqFt = num(inputs.ceilingSqFt, 200);
  const coats = num(inputs.coats, 2);
  const totalSqFt = wallSqFt + ceilingSqFt;
  const coveragePerGal = 350;
  const primerGal = Math.ceil(totalSqFt / (coveragePerGal * 1.1));
  const paintGal = Math.ceil((totalSqFt * coats) / coveragePerGal);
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
      "Tape, plastic, sandpaper, drop cloths",
      1,
      num(inputs.prepKitPrice, 65),
    ),
  ];
  const trimLf = num(inputs.trimLf, 80);
  if (trimLf > 0) {
    services.push(serviceRow("paint-trim", "Trim / casing paint", `${trimLf} LF`, trimLf, num(inputs.trimPaintPricePerLf, 1.8)));
  }
  const doors = num(inputs.doorCount, 4);
  if (doors > 0) {
    services.push(serviceRow("paint-doors", "Door painting", `${doors} door(s)`, doors, num(inputs.doorPaintPrice, 55)));
  }
  const caulk = num(inputs.caulkTubes, 4);
  if (caulk > 0) {
    services.push(serviceRow("paint-caulk", "Painter caulk", `${caulk} tube(s)`, caulk, num(inputs.caulkPrice, 6.5)));
  }
  if (inputs.includeExterior === true) {
    const ext = num(inputs.exteriorSqFt, 0);
    if (ext > 0) {
      const extGal = Math.ceil((ext * coats) / coveragePerGal);
      services.push(serviceRow("paint-exterior", "Exterior finish paint", `${ext} sq ft, ${extGal} gal`, extGal, num(inputs.paintPricePerGallon, 42)));
    }
  }
  const prepHours = round2(Math.max(2, totalSqFt / 250 + doors * 0.25));
  const paintHours = round2(Math.max(4, totalSqFt / 175 + coats + trimLf / 40));
  services.push(
    {
      id: "labor-paint-prep",
      name: "Labor — prep & mask",
      description: "Wash, sand, caulk, mask",
      qty: prepHours,
      unitPrice: laborRate,
      price: round2(prepHours * laborRate),
    },
    {
      id: "labor-painting",
      name: "Labor — prime & paint",
      description: `${totalSqFt} sq ft surfaces`,
      qty: paintHours,
      unitPrice: laborRate,
      price: round2(paintHours * laborRate),
    },
  );
  const laborHoursTotal = round2(prepHours + paintHours);
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "painting",
    inputs: { wallSqFt, ceilingSqFt, totalSqFt, primerGal, paintGal, coats, trimLf, doors },
    laborHours: laborHoursTotal,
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
  const drainLf = num(inputs.drainPipeLf, 40);
  if (drainLf > 0) {
    services.push(serviceRow("drain-pipe", "DWV drain / vent pipe", `${drainLf} LF`, drainLf, num(inputs.drainPipePricePerLf, 3.8)));
  }
  const shutoffs = num(inputs.shutoffCount, 4);
  if (shutoffs > 0) {
    services.push(serviceRow("shutoffs", "Shutoff valves", `${shutoffs} valve(s)`, shutoffs, num(inputs.shutoffPrice, 14)));
  }
  const traps = num(inputs.trapCount, 2);
  if (traps > 0) {
    services.push(serviceRow("traps", "P-traps", `${traps} trap(s)`, traps, num(inputs.trapPrice, 18)));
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
  if (inputs.includeCamera === true) {
    services.push(serviceRow("drain-camera", "Drain camera inspection", "Video inspection and report", 1, num(inputs.cameraPrice, 185)));
  }
  const roughHours = round2(Math.max(2, pipeLf / 20 + drainLf / 18 + (waterHeater ? 2 : 0)));
  const trimHours = round2(Math.max(2, fixtures * 1.5 + shutoffs * 0.2));
  services.push(
    {
      id: "labor-plumbing-rough",
      name: "Labor — rough-in",
      description: "Supply, DWV, hangers, test",
      qty: roughHours,
      unitPrice: laborRate,
      price: round2(roughHours * laborRate),
    },
    {
      id: "labor-plumbing",
      name: "Labor — trim & fixtures",
      description: "Set fixtures, valves, cleanup",
      qty: trimHours,
      unitPrice: laborRate,
      price: round2(trimHours * laborRate),
    },
  );
  const laborHoursTotal = round2(roughHours + trimHours);
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "plumbing",
    inputs: { fixtures, pipeLf, drainLf, waterHeater, shutoffs, traps },
    laborHours: laborHoursTotal,
    services,
    subtotal,
    scopeNotes: `Plumbing: ${fixtures} fixtures, ${pipeLf} LF supply, ${drainLf} LF DWV${waterHeater ? ", water heater" : ""}.`,
  };
}

export function computeRoofingTradeEstimate(inputs = {}) {
  const footprint = num(inputs.roofSqFt, 2400);
  const pitchFactor = Math.max(1, num(inputs.pitchFactor, 1.15));
  const roofSqFt = round2(footprint * pitchFactor);
  const squares = round2(roofSqFt / 100);
  const perimeterLf = round2(4 * Math.sqrt(footprint));
  const ridgeLf = round2(Math.sqrt(footprint));
  const underlaymentRolls = Math.ceil(roofSqFt / 400);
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
  ];
  const iceRolls = num(inputs.iceWaterRolls, 2);
  if (iceRolls > 0) {
    services.push(serviceRow("ice-water", "Ice & water shield", `${iceRolls} roll(s)`, iceRolls, num(inputs.iceWaterRollPrice, 95)));
  }
  const flashingLf = num(inputs.flashingLf, 24);
  if (flashingLf > 0) {
    services.push(serviceRow("flashing", "Step / wall flashing", `${flashingLf} LF`, flashingLf, num(inputs.flashingPricePerLf, 4.5)));
  }
  const nails = num(inputs.nailBoxCount, 3);
  if (nails > 0) {
    services.push(serviceRow("roof-nails", "Coil roofing nails", `${nails} box(es)`, nails, num(inputs.nailBoxPrice, 42)));
  }
  const dumpsters = num(inputs.dumpsterCount, 1);
  if (dumpsters > 0) {
    services.push(serviceRow("roof-dumpster", "Roofing dumpster", `${dumpsters} haul(s)`, dumpsters, num(inputs.dumpsterPrice, 525)));
  }
  const tearHours = inputs.includeTearOff !== false ? round2(Math.max(6, squares * 1.5)) : 0;
  const installHours = round2(Math.max(10, squares * 3));
  if (tearHours > 0) {
    services.push({
      id: "labor-roof-tearoff",
      name: "Labor — tear-off",
      description: "Remove existing roofing and haul to dumpster",
      qty: tearHours,
      unitPrice: laborRate,
      price: round2(tearHours * laborRate),
    });
  }
  services.push({
    id: "labor-roofing",
    name: "Labor — dry-in & install",
    description: "Underlayment, flash, shingle, ridge",
    qty: installHours,
    unitPrice: laborRate,
    price: round2(installHours * laborRate),
  });
  const laborHoursTotal = round2(tearHours + installHours);
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "roofing",
    inputs: { footprint, roofSqFt, squares, perimeterLf, ridgeLf, iceRolls, flashingLf },
    laborHours: laborHoursTotal,
    services,
    subtotal,
    scopeNotes: `Roofing ~${squares} squares (${roofSqFt} sq ft with pitch factor ${pitchFactor}).`,
  };
}

export function computeTreeCareTradeEstimate(inputs = {}) {
  const trees = num(inputs.treeCount, 2);
  const height = num(inputs.avgHeightFt, 35);
  const prune = num(inputs.pruneCount, 1);
  const cables = num(inputs.cableCount, 0);
  const haulLoads = Math.max(0, num(inputs.haulLoads, 1));
  const grind = inputs.grindStumps === true;
  const stumpCount = Math.max(0, num(inputs.stumpCount, 0));
  const laborRate = num(inputs.laborRatePerHour, 125);
  const heightFactor = Math.max(1, height / 30);
  const climbHours = Math.max(0, num(inputs.climbHours, 0));
  const groundHours = Math.max(0, num(inputs.groundHours, 0));
  const laborHours = round2(climbHours + groundHours);
  const services = [];
  if (trees > 0) {
    services.push(
      serviceRow(
        "tree-service",
        "Tree removal",
        heightFactor > 1
          ? `${trees} trees, avg ${height} ft. $${num(inputs.treeRemovalPriceEach, 650)} × (${height} ft / 30 ft) = $${round2(num(inputs.treeRemovalPriceEach, 650) * heightFactor)}`
          : `${trees} trees, avg ${height} ft`,
        trees,
        num(inputs.treeRemovalPriceEach, 650) * heightFactor,
      ),
    );
  }
  if (prune > 0) {
    services.push(serviceRow("tree-prune", "Crown prune / thin", `${prune} tree(s)`, prune, num(inputs.prunePriceEach, 275)));
  }
  if (cables > 0) {
    services.push(serviceRow("tree-cable", "Cables / braces", `${cables} install(s)`, cables, num(inputs.cablePriceEach, 185)));
  }
  if (haulLoads > 0) {
    services.push(
      serviceRow(
        "chip-haul",
        "Chip & haul debris",
        `${haulLoads} load(s)`,
        haulLoads,
        num(inputs.chipHaulPrice, 280),
      ),
    );
  }
  if (grind && stumpCount > 0) {
    services.push(
      serviceRow(
        "stump-grind",
        "Stump grinding",
        `${stumpCount} stumps`,
        stumpCount,
        num(inputs.stumpGrindPriceEach, 175),
      ),
    );
  }
  if (climbHours > 0) {
    services.push({
      id: "labor-tree-climb",
      name: "Labor — climb & cut",
      description: "Climb, rig, sectional removal or prune",
      qty: climbHours,
      unitPrice: laborRate,
      price: round2(climbHours * laborRate),
    });
  }
  if (groundHours > 0) {
    services.push({
      id: "labor-tree",
      name: "Labor — ground crew",
      description: "Chip, drag, rake, haul",
      qty: groundHours,
      unitPrice: laborRate,
      price: round2(groundHours * laborRate),
    });
  }
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "tree_care",
    inputs: { trees, height, grind, prune, cables, haulLoads, stumpCount, climbHours, groundHours },
    laborHours,
    services,
    subtotal,
    scopeNotes: `Tree care: ${trees} removal(s), ${prune} prune(s) (~${height} ft)${grind && stumpCount > 0 ? ` with ${stumpCount} stump(s) ground` : ""}.`,
  };
}

export function computeJunkRemovalTradeEstimate(inputs = {}) {
  const debrisCy = num(inputs.debrisCy, 8);
  const loads = num(inputs.truckLoads, 1);
  const laborRate = num(inputs.laborRatePerHour, 70);
  const laborHours = round2(Math.max(3, debrisCy * 0.4 + loads));
  const services = [
    serviceRow(
      "dump-fees",
      "Landfill / disposal fees",
      `${loads} load(s)`,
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
    serviceRow(
      "junk-by-yard",
      "Junk haul & disposal",
      `${debrisCy} CY`,
      debrisCy,
      num(inputs.haulPricePerCy, 48),
    ),
  ];
  const appliances = num(inputs.applianceCount, 0);
  if (appliances > 0) {
    services.push(serviceRow("junk-appliances", "Appliance haul-away", `${appliances} unit(s)`, appliances, num(inputs.appliancePriceEach, 45)));
  }
  const mattresses = num(inputs.mattressCount, 0);
  if (mattresses > 0) {
    services.push(serviceRow("junk-mattress", "Mattress haul-away", `${mattresses} mattress(es)`, mattresses, num(inputs.mattressPriceEach, 35)));
  }
  const stairs = num(inputs.stairFlights, 0);
  if (stairs > 0) {
    services.push(serviceRow("junk-stairs", "Stair carry surcharge", `${stairs} flight(s)`, stairs, num(inputs.stairFeePerFlight, 25)));
  }
  services.push({
    id: "labor-junk",
    name: "Labor — load & haul",
    description: "On-site labor to load trucks",
    qty: laborHours,
    unitPrice: laborRate,
    price: round2(laborHours * laborRate),
  });
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "junk_removal",
    inputs: { debrisCy, loads, appliances, mattresses, stairs },
    laborHours,
    services,
    subtotal,
    scopeNotes: loads > 0 ? `Junk removal: ${loads} truck load(s).` : `Junk removal: ${debrisCy} CY of debris.`,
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
      `${roomSqFt} sq ft`,
      roomSqFt,
      num(inputs.demoPricePerSqFt, 2.5),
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
  const splash = num(inputs.backsplashSqFt, 28);
  if (splash > 0) {
    services.push(serviceRow("remodel-backsplash", "Backsplash", `${splash} sq ft`, splash, num(inputs.backsplashPricePerSqFt, 18)));
  }
  const trimLf = num(inputs.trimLf, 40);
  if (trimLf > 0) {
    services.push(serviceRow("remodel-trim", "Finish trim", `${trimLf} LF`, trimLf, num(inputs.trimPricePerLf, 3.2)));
  }
  services.push(serviceRow("remodel-protection", "Floor / dust protection", "Ram board, zip walls", 1, num(inputs.protectionKitPrice, 85)));
  const dumpsters = num(inputs.dumpsterCount, 1);
  if (dumpsters > 0) {
    services.push(serviceRow("remodel-dumpster", "Remodel dumpster", `${dumpsters} haul(s)`, dumpsters, num(inputs.dumpsterPrice, 525)));
  }
  const demoHours = round2(Math.max(6, roomSqFt / 20));
  const installHours = round2(Math.max(16, cabinetLf * 1.5 + floorSqFt / 40 + splash / 8));
  services.push(
    {
      id: "labor-remodel-demo",
      name: "Labor — demo & haul",
      description: "Remove existing finishes, protect site",
      qty: demoHours,
      unitPrice: laborRate,
      price: round2(demoHours * laborRate),
    },
    {
      id: "labor-remodel",
      name: "Labor — remodel install",
      description: "Set cabinets, counters, flooring, trim",
      qty: installHours,
      unitPrice: laborRate,
      price: round2(installHours * laborRate),
    },
  );
  const laborHoursTotal = round2(demoHours + installHours);
  const subtotal = round2(services.reduce((s, row) => s + num(row.price), 0));
  return {
    tradeKey: "remodeling",
    inputs: { roomSqFt, cabinetLf, counterSqFt, floorSqFt, splash, trimLf },
    laborHours: laborHoursTotal,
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
  ...EXTRA_TRADE_COMPUTE_FN,
};

function templateDefaultInputs(def) {
  const defaults = mergeSimpleDefaults(def.key, { ...def.defaultInputs, ...optionDefaults(def.key) });
  return { ...defaults, ...suggestedQuantities(def.key, defaults) };
}

export function listTradeEstimateTemplates() {
  return Object.values(TRADE_TEMPLATE_REGISTRY).map((t) => {
    const defaultInputs = withPricingDefaults(templateDefaultInputs(t));
    const extraFields = extraEnteredQtyFields(t.key).filter(
      (field) => !(t.inputFields || []).some((row) => row.key === field.key),
    );
    const inputFields = [
      ...(t.inputFields || []),
      ...optionInputFields(t.key),
      ...extraFields,
      ...PRICING_INPUT_FIELDS,
    ];
    const simpleModules = buildSimpleScopeModules(t.key, inputFields);
    return {
      key: t.key,
      label: t.label,
      catalogCategory: t.catalogCategory || t.label,
      inputFields,
      scopeModules: simpleModules || buildScopeModulesForTrade(t.key, t.inputFields),
      defaultInputs,
    };
  });
}

export function computeTradeEstimate(tradeKey, inputs = {}) {
  const raw = String(tradeKey || "").trim();
  const key = raw ? resolveTradeProfessionKey(raw) : "";
  const def = TRADE_TEMPLATE_REGISTRY[key];
  if (!def) {
    throw new Error(`No estimate template for trade: ${tradeKey}`);
  }
  const entered = sanitizeTradeEstimateInputs(inputs);
  for (const field of def.inputFields) {
    if (field.type !== "select" || entered[field.key] === undefined) continue;
    if (!field.options.some((option) => option.value === String(entered[field.key]))) delete entered[field.key];
  }
  const values = { ...templateDefaultInputs(def), ...entered };
  const merged = applySimpleIncludeGates(key, {
    ...values,
    ...suggestedQuantities(key, values, new Set(Object.keys(entered))),
  });
  const compute = TRADE_COMPUTE_FN[key];
  if (!compute) {
    throw new Error(`Template not implemented: ${tradeKey}`);
  }
  const base = compute(merged);
  const services = [...base.services, ...computeOptionLines(key, merged)];
  return applyOverheadAndProfit(applyEnteredLaborHours(key, { ...base, services }, merged), merged);
}

export function buildCatalogRowsForTrade(tradeKey) {
  const key = resolveTradeProfessionKey(tradeKey);
  const def = TRADE_TEMPLATE_REGISTRY[key];
  if (!def) return [];
  const sample = computeTradeEstimate(key, {});
  return sample.services
    .filter((row) => Number(row.unitPrice || row.price || 0) > 0)
    .map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description || row.name,
      category: def.catalogCategory,
      unit: row.qty && row.qty !== 1 ? "unit" : "service",
      priceMin: row.unitPrice,
      priceMax: row.unitPrice,
      materials: row.description || "",
    }));
}