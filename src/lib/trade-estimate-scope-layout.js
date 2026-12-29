/**
 * Groups template input fields into expandable scope modules (per trade).
 */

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
    { id: "rebar", label: "Rebar grid", optional: true, enableKey: "includeRebar", fieldKeys: ["rebarSpacingIn"] },
    { id: "mesh", label: "Wire mesh (barrilla)", optional: true, enableKey: "includeWireMesh", fieldKeys: [] },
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
      fieldKeys: ["wallSqFt", "ceilingSqFt", "sheetWidthFt", "sheetHeightFt", "wastePct"],
    },
    {
      id: "materials",
      label: "Material pricing",
      optional: false,
      fieldKeys: ["sheetPrice", "compoundBucketPrice", "tapeRollPrice", "screwBoxPrice", "laborRatePerHour"],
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
      id: "labor",
      label: "Crew labor rate",
      optional: false,
      fieldKeys: ["laborRatePerHour"],
    },
  ],
  cleaning: [
    { id: "floors", label: "Floor plan", optional: false, fieldKeys: ["floorSqFt"] },
    {
      id: "rooms",
      label: "Rooms & add-ons",
      optional: false,
      fieldKeys: ["bathrooms", "kitchenDeepClean"],
    },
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
      fieldKeys: ["dumpsterCount", "dumpsterPrice", "permitFee", "protectionMaterialsPrice"],
    },
    { id: "labor", label: "GC labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  electrical: [
    {
      id: "circuits",
      label: "Circuits & devices",
      optional: false,
      fieldKeys: ["circuitCount", "wireRunLf", "outletCount"],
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
      fieldKeys: ["wirePricePerLf", "outletPrice", "breakerPrice", "laborRatePerHour"],
    },
  ],
  hvac: [
    {
      id: "equipment",
      label: "Equipment",
      optional: false,
      fieldKeys: ["systemTons", "refrigerantLbs"],
    },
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
      fieldKeys: ["serviceHours", "taskCount"],
    },
    {
      id: "materials",
      label: "Materials allowance",
      optional: false,
      fieldKeys: ["lumberAllowance", "hardwareKitPrice", "laborRatePerHour"],
    },
  ],
  painting: [
    {
      id: "surfaces",
      label: "Surfaces & coats",
      optional: false,
      fieldKeys: ["wallSqFt", "ceilingSqFt", "coats"],
    },
    {
      id: "materials",
      label: "Paint & prep",
      optional: false,
      fieldKeys: ["paintPricePerGallon", "primerPricePerGallon", "prepKitPrice", "laborRatePerHour"],
    },
  ],
  plumbing: [
    {
      id: "rough",
      label: "Pipe & fittings",
      optional: false,
      fieldKeys: ["supplyPipeLf", "fittingsKitPrice", "pipePricePerLf"],
    },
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
    {
      id: "materials",
      label: "Roofing materials",
      optional: false,
      fieldKeys: [
        "shinglePricePerSquare",
        "underlaymentRollPrice",
        "dripEdgePricePerLf",
        "ridgeCapPricePerLf",
        "laborRatePerHour",
      ],
    },
  ],
  tree_care: [
    {
      id: "trees",
      label: "Tree work",
      optional: false,
      fieldKeys: ["treeCount", "avgHeightFt", "treeRemovalPriceEach"],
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
      fieldKeys: ["debrisCy", "truckLoads"],
    },
    {
      id: "fees",
      label: "Disposal & hauling",
      optional: false,
      fieldKeys: ["dumpFeePerLoad", "truckLoadPrice", "laborRatePerHour"],
    },
  ],
  remodeling: [
    {
      id: "room",
      label: "Room & demo",
      optional: false,
      fieldKeys: ["roomSqFt", "demoDisposalPrice"],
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