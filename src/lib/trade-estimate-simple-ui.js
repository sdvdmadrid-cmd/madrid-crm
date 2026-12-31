/**
 * What each trade's calculator shows: one main block, short optional modules
 * behind Include, and a collapsed rates block.
 *
 * The layout is also the rule for what counts. A field that is not showing,
 * because its module is off or another "Price by" choice is selected, is zeroed
 * before the quote is computed. A trade only ever sees its own modules.
 *
 * Field keys can carry a condition: "dumpsterPrice@includeTearOff" shows only
 * while that Include is on, "men@priceBy=hour" only for that choice.
 */

import { extraEnteredQtyFields } from "./trade-estimate-entered-qty.js";
import { TRADE_OPTIONS } from "./trade-estimate-options.js";

function parseField(spec) {
  const [key, condition] = spec.split("@");
  if (!condition) return { key, showWhen: null };
  const [flag, values] = condition.split("=");
  return { key, showWhen: values ? { key: flag, values: values.split(",") } : { key: flag } };
}

function main(id, label, specs) {
  return { id, label, optional: false, enableKey: null, collapsed: false, on: true, specs };
}

function extra(id, label, enableKey, specs = [], { on = false } = {}) {
  return { id, label, optional: true, enableKey, collapsed: true, on, specs };
}

function rates(label, specs) {
  return { id: "rates", label, optional: false, enableKey: null, collapsed: true, on: true, specs };
}

const ON = { on: true };
const CREW = ["laborRatePerHour", "men", "laborHours"];
const CREW_BY_HOUR = CREW.map((key) => `${key}@priceBy=hour`);

const BASE_LAYOUT = {
  concrete: [
    main("slab", "Slab size", ["lengthFt", "widthFt", "depthIn", ...CREW]),
    extra("base", "Base & forms", "includeForms", ["formLumberLf", "gravelBaseTons"], ON),
    extra("mesh", "Wire mesh", "includeWireMesh", [], ON),
    extra("rebar", "Rebar grid", "includeRebar", ["rebarSpacingIn"], ON),
    extra("joints", "Joints & cure", "includeJoints", ["expansionJointLf", "controlJointLf"], ON),
    extra("vapor", "Vapor barrier", "includeVaporBarrier"),
    extra("pump", "Concrete pump", "includePump", ["pumpFee"]),
    rates("Material rates", [
      "concretePricePerCy",
      "meshPricePerRoll@includeWireMesh",
      "rebarPricePerLf@includeRebar",
      "formLumberPricePerLf@includeForms",
      "gravelPricePerTon@includeForms",
      "vaporBarrierPricePerSqFt@includeVaporBarrier",
      "expansionJointPricePerLf@includeJoints",
      "sawCutPricePerLf@includeJoints",
      "curingCompoundPrice@includeJoints",
    ]),
  ],
  drywall: [
    main("areas", "Walls & ceilings", ["wallSqFt", "ceilingSqFt", ...CREW]),
    extra("bead", "Corner bead", "includeCornerBead", ["cornerBeadLf"], ON),
    extra("mr", "Moisture-resistant board", "includeMoistureBoard", ["moistureResistantSheets"]),
    extra("texture", "Texture", "includeTexture"),
    rates("Material rates", [
      "sheetPrice",
      "compoundBucketPrice",
      "tapeRollPrice",
      "screwBoxPrice",
      "cornerBeadPricePerLf@includeCornerBead",
      "moistureSheetPrice@includeMoistureBoard",
      "texturePricePerSqFt@includeTexture",
    ]),
  ],
  landscaping_hardscaping: [
    main("job", "Landscape job", CREW),
    extra("mulch", "Mulch & beds", "includeMulch", ["mulchCy"], ON),
    extra("plants", "Plants & trees", "includePlants", ["plantCount"]),
    extra("sod", "New sod", "includeSod", ["sodSqFt"]),
    extra("soil", "Soil, edging & drain", "includeSoilWork", ["topsoilCy", "bedEdgingLf", "drainLf"]),
    extra("pavers", "Pavers", "includePavers", ["paverSqFt"]),
    extra("lighting", "Lighting", "includeLighting", ["lightFixtureCount"]),
    extra("irrigation", "Irrigation zones", "includeIrrigation", ["irrigationZones"]),
    extra("lawn", "Lawn mowing", "includeLawn", ["mowingVisits"]),
    rates("Material rates", [
      "mulchPricePerCy@includeMulch",
      "plantPriceEach@includePlants",
      "sodPricePerSqFt@includeSod",
      "topsoilPricePerCy@includeSoilWork",
      "bedEdgingPricePerLf@includeSoilWork",
      "drainPricePerLf@includeSoilWork",
      "paverPricePerSqFt@includePavers",
      "fabricRollPrice@includePavers",
      "lightFixturePrice@includeLighting",
      "irrigationZonePrice@includeIrrigation",
      "mowingPricePerVisit@includeLawn",
    ]),
  ],
  cleaning: [
    main("floors", "Home / office size", [
      "priceBy",
      "floorSqFt@priceBy=sqft",
      "bathrooms@priceBy=sqft",
      "bedrooms@priceBy=sqft",
      "visitCount@priceBy=sqft",
      ...CREW_BY_HOUR,
    ]),
    extra("kitchen", "Kitchen deep clean", "kitchenDeepClean"),
    extra("oven", "Oven interior", "includeOven", ["ovenPrice"]),
    extra("fridge", "Refrigerator interior", "includeFridge", ["fridgePrice"]),
    extra("glass", "Interior glass", "includeInteriorGlass", ["interiorGlassCount"]),
    extra("commercial", "Commercial restock", "commercialVisit"),
    rates("Cleaning rates", [
      "cleanPricePerSqFt@priceBy=sqft",
      "bathroomPriceEach@priceBy=sqft",
      "bedroomPriceEach@priceBy=sqft",
      "suppliesKitPrice",
      "interiorGlassPriceEach@includeInteriorGlass",
    ]),
  ],
  general: [
    main("project", "Project size", ["projectSqFt", "projectWeeks", ...CREW]),
    extra("site", "Dumpster & permits", "includeSiteLogistics", ["dumpsterCount", "permitFee", "extraDumpLoads"], ON),
    extra("temps", "Temporary facilities", "includeTempFacilities", ["tempToiletWeeks", "scaffoldDays"]),
    rates("Project rates", [
      "buildOutPricePerSqFt",
      "managementPricePerWeek",
      "dumpsterPrice@includeSiteLogistics",
      "protectionMaterialsPrice@includeSiteLogistics",
      "dumpFeePerLoad@includeSiteLogistics",
      "tempToiletPricePerWeek@includeTempFacilities",
      "tempPowerAllowance@includeTempFacilities",
      "scaffoldPricePerDay@includeTempFacilities",
    ]),
  ],
  electrical: [
    main("circuits", "Circuits & devices", ["circuitCount", "outletCount", "wireRunLf", ...CREW]),
    extra("panel", "Panel upgrade", "panelUpgrade", ["panelUpgradePrice"]),
    extra("extras", "GFCI, detectors & conduit", "includeElectricalExtras", ["gfciCount", "detectorCount", "conduitLf", "boxCount"]),
    rates("Material rates", [
      "wirePricePerLf",
      "outletPrice",
      "breakerPrice",
      "gfciPrice@includeElectricalExtras",
      "detectorPrice@includeElectricalExtras",
      "conduitPricePerLf@includeElectricalExtras",
      "boxPrice@includeElectricalExtras",
    ]),
  ],
  hvac: [
    main("equipment", "Replacement system", ["systemTons", "refrigerantLbs", ...CREW]),
    extra("hookup", "Line set, disconnect & condensate", "includeHvacHookup", ["linesetLf", "disconnectCount", "condensateLf"]),
    extra("duct", "Duct rework", "includeDuctwork", ["ductLf"]),
    extra("pad", "Pad & filters", "includePad", ["filterCount"]),
    extra("controls", "Thermostat", "replaceThermostat", ["thermostatPrice"]),
    rates("Equipment rates", [
      "unitPricePerTon",
      "refrigerantPricePerLb",
      "linesetPricePerLf@includeHvacHookup",
      "disconnectPrice@includeHvacHookup",
      "condensatePricePerLf@includeHvacHookup",
      "ductPricePerLf@includeDuctwork",
      "padPrice@includePad",
      "filterPrice@includePad",
    ]),
  ],
  handyman: [
    main("visit", "Visit", ["tripCharge", "laborRatePerHour", "men", "serviceHours"]),
    extra("materials", "Materials allowance", "includeHandymanMaterials", ["lumberAllowance", "hardwareKitPrice"], ON),
    extra("extras", "Caulk, hardware & patch", "includeHandymanExtras", ["caulkTubes", "doorHardwareCount"]),
    rates("Material rates", [
      "caulkPrice@includeHandymanExtras",
      "doorHardwarePrice@includeHandymanExtras",
      "patchKitPrice@includeHandymanExtras",
    ]),
  ],
  painting: [
    main("surfaces", "Interior paint", ["wallSqFt", "ceilingSqFt", "coats", ...CREW]),
    extra("trim", "Trim & doors", "includePaintTrim", ["trimLf", "doorCount", "caulkTubes"], ON),
    extra("exterior", "Exterior elevations", "includeExterior", ["exteriorSqFt"]),
    rates("Paint rates", [
      "paintPricePerGallon",
      "primerPricePerGallon",
      "prepKitPrice",
      "trimPaintPricePerLf@includePaintTrim",
      "doorPaintPrice@includePaintTrim",
      "caulkPrice@includePaintTrim",
    ]),
  ],
  plumbing: [
    main("rough", "Pipe work", ["supplyPipeLf", "drainPipeLf", ...CREW]),
    extra("fixtures", "Fixtures", "includeFixtures", ["fixtureCount", "shutoffCount", "trapCount"], ON),
    extra("waterHeater", "Water heater", "installWaterHeater", ["waterHeaterPrice"]),
    extra("camera", "Drain camera", "includeCamera", ["cameraPrice"]),
    rates("Material rates", [
      "pipePricePerLf",
      "drainPipePricePerLf",
      "fittingsKitPrice",
      "fixturePrice@includeFixtures",
      "shutoffPrice@includeFixtures",
      "trapPrice@includeFixtures",
    ]),
  ],
  roofing: [
    main("roof", "Roof size", ["roofSqFt", "pitchFactor", ...CREW]),
    extra("tearoff", "Tear-off & dumpster", "includeTearOff", ["dumpsterCount"], ON),
    extra("details", "Ice barrier, flashing & nails", "includeRoofDetails", ["iceWaterRolls", "flashingLf", "nailBoxCount"]),
    rates("Material rates", [
      "shinglePricePerSquare",
      "underlaymentRollPrice",
      "dripEdgePricePerLf",
      "ridgeCapPricePerLf",
      "dumpsterPrice@includeTearOff",
      "iceWaterRollPrice@includeRoofDetails",
      "flashingPricePerLf@includeRoofDetails",
      "nailBoxPrice@includeRoofDetails",
    ]),
  ],
  tree_care: [
    main("trees", "Tree work", ["treeCount", "pruneCount", "avgHeightFt"]),
    main("crew", "Extra crew hours", ["laborRatePerHour", "climbers", "climbHours", "men", "groundHours"]),
    extra("haul", "Chip & haul", "includeChipHaul", ["haulLoads"], ON),
    extra("stumps", "Stump grinding", "grindStumps", ["stumpCount"]),
    extra("cables", "Cables / braces", "includeCables", ["cableCount"]),
    rates("Job rates", [
      "treeRemovalPriceEach",
      "prunePriceEach",
      "chipHaulPrice@includeChipHaul",
      "stumpGrindPriceEach@grindStumps",
      "cablePriceEach@includeCables",
    ]),
  ],
  semi_hauling: [
    main("haul", "Material, truck & loads", ["materialType", "truckType", "loadCount", "loadedMiles", "cubicYards", "tons", "laborRatePerHour", "laborHours"]),
    extra("miles", "Return empty miles", "includeSemiEmptyMiles", ["emptyMiles"], ON),
    extra("sites", "Load site, dump site & tipping", "includeSemiDumpFees", ["loadSiteType", "dumpSiteType", "dumpFeePerTon"], ON),
    extra("minimum", "Minimum load & mobilization", "includeSemiMinimum", ["minimumLoads", "mobilizationFee"], ON),
    extra("hourly", "Hourly truck, wait, night / weekend", "includeSemiHourly", ["truckHours", "waitHours", "nightWeekend"]),
    extra("travel", "Travel time: yard or shop to first load, and last unload back to the yard", "includeSemiTravelTime", ["travelHours", "laborRatePerHour"]),
    extra("surcharge", "Fuel, permits, overweight, tarping", "includeSemiSurcharges", ["fuelSurchargePct", "permitFee", "overweightFee", "tarpLoads"]),
    extra("loadout", "Loader / excavator load-out", "includeSemiLoadOut", ["loaderHours", "excavatorHours"]),
    rates("Haul rates", [
      "pricePerLoad",
      "pricePerTon",
      "pricePerCy",
      "loadedMilePrice",
      "emptyMilePrice@includeSemiEmptyMiles",
      "hourlyTruckRate@includeSemiHourly",
      "waitHourPrice@includeSemiHourly",
      "nightWeekendPct@includeSemiHourly",
      "tarpPricePerLoad@includeSemiSurcharges",
      "loaderRatePerHour@includeSemiLoadOut",
      "excavatorRatePerHour@includeSemiLoadOut",
    ]),
  ],
  junk_removal: [
    main("debris", "Load size", ["priceBy", "truckLoads@priceBy=load", "debrisCy@priceBy=cy", ...CREW]),
    extra("extras", "Appliances, mattresses & stairs", "includeJunkExtras", ["applianceCount", "mattressCount", "stairFlights"]),
    rates("Haul rates", [
      "truckLoadPrice@priceBy=load",
      "dumpFeePerLoad@priceBy=load",
      "haulPricePerCy@priceBy=cy",
      "appliancePriceEach@includeJunkExtras",
      "mattressPriceEach@includeJunkExtras",
      "stairFeePerFlight@includeJunkExtras",
    ]),
  ],
  remodeling: [
    main("room", "Room size", ["roomSqFt", ...CREW]),
    extra("cabinets", "Cabinets", "includeCabinets", ["cabinetLf"], ON),
    extra("counters", "Countertops", "includeCountertops", ["countertopSqFt"], ON),
    extra("flooring", "Flooring", "includeFlooring", ["flooringSqFt"]),
    extra("finish", "Backsplash, trim & dumpster", "includeRemodelFinish", ["backsplashSqFt", "trimLf", "dumpsterCount"]),
    rates("Material rates", [
      "demoPricePerSqFt",
      "protectionKitPrice",
      "cabinetPricePerLf@includeCabinets",
      "countertopPricePerSqFt@includeCountertops",
      "flooringPricePerSqFt@includeFlooring",
      "backsplashPricePerSqFt@includeRemodelFinish",
      "trimPricePerLf@includeRemodelFinish",
      "dumpsterPrice@includeRemodelFinish",
    ]),
  ],
  lawn_care: [
    main("mow", "Mowing", ["priceBy", "lawnSqFt@priceBy=size", "mowingVisits", "mowingPricePerVisit@priceBy=visit", ...CREW]),
    extra("edge", "Edging", "includeEdging", ["edgingLf"]),
    extra("fert", "Fertilizer", "includeFertilizer", ["fertilizerApps"]),
    extra("aerate", "Aeration", "includeAeration", ["aerationSqFt"]),
    extra("seed", "Overseed", "includeOverseed", ["seedLbs"]),
    extra("weed", "Weed control", "includeWeedControl", ["weedControlPrice"]),
    extra("seasonal", "Leaves & hedges", "includeSeasonalLawn", ["leafCleanupVisits", "hedgeTrimHours"]),
    rates("Service rates", [
      "mowingPricePer1000@priceBy=size",
      "edgingPricePerLf@includeEdging",
      "fertilizerPricePerApp@includeFertilizer",
      "aerationPricePerSqFt@includeAeration",
      "seedPricePerLb@includeOverseed",
      "leafCleanupPrice@includeSeasonalLawn",
    ]),
  ],
  appliance_repair: [
    main("call", "Service call", ["applianceCount", "diagnosticFee", "tripCharge", ...CREW]),
    extra("parts", "Replacement parts", "includeApplianceParts", ["partCount", "sealGasketCount", "beltCount", "drainPumpCount"]),
    extra("haul", "Haul away", "includeHaulAway", ["haulAwayCount"]),
    rates("Part rates", [
      "partPriceEach@includeApplianceParts",
      "sealGasketPrice@includeApplianceParts",
      "beltPrice@includeApplianceParts",
      "drainPumpPrice@includeApplianceParts",
      "haulAwayPrice@includeHaulAway",
    ]),
  ],
  carpentry: [
    main("job", "Carpentry scope", ["framingBf", "trimLf", "doorCount", ...CREW]),
    extra("extras", "Sheathing, crown & blocking", "includeCarpentryExtras", ["sheathingSheets", "crownLf", "blockingBf", "adhesiveTubes"]),
    rates("Material rates", [
      "lumberPricePerBf",
      "trimPricePerLf",
      "doorPriceEach",
      "hardwareKitPrice",
      "fastenerBoxCount",
      "fastenerBoxPrice",
      "sheathingSheetPrice@includeCarpentryExtras",
      "crownPricePerLf@includeCarpentryExtras",
      "adhesivePrice@includeCarpentryExtras",
    ]),
  ],
  carpet_cleaning: [
    main("area", "Carpet area", ["priceBy", "carpetSqFt@priceBy=sqft", "roomCount@priceBy=room", "stairFlights", ...CREW]),
    extra("furniture", "Furniture moves", "includeFurnitureMoves", ["furnitureMoves"]),
    extra("pet", "Pet treatment", "includePetTreatment", ["petTreatmentPrice"]),
    extra("deodorize", "Deodorizer", "includeDeodorizer", ["deodorizerPrice"]),
    extra("protect", "Protector", "includeProtector", ["protectorSqFt"]),
    rates("Service rates", [
      "cleaningPricePerSqFt@priceBy=sqft",
      "roomPriceEach@priceBy=room",
      "stairPricePerFlight",
      "furnitureMovePrice@includeFurnitureMoves",
      "protectorPricePerSqFt@includeProtector",
    ]),
  ],
  chimney: [
    main("sweep", "Sweep", ["flueCount", ...CREW]),
    extra("inspect", "Inspection", "includeInspection", ["inspectionPrice"], ON),
    extra("cap", "Chimney cap", "includeCap", ["capPrice"]),
    extra("liner", "Liner", "includeLiner", ["linerLf"]),
    extra("crown", "Crown repair", "includeCrownRepair", ["crownRepairPrice"]),
    extra("flash", "Flashing & dampers", "includeChimneyHardware", ["flashingLf", "damperCount"]),
    rates("Service rates", [
      "sweepPriceEach",
      "linerPricePerLf@includeLiner",
      "flashingPricePerLf@includeChimneyHardware",
      "damperPrice@includeChimneyHardware",
    ]),
  ],
  demolition: [
    main("scope", "Demo size", ["priceBy", "demoSqFt@priceBy=sqft", "debrisCy", "dumpsterCount", ...CREW_BY_HOUR]),
    extra("dust", "Dust control & blades", "includeDustControl", ["dustControlKitPrice", "sawBladeCount"], ON),
    extra("fence", "Temporary fence", "includeTempFence", ["tempFenceLf"]),
    rates("Demolition rates", [
      "demoPricePerSqFt@priceBy=sqft",
      "haulPricePerCy",
      "dumpsterPrice",
      "sawBladePrice@includeDustControl",
      "tempFencePricePerLf@includeTempFence",
    ]),
  ],
  dog_walking: [
    main("walks", "Walk schedule", ["visitCount", "dogCount", "minutesPerWalk", "pricePerWalk", "laborRatePerHour", "laborHours"]),
    extra("extras", "Bags, keys & feeding", "includeWalkExtras", ["wasteBagPacks", "keyPickupFee", "feedingVisits"]),
    rates("Add-on rates", ["extraDogPrice", "wasteBagPackPrice@includeWalkExtras", "feedingPrice@includeWalkExtras"]),
  ],
  elevator_maintenance: [
    main("pm", "Maintenance visits", ["elevatorCount", "monthlyVisits", "inspectionPrice", "laborRatePerHour", "laborHours"]),
    extra("callback", "Callbacks & wear parts", "includeElevatorCallbacks", ["callbackVisits", "partsKitPrice", "doorRollerCount", "lampCount"]),
    extra("oil", "Machine oil", "includeOilChange", ["oilPrice"]),
    rates("Part rates", [
      "callbackPrice@includeElevatorCallbacks",
      "doorRollerPrice@includeElevatorCallbacks",
      "lampPrice@includeElevatorCallbacks",
    ]),
  ],
  excavation: [
    main("earth", "Cut, fill & haul", ["priceBy", "cutCy@priceBy=cy", "machineHours@priceBy=machine", "fillCy", "haulLoads", ...CREW]),
    extra("base", "Base gravel & fabric", "includeExcavationBase", ["gravelTons", "fabricSqYd"]),
    extra("compact", "Compaction", "includeCompaction", ["compactionPrice"]),
    extra("dewater", "Dewatering", "includeDewater", ["dewaterHours"]),
    rates("Machine & material rates", [
      "cutPricePerCy@priceBy=cy",
      "machineRatePerHour@priceBy=machine",
      "fillPricePerCy",
      "haulPricePerLoad",
      "gravelPricePerTon@includeExcavationBase",
      "fabricPricePerSqYd@includeExcavationBase",
      "dewaterPricePerHour@includeDewater",
    ]),
  ],
  fencing: [
    main("run", "Fence run", ["fenceLf", "fenceHeightFt", "postCount", "gateCount", ...CREW]),
    extra("hardware", "Rails & gate hardware", "includeFenceHardware", ["railLf", "hingeKitCount", "latchCount"]),
    rates("Material rates", [
      "panelPricePerLf",
      "postPriceEach",
      "postSpacingFt",
      "concreteBagsPerPost",
      "concreteBagPrice",
      "gatePriceEach",
      "railPricePerLf@includeFenceHardware",
      "hingeKitPrice@includeFenceHardware",
      "latchPrice@includeFenceHardware",
    ]),
  ],
  flooring: [
    main("floor", "Floor area", ["floorSqFt", "wastePct", "flooringPricePerSqFt", ...CREW]),
    extra("under", "Underlayment", "includeUnderlayment", [], ON),
    extra("trim", "Prep, transitions & molding", "includeFlooringFinish", ["floorPrepSqFt", "transitionCount", "shoeMoldingLf", "adhesiveBucketCount"]),
    extra("moisture", "Moisture barrier", "includeMoistureBarrier"),
    rates("Material rates", [
      "underlaymentPricePerSqFt@includeUnderlayment",
      "floorPrepPricePerSqFt@includeFlooringFinish",
      "transitionPriceEach@includeFlooringFinish",
      "shoeMoldingPricePerLf@includeFlooringFinish",
      "adhesiveBucketPrice@includeFlooringFinish",
      "moistureBarrierPricePerSqFt@includeMoistureBarrier",
    ]),
  ],
  garage_door: [
    main("doors", "Door service", ["doorCount", "serviceCallFee", ...CREW]),
    extra("springs", "Torsion springs", "includeSpringReplace", ["springPairPrice"], ON),
    extra("hardware", "Rollers, cables & seal", "includeDoorHardware", ["rollerKitCount", "cablePairCount", "weatherSealLf"]),
    extra("opener", "Opener", "includeOpener", ["openerPrice"]),
    extra("eyes", "Photo eyes", "includePhotoEyes", ["photoEyePrice"]),
    extra("remotes", "Remotes & keypad", "includeRemotes", ["remoteCount"]),
    rates("Hardware rates", [
      "rollerHingeKitPrice@includeDoorHardware",
      "cablePairPrice@includeDoorHardware",
      "weatherSealPricePerLf@includeDoorHardware",
      "remotePrice@includeRemotes",
    ]),
  ],
  irrigation: [
    main("heads", "Zones & heads", ["zoneCount", "headCount", "valveCount", ...CREW]),
    extra("pipe", "Pipe & wire", "includeIrrigationPipe", ["pipeLf", "wireLf"], ON),
    extra("controller", "Controller", "includeController", ["controllerPrice"], ON),
    extra("rain", "Rain sensor", "includeRainSensor", ["rainSensorPrice"]),
    extra("backflow", "Backflow", "includeBackflow", ["backflowPrice"]),
    rates("Material rates", [
      "headPriceEach",
      "valvePriceEach",
      "pipePricePerLf@includeIrrigationPipe",
      "wirePricePerLf@includeIrrigationPipe",
      "fittingKitPrice@includeIrrigationPipe",
    ]),
  ],
  concierge: [
    main("visits", "Visits", ["priceBy", "visitCount", "pricePerVisit@priceBy=visit", "hoursPerVisit@priceBy=hour", "hourlyRate@priceBy=hour"]),
    extra("expenses", "Errands & mileage", "includeConciergeExpenses", ["errandAllowance", "mileage", "groceryStops"]),
    extra("wait", "Vendor wait & after hours", "includeConciergeWait", ["waitHours", "afterHoursVisits"]),
    rates("Add-on rates", [
      "mileageRate@includeConciergeExpenses",
      "groceryStopPrice@includeConciergeExpenses",
      "waitRate@includeConciergeWait",
      "afterHoursRate@includeConciergeWait",
    ]),
  ],
  locksmith: [
    main("call", "Service call", ["tripCharge", "lockCount", "laborRatePerHour", "laborHours"]),
    extra("hardware", "New hardware & keys", "includeLockHardware", ["newLockCount", "deadboltCount", "keyCopyCount"]),
    extra("lockout", "Lockout", "includeLockout", ["lockoutPrice"]),
    extra("after", "After hours", "includeAfterHours", ["afterHoursFee"]),
    rates("Lock rates", [
      "rekeyPriceEach",
      "hardwarePriceEach@includeLockHardware",
      "deadboltPrice@includeLockHardware",
      "keyCopyPrice@includeLockHardware",
    ]),
  ],
  paving: [
    main("mix", "Pave area", ["paveSqFt", "asphaltTons", ...CREW]),
    extra("base", "Base, tack, mill & edges", "includePavingBase", ["baseTons", "tackGallons", "millSqFt", "edgeLf"], ON),
    extra("seal", "Sealcoat", "includeSealcoat", ["sealcoatSqFt"]),
    rates("Material rates", [
      "asphaltPricePerTon",
      "basePricePerTon@includePavingBase",
      "tackPricePerGallon@includePavingBase",
      "millPricePerSqFt@includePavingBase",
      "edgePricePerLf@includePavingBase",
      "sealcoatPricePerSqFt@includeSealcoat",
    ]),
  ],
  pest_control: [
    main("treat", "Treatment", ["visitCount", "treatmentPricePerVisit", "laborRatePerHour", "laborHours"]),
    extra("perimeter", "Exterior perimeter & bait", "includePestPerimeter", ["perimeterLf", "baitStationCount", "glueBoardCount"]),
    extra("rodent", "Rodent", "includeRodent", ["rodentPrice"]),
    extra("wasp", "Wasp nests", "includeWasp", ["waspNestCount"]),
    extra("followUp", "Follow-up visits", "includePestFollowUp", ["monitorVisitCount"]),
    rates("Supply rates", [
      "perimeterPricePerLf@includePestPerimeter",
      "baitStationPrice@includePestPerimeter",
      "glueBoardPrice@includePestPerimeter",
      "waspPriceEach@includeWasp",
      "monitorPrice@includePestFollowUp",
    ]),
  ],
  pool_spa: [
    main("service", "Service visits", ["serviceVisits", "visitPrice", "laborRatePerHour", "laborHours"]),
    extra("spa", "Hot tub visits", "includeSpaVisits", ["spaVisitCount"]),
    extra("filter", "Filter cartridge", "includeFilterClean", ["filterCartridgePrice"]),
    extra("shock", "Shock treatment", "includeShock", ["shockBags"]),
    extra("salt", "Salt cell", "includeSaltCell", ["saltCellPrice"]),
    extra("cover", "Cover clean", "includeCoverClean", ["coverCleanPrice"]),
    rates("Chemical rates", ["chemicalKitPrice", "spaVisitPrice@includeSpaVisits", "shockBagPrice@includeShock"]),
  ],
  pressure_washing: [
    main("house", "House wash", ["surfaceSqFt", ...CREW]),
    extra("flat", "Drive / walk", "includeFlatwork", ["flatworkSqFt"]),
    extra("deck", "Deck", "includeDeck", ["deckSqFt"]),
    extra("fencewash", "Fence", "includeFenceWash", ["fenceLf"]),
    extra("soap", "Detergent & plant protection", "includeWashSupplies", ["detergentGallons", "plantProtectPrice"]),
    rates("Wash rates", [
      "houseWashPricePerSqFt",
      "flatworkPricePerSqFt@includeFlatwork",
      "deckPricePerSqFt@includeDeck",
      "fencePricePerLf@includeFenceWash",
      "detergentPricePerGallon@includeWashSupplies",
    ]),
  ],
  property_maintenance: [
    main("visit", "Visit", ["visitCount", "visitPrice", "laborRatePerHour", "men", "visitHours"]),
    extra("consumables", "Filters, lamps & supplies", "includeMaintenanceConsumables", [
      "supplyKitPrice",
      "filterCount",
      "bulbCount",
      "batteryCount",
      "weatherstripLf",
      "caulkTubes",
    ]),
    rates("Supply rates", [
      "filterPriceEach@includeMaintenanceConsumables",
      "bulbPriceEach@includeMaintenanceConsumables",
      "batteryPriceEach@includeMaintenanceConsumables",
      "weatherstripPricePerLf@includeMaintenanceConsumables",
      "caulkPrice@includeMaintenanceConsumables",
    ]),
  ],
  restoration: [
    main("dry", "Drying job", ["affectedSqFt", "dryingDays", "airMoverCount", "dehuCount", ...CREW]),
    extra("tear", "Tear-out & containment", "includeRestoTearOut", ["tearOutSqFt", "containmentKitCount", "antimicrobialGallons"]),
    extra("map", "Moisture map", "includeMoistureMap", ["moistureMapPrice"]),
    rates("Equipment rates", [
      "extractionPricePerSqFt",
      "airMoverDayPrice",
      "dehuDayPrice",
      "ppeKitPrice",
      "tearOutPricePerSqFt@includeRestoTearOut",
      "polyRollPrice@includeRestoTearOut",
      "antimicrobialPricePerGallon@includeRestoTearOut",
    ]),
  ],
  snow_removal: [
    main("plow", "Storm service", [
      "priceBy",
      "lotSqFt@priceBy=size",
      "sidewalkLf@priceBy=size",
      "stormEvents@priceBy=size,storm",
      "plowPricePerEvent@priceBy=storm",
      "sidewalkPricePerEvent@priceBy=storm",
      ...CREW_BY_HOUR,
    ]),
    extra("salt", "Ice melt & sand", "includeIceMelt", ["saltBags", "sandBags"]),
    extra("haul", "Haul snow", "includeHaulSnow", ["haulLoads"]),
    extra("after", "After-hours storms", "includeSnowAfterHours", ["afterHoursEvents"]),
    rates("Service rates", [
      "plowPricePer1000@priceBy=size",
      "sidewalkPricePerLf@priceBy=size",
      "saltBagPrice@includeIceMelt",
      "sandBagPrice@includeIceMelt",
      "haulPricePerLoad@includeHaulSnow",
      "afterHoursFee@includeSnowAfterHours",
    ]),
  ],
  tile: [
    main("tile", "Tile area", ["tileSqFt", "wastePct", "tilePricePerSqFt", ...CREW]),
    extra("set", "Backer, thinset & grout", "includeTileSetting", ["backerSheetCount", "thinsetBagCount", "groutBagCount"], ON),
    extra("trim", "Trim & sealant", "includeTileTrim", ["trimPieceCount", "sealantTubeCount"]),
    rates("Material rates", [
      "spacerBagPrice",
      "backerSheetPrice@includeTileSetting",
      "thinsetBagPrice@includeTileSetting",
      "groutBagPrice@includeTileSetting",
      "trimPiecePrice@includeTileTrim",
      "sealantPrice@includeTileTrim",
    ]),
  ],
  well_services: [
    main("job", "Well visit", ["dropPipeLf", ...CREW]),
    extra("pump", "Pump", "includePump", ["pumpPrice"], ON),
    extra("tank", "Pressure tank", "includePressureTank", ["pressureTankPrice"]),
    extra("switch", "Pressure switch & controls", "includePressureSwitch", ["pressureSwitchPrice"]),
    extra("fittings", "Pitless adapter & check valve", "includeWellFittings", ["pitlessCount", "checkValveCount"]),
    extra("chlorine", "Chlorinate", "includeChlorinate", ["chlorinatePrice"]),
    rates("Part rates", [
      "dropPipePricePerLf",
      "wireSpliceKitPrice@includePump",
      "pitlessAdapterPrice@includeWellFittings",
      "checkValvePrice@includeWellFittings",
    ]),
  ],
  window_cleaning: [
    main("glass", "Windows", ["priceBy", "windowCount@priceBy=pane", "storyCount@priceBy=pane", "pricePerPane@priceBy=pane", ...CREW_BY_HOUR]),
    extra("screens", "Screens", "includeScreens", ["screenCount"]),
    extra("tracks", "Tracks & skylights", "includeWindowTracks", ["trackCount", "skylightCount"]),
    extra("hardwater", "Hard-water stains", "includeHardWater", ["hardWaterPaneCount"]),
    rates("Add-on rates", [
      "upperStoryPct@priceBy=pane",
      "screenPriceEach@includeScreens",
      "trackPriceEach@includeWindowTracks",
      "skylightPriceEach@includeWindowTracks",
      "hardWaterPriceEach@includeHardWater",
    ]),
  ],
};

function buildLayout(tradeKey) {
  const modules = BASE_LAYOUT[tradeKey].map((item) => ({ ...item, specs: [...item.specs] }));
  const ratesIndex = modules.findIndex((item) => item.id === "rates");
  const ratesModule = modules[ratesIndex];
  const added = [];
  for (const item of TRADE_OPTIONS[tradeKey] || []) {
    let target = item.into ? modules.find((row) => row.id === item.into) : null;
    if (!target) {
      target = extra(item.id, item.label, item.enableKey);
      added.push(target);
    }
    for (const line of item.lines) {
      if (line.qtyField) {
        target.specs.push(line.qtyField.key);
        ratesModule.specs.push(`${line.rateField.key}@${target.enableKey}`);
      } else {
        target.specs.push(line.rateField.key);
      }
    }
  }
  modules.splice(ratesIndex, 0, ...added);
  return modules.map(({ specs, ...item }) => {
    const fields = specs.map(parseField);
    return { ...item, fields, fieldKeys: fields.map((field) => field.key) };
  });
}

export const TRADE_SIMPLE_SCOPE_LAYOUT = Object.fromEntries(
  Object.keys(BASE_LAYOUT).map((tradeKey) => [tradeKey, buildLayout(tradeKey)]),
);

/** Field is showing for the current Include and "Price by" choices. */
export function isFieldShown(showWhen, inputs = {}) {
  if (!showWhen) return true;
  const value = inputs[showWhen.key];
  return showWhen.values ? showWhen.values.includes(String(value)) : value === true;
}

export function isModuleIncluded(item, inputs = {}) {
  return !item.optional || !item.enableKey || inputs[item.enableKey] === true;
}

const PRICE_KEY_RE =
  /(price|Price|rate|Rate|pct|Pct|Fee$|Charge$|allowance|Allowance|spacing|Spacing|WidthFt|HeightFt|Factor|waste)/;

const TAKEOFF_PARAM_KEYS = new Set(["sheetWidthFt", "sheetHeightFt"]);

function zeroUnlistedQuantities(tradeKey, inputs) {
  const listed = new Set((TRADE_SIMPLE_SCOPE_LAYOUT[tradeKey] || []).flatMap((item) => item.fieldKeys));
  const next = { ...inputs };
  for (const [key, value] of Object.entries(next)) {
    if (listed.has(key) || TAKEOFF_PARAM_KEYS.has(key) || PRICE_KEY_RE.test(key)) continue;
    if (typeof value === "number" && value > 0) next[key] = 0;
  }
  return next;
}

/** Template defaults plus only the Include flags this trade's layout has. */
export function mergeSimpleDefaults(tradeKey, defaultInputs = {}) {
  const next = { ...defaultInputs };
  for (const field of extraEnteredQtyFields(tradeKey)) {
    if (next[field.key] == null) next[field.key] = ["men", "climbers"].includes(field.key) ? 1 : 0;
  }
  for (const item of TRADE_SIMPLE_SCOPE_LAYOUT[tradeKey] || []) {
    if (item.enableKey) next[item.enableKey] = item.on;
  }
  return zeroUnlistedQuantities(tradeKey, next);
}

/** Zero every field that is not showing, using only this trade's modules. */
export function applySimpleIncludeGates(tradeKey, rawInputs = {}) {
  const inputs = { ...rawInputs };
  const shown = new Set();
  const hidden = new Set();
  for (const item of TRADE_SIMPLE_SCOPE_LAYOUT[tradeKey] || []) {
    const included = isModuleIncluded(item, inputs);
    for (const field of item.fields) {
      (included && isFieldShown(field.showWhen, inputs) ? shown : hidden).add(field.key);
    }
  }
  for (const key of hidden) {
    if (shown.has(key)) continue;
    if (typeof inputs[key] === "boolean") inputs[key] = false;
    else if (typeof inputs[key] !== "string") inputs[key] = 0;
  }
  return inputs;
}

export function buildSimpleScopeModules(tradeKey, inputFields = []) {
  const layout = TRADE_SIMPLE_SCOPE_LAYOUT[tradeKey];
  if (!layout) return null;
  const fieldByKey = Object.fromEntries((inputFields || []).map((field) => [field.key, field]));
  return layout.map((item) => ({
    id: item.id,
    label: item.label,
    optional: item.optional,
    enableKey: item.enableKey,
    collapsed: item.collapsed,
    fields: item.fields
      .filter((field) => fieldByKey[field.key])
      .map((field) => (field.showWhen ? { ...fieldByKey[field.key], showWhen: field.showWhen } : fieldByKey[field.key])),
  }));
}

/** Fields showing in the open blocks when the calculator first loads. */
export function countVisibleSimpleFields(tradeKey, defaultInputs = {}) {
  return (TRADE_SIMPLE_SCOPE_LAYOUT[tradeKey] || [])
    .filter((item) => !item.optional && !item.collapsed)
    .reduce((sum, item) => sum + item.fields.filter((field) => isFieldShown(field.showWhen, defaultInputs)).length, 0);
}
