/**
 * Groups template input fields into expandable scope modules (per trade).
 */

import { EXTRA_TRADE_SCOPE_LAYOUT } from "./trade-estimate-templates-extra.js";

const DEFAULT_LAYOUT = (fieldKeys) => [
  {
    id: "job",
    label: "Job details",
    optional: false,
    fieldKeys,
  },
];

export const TRADE_SCOPE_LAYOUT = {
  concrete: [
    { id: "slab", label: "Slab dimensions", optional: false, fieldKeys: ["lengthFt", "widthFt", "depthIn"] },
    { id: "base", label: "Base & forms", optional: true, enableKey: "includeForms", fieldKeys: ["formLumberLf", "formLumberPricePerLf", "gravelBaseTons", "gravelPricePerTon"] },
    { id: "vapor", label: "Vapor barrier", optional: true, enableKey: "includeVaporBarrier", fieldKeys: ["vaporBarrierPricePerSqFt"] },
    { id: "rebar", label: "Rebar grid", optional: true, enableKey: "includeRebar", fieldKeys: ["rebarSpacingIn"] },
    { id: "mesh", label: "Wire mesh", optional: true, enableKey: "includeWireMesh", fieldKeys: [] },
    { id: "joints", label: "Joints & cure", optional: false, fieldKeys: ["expansionJointLf", "expansionJointPricePerLf", "controlJointLf", "curingCompoundPrice"] },
    { id: "pump", label: "Concrete pump", optional: true, enableKey: "includePump", fieldKeys: ["pumpFee"] },
    {
      id: "pricing",
      label: "Material & labor rates",
      optional: false,
      fieldKeys: ["concretePricePerCy", "rebarPricePerLf", "meshPricePerRoll", "laborRatePerHour"],
    },
  ],
  drywall: [
    {
      id: "areas",
      label: "Surfaces to board",
      optional: false,
      fieldKeys: ["wallSqFt", "ceilingSqFt", "sheetWidthFt", "sheetHeightFt", "wastePct", "cornerBeadLf", "moistureResistantSheets"],
    },
    { id: "texture", label: "Texture", optional: true, enableKey: "includeTexture", fieldKeys: ["texturePricePerSqFt"] },
    {
      id: "materials",
      label: "Material pricing",
      optional: false,
      fieldKeys: ["sheetPrice", "moistureSheetPrice", "compoundBucketPrice", "tapeRollPrice", "screwBoxPrice", "cornerBeadPricePerLf", "laborRatePerHour"],
    },
  ],
  landscaping_hardscaping: [
    {
      id: "lawn",
      label: "Lawn maintenance",
      optional: true,
      enableKey: "includeLawn",
      fieldKeys: ["lawnSqFt", "mowingVisits", "mowingPricePerVisit"],
    },
    {
      id: "sod",
      label: "New sod / turf",
      optional: true,
      enableKey: "includeSod",
      fieldKeys: ["sodSqFt", "sodPricePerSqFt"],
    },
    {
      id: "mulch",
      label: "Mulch & beds",
      optional: true,
      enableKey: "includeMulch",
      fieldKeys: ["mulchCy", "mulchPricePerCy"],
    },
    {
      id: "pavers",
      label: "Pavers / hardscape",
      optional: true,
      enableKey: "includePavers",
      fieldKeys: ["paverSqFt", "paverPricePerSqFt", "fabricRollPrice"],
    },
    {
      id: "plants",
      label: "Plants & shrubs",
      optional: true,
      enableKey: "includePlants",
      fieldKeys: ["plantCount", "plantPriceEach"],
    },
    {
      id: "lighting",
      label: "Landscape lighting",
      optional: true,
      enableKey: "includeLighting",
      fieldKeys: ["lightFixtureCount", "lightFixturePrice"],
    },
    {
      id: "irrigation",
      label: "Irrigation zones",
      optional: true,
      enableKey: "includeIrrigation",
      fieldKeys: ["irrigationZones", "irrigationZonePrice"],
    },
    {
      id: "soil",
      label: "Soil, edging & drain",
      optional: false,
      fieldKeys: ["topsoilCy", "topsoilPricePerCy", "bedEdgingLf", "bedEdgingPricePerLf", "drainLf", "drainPricePerLf"],
    },
    {
      id: "labor",
      label: "Crew labor rate",
      optional: false,
      fieldKeys: ["laborRatePerHour"],
    },
  ],
  cleaning: [
    { id: "floors", label: "Floor plan", optional: false, fieldKeys: ["floorSqFt", "commercialVisit"] },
    {
      id: "rooms",
      label: "Rooms & add-ons",
      optional: false,
      fieldKeys: ["bathrooms", "bedrooms", "kitchenDeepClean"],
    },
    { id: "oven", label: "Oven interior", optional: true, enableKey: "includeOven", fieldKeys: ["ovenPrice"] },
    { id: "fridge", label: "Refrigerator interior", optional: true, enableKey: "includeFridge", fieldKeys: ["fridgePrice"] },
    { id: "glass", label: "Interior glass", optional: true, enableKey: "includeInteriorGlass", fieldKeys: ["interiorGlassCount", "interiorGlassPriceEach"] },
    {
      id: "pricing",
      label: "Supplies & labor",
      optional: false,
      fieldKeys: ["suppliesKitPrice", "laborRatePerHour"],
    },
  ],
  general: [
    {
      id: "project",
      label: "Project scope",
      optional: false,
      fieldKeys: ["projectSqFt", "projectWeeks"],
    },
    {
      id: "site",
      label: "Site logistics",
      optional: false,
      fieldKeys: ["dumpsterCount", "dumpsterPrice", "permitFee", "protectionMaterialsPrice", "extraDumpLoads", "dumpFeePerLoad"],
    },
    {
      id: "temps",
      label: "Temporary facilities",
      optional: false,
      fieldKeys: ["tempToiletWeeks", "tempToiletPricePerWeek", "tempPowerAllowance", "scaffoldDays", "scaffoldPricePerDay"],
    },
    { id: "labor", label: "GC labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  electrical: [
    {
      id: "circuits",
      label: "Circuits & devices",
      optional: false,
      fieldKeys: ["circuitCount", "wireRunLf", "outletCount", "boxCount", "gfciCount", "detectorCount", "conduitLf"],
    },
    {
      id: "panel",
      label: "Panel upgrade",
      optional: true,
      enableKey: "panelUpgrade",
      fieldKeys: ["panelUpgradePrice"],
    },
    {
      id: "pricing",
      label: "Material & labor rates",
      optional: false,
      fieldKeys: ["wirePricePerLf", "outletPrice", "breakerPrice", "boxPrice", "gfciPrice", "detectorPrice", "conduitPricePerLf", "laborRatePerHour"],
    },
  ],
  hvac: [
    {
      id: "equipment",
      label: "Equipment",
      optional: false,
      fieldKeys: ["systemTons", "refrigerantLbs", "linesetLf", "linesetPricePerLf"],
    },
    { id: "pad", label: "Pad & condensate", optional: true, enableKey: "includePad", fieldKeys: ["padPrice", "condensateLf", "condensatePricePerLf", "disconnectPrice", "filterCount", "filterPrice"] },
    {
      id: "duct",
      label: "Duct rework",
      optional: true,
      enableKey: "includeDuctwork",
      fieldKeys: ["ductLf", "ductPricePerLf"],
    },
    {
      id: "controls",
      label: "Thermostat",
      optional: true,
      enableKey: "replaceThermostat",
      fieldKeys: ["thermostatPrice"],
    },
    {
      id: "pricing",
      label: "Rates",
      optional: false,
      fieldKeys: ["unitPricePerTon", "refrigerantPricePerLb", "laborRatePerHour"],
    },
  ],
  handyman: [
    {
      id: "visit",
      label: "Visit scope",
      optional: false,
      fieldKeys: ["serviceHours", "taskCount", "tripCharge"],
    },
    {
      id: "materials",
      label: "Materials allowance",
      optional: false,
      fieldKeys: ["lumberAllowance", "hardwareKitPrice", "patchKitPrice", "caulkTubes", "caulkPrice", "doorHardwareCount", "doorHardwarePrice", "laborRatePerHour"],
    },
  ],
  painting: [
    {
      id: "surfaces",
      label: "Surfaces & coats",
      optional: false,
      fieldKeys: ["wallSqFt", "ceilingSqFt", "coats", "trimLf", "doorCount", "caulkTubes"],
    },
    { id: "exterior", label: "Exterior elevations", optional: true, enableKey: "includeExterior", fieldKeys: ["exteriorSqFt"] },
    {
      id: "materials",
      label: "Paint & prep",
      optional: false,
      fieldKeys: ["paintPricePerGallon", "primerPricePerGallon", "prepKitPrice", "trimPaintPricePerLf", "doorPaintPrice", "caulkPrice", "laborRatePerHour"],
    },
  ],
  plumbing: [
    {
      id: "rough",
      label: "Pipe & fittings",
      optional: false,
      fieldKeys: ["supplyPipeLf", "drainPipeLf", "fittingsKitPrice", "pipePricePerLf", "drainPipePricePerLf", "shutoffCount", "shutoffPrice", "trapCount", "trapPrice"],
    },
    { id: "camera", label: "Drain camera", optional: true, enableKey: "includeCamera", fieldKeys: ["cameraPrice"] },
    {
      id: "fixtures",
      label: "Fixtures",
      optional: true,
      enableKey: "includeFixtures",
      fieldKeys: ["fixtureCount", "fixturePrice"],
    },
    {
      id: "waterHeater",
      label: "Water heater",
      optional: true,
      enableKey: "installWaterHeater",
      fieldKeys: ["waterHeaterPrice"],
    },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  roofing: [
    {
      id: "roof",
      label: "Roof area",
      optional: false,
      fieldKeys: ["roofSqFt", "pitchFactor"],
    },
    { id: "tearoff", label: "Tear-off & dumpster", optional: true, enableKey: "includeTearOff", fieldKeys: ["dumpsterCount", "dumpsterPrice"] },
    {
      id: "materials",
      label: "Roofing materials",
      optional: false,
      fieldKeys: [
        "shinglePricePerSquare",
        "underlaymentRollPrice",
        "dripEdgePricePerLf",
        "ridgeCapPricePerLf",
        "iceWaterRolls",
        "iceWaterRollPrice",
        "flashingLf",
        "flashingPricePerLf",
        "nailBoxCount",
        "nailBoxPrice",
        "laborRatePerHour",
      ],
    },
  ],
  tree_care: [
    {
      id: "trees",
      label: "Tree work",
      optional: false,
      fieldKeys: ["treeCount", "avgHeightFt", "treeRemovalPriceEach", "pruneCount", "prunePriceEach", "cableCount", "cablePriceEach", "haulLoads"],
    },
    {
      id: "stumps",
      label: "Stump grinding",
      optional: true,
      enableKey: "grindStumps",
      fieldKeys: ["stumpGrindPriceEach"],
    },
    {
      id: "haul",
      label: "Chip & haul",
      optional: false,
      fieldKeys: ["chipHaulPrice", "laborRatePerHour"],
    },
  ],
  junk_removal: [
    {
      id: "debris",
      label: "Debris volume",
      optional: false,
      fieldKeys: ["debrisCy", "truckLoads", "applianceCount", "mattressCount", "stairFlights", "donationItemCount"],
    },
    {
      id: "fees",
      label: "Disposal & hauling",
      optional: false,
      fieldKeys: ["dumpFeePerLoad", "truckLoadPrice", "appliancePriceEach", "mattressPriceEach", "stairFeePerFlight", "laborRatePerHour"],
    },
  ],
  remodeling: [
    {
      id: "room",
      label: "Room & demo",
      optional: false,
      fieldKeys: ["roomSqFt", "demoDisposalPrice", "protectionKitPrice", "dumpsterCount", "dumpsterPrice", "backsplashSqFt", "backsplashPricePerSqFt", "trimLf", "trimPricePerLf"],
    },
    {
      id: "cabinets",
      label: "Cabinets",
      optional: true,
      enableKey: "includeCabinets",
      fieldKeys: ["cabinetLf", "cabinetPricePerLf"],
    },
    {
      id: "counters",
      label: "Countertops",
      optional: true,
      enableKey: "includeCountertops",
      fieldKeys: ["countertopSqFt", "countertopPricePerSqFt"],
    },
    {
      id: "flooring",
      label: "Flooring",
      optional: true,
      enableKey: "includeFlooring",
      fieldKeys: ["flooringSqFt", "flooringPricePerSqFt"],
    },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  ...EXTRA_TRADE_SCOPE_LAYOUT,
};

export function buildScopeModulesForTrade(tradeKey, inputFields = []) {
  const fieldByKey = Object.fromEntries(
    (inputFields || []).map((field) => [field.key, field]),
  );
  const layout =
    TRADE_SCOPE_LAYOUT[tradeKey] ||
    DEFAULT_LAYOUT((inputFields || []).map((f) => f.key));

  return layout.map((mod) => ({
    id: mod.id,
    label: mod.label,
    optional: Boolean(mod.optional),
    enableKey: mod.enableKey || null,
    fields: (mod.fieldKeys || [])
      .map((key) => fieldByKey[key])
      .filter(Boolean),
  }));
}