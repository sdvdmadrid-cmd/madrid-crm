/**
 * Additional profession estimate templates announced on the public landing.
 * Each template uses only that trade's materials and labor.
 */

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function num(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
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

function laborRow(id, name, hours, rate, description) {
  return {
    id,
    name,
    description: description || "",
    qty: round2(hours),
    unitPrice: round2(rate),
    price: round2(hours * rate),
  };
}

function on(inputs, key, defaultOn = false) {
  if (inputs[key] === false) return false;
  if (inputs[key] === true) return true;
  return defaultOn;
}

function finish(tradeKey, inputs, laborHours, services, scopeNotes) {
  return {
    tradeKey,
    inputs,
    laborHours: round2(laborHours),
    services,
    subtotal: round2(services.reduce((s, row) => s + num(row.price), 0)),
    scopeNotes,
  };
}

function nField(key, label, extra = {}) {
  return {
    key,
    label,
    type: "number",
    min: extra.min ?? 0,
    step: extra.step ?? 1,
    ...(extra.max != null ? { max: extra.max } : {}),
  };
}

function bField(key, label) {
  return { key, label, type: "boolean" };
}

function sField(key, label, options) {
  return { key, label, type: "select", options };
}

const SEMI_MATERIAL_OPTIONS = [
  { value: "dirt", label: "Dirt" },
  { value: "clay", label: "Clay" },
  { value: "sand", label: "Sand" },
  { value: "gravel", label: "Gravel" },
  { value: "stone", label: "Stone" },
  { value: "asphalt_millings", label: "Asphalt millings" },
  { value: "concrete_rubble", label: "Concrete rubble" },
  { value: "topsoil", label: "Topsoil" },
  { value: "mulch", label: "Mulch" },
];

const SEMI_TRUCK_OPTIONS = [
  { value: "tandem_dump", label: "Tandem dump (12 CY / 14 ton)" },
  { value: "tri_axle", label: "Tri-axle dump (16 CY / 18 ton)" },
  { value: "super_dump", label: "Super dump (20 CY / 22 ton)" },
  { value: "semi_end_dump", label: "Semi end dump (22 CY / 24 ton)" },
  { value: "belly_dump", label: "Belly dump (20 CY / 23 ton)" },
];

const SEMI_TRUCK_CAPACITY = {
  tandem_dump: { cy: 12, tons: 14, label: "Tandem dump" },
  tri_axle: { cy: 16, tons: 18, label: "Tri-axle dump" },
  super_dump: { cy: 20, tons: 22, label: "Super dump" },
  semi_end_dump: { cy: 22, tons: 24, label: "Semi end dump" },
  belly_dump: { cy: 20, tons: 23, label: "Belly dump" },
};

export const EXTRA_TRADE_TEMPLATE_REGISTRY = {
  lawn_care: {
    key: "lawn_care",
    label: "Lawn Care / Lawn Maintenance",
    catalogCategory: "Lawn Care",
    defaultInputs: {
      lawnSqFt: 6000,
      mowingVisits: 4,
      mowingPricePerVisit: 75,
      edgingLf: 220,
      edgingPricePerLf: 0.35,
      fertilizerApps: 2,
      fertilizerPricePerApp: 85,
      includeAeration: true,
      aerationPricePerSqFt: 0.04,
      includeOverseed: true,
      seedLbs: 20,
      seedPricePerLb: 4.5,
      includeWeedControl: true,
      weedControlPrice: 65,
      leafCleanupVisits: 1,
      leafCleanupPrice: 180,
      hedgeTrimHours: 0,
      laborRatePerHour: 48,
      priceBy: "size",
      mowingPricePer1000: 12.5,
      aerationSqFt: 6000,
    },
    inputFields: [
      nField("lawnSqFt", "Lawn area (sq ft)", { min: 100, step: 50 }),
      nField("mowingVisits", "Mowing visits", { min: 0 }),
      nField("mowingPricePerVisit", "Mowing ($/visit)", { step: 5 }),
      nField("edgingLf", "Edging (LF)"),
      nField("edgingPricePerLf", "Edging ($/LF)", { step: 0.05 }),
      nField("fertilizerApps", "Fertilizer applications"),
      nField("fertilizerPricePerApp", "Fertilizer ($/app)", { step: 5 }),
      bField("includeAeration", "Core aeration"),
      nField("aerationPricePerSqFt", "Aeration ($/sq ft)", { step: 0.01 }),
      bField("includeOverseed", "Overseed"),
      nField("seedLbs", "Seed (lbs)"),
      nField("seedPricePerLb", "Seed ($/lb)", { step: 0.25 }),
      bField("includeWeedControl", "Broadleaf weed control"),
      nField("weedControlPrice", "Weed control ($)"),
      nField("leafCleanupVisits", "Leaf cleanup visits"),
      nField("leafCleanupPrice", "Leaf cleanup ($/visit)", { step: 10 }),
      nField("hedgeTrimHours", "Hedge / shrub trim hours", { step: 0.5 }),
      nField("laborRatePerHour", "Crew labor ($/hr)"),
      sField("priceBy", "Price by", [
        { value: "size", label: "Lawn size" },
        { value: "visit", label: "Flat price per visit" },
      ]),
      nField("mowingPricePer1000", "Mowing ($ per 1,000 sq ft)", { step: 0.5 }),
      nField("aerationSqFt", "Aeration (sq ft)"),
    ],
  },
  appliance_repair: {
    key: "appliance_repair",
    label: "Appliance Repair",
    catalogCategory: "Appliance Repair",
    defaultInputs: {
      applianceCount: 1,
      diagnosticFee: 89,
      tripCharge: 45,
      partCount: 1,
      partPriceEach: 65,
      laborHours: 0,
      laborRatePerHour: 95,
      sealGasketCount: 0,
      sealGasketPrice: 42,
      beltCount: 0,
      beltPrice: 28,
      drainPumpCount: 0,
      drainPumpPrice: 55,
      includeHaulAway: false,
      haulAwayPrice: 75,
      haulAwayCount: 1,
    },
    inputFields: [
      nField("applianceCount", "Appliances", { min: 1 }),
      nField("diagnosticFee", "Diagnostic ($ each)"),
      nField("tripCharge", "Trip charge ($)"),
      nField("partCount", "Replacement parts"),
      nField("partPriceEach", "Replacement parts ($ each)"),
      nField("sealGasketCount", "Door seals / gaskets"),
      nField("sealGasketPrice", "Seal / gasket ($)"),
      nField("beltCount", "Drive belts"),
      nField("beltPrice", "Belt ($)"),
      nField("drainPumpCount", "Drain pumps"),
      nField("drainPumpPrice", "Drain pump ($)"),
      bField("includeHaulAway", "Haul away failed unit"),
      nField("haulAwayPrice", "Haul away ($ each)"),
      nField("laborHours", "Labor hours", { min: 0.5, step: 0.25 }),
      nField("laborRatePerHour", "Technician ($/hr)"),
      nField("haulAwayCount", "Appliances hauled away"),
    ],
  },
  carpentry: {
    key: "carpentry",
    label: "Carpentry",
    catalogCategory: "Carpentry",
    defaultInputs: {
      framingBf: 240,
      lumberPricePerBf: 1.15,
      trimLf: 80,
      trimPricePerLf: 2.4,
      doorCount: 2,
      doorPriceEach: 185,
      hardwareKitPrice: 55,
      fastenerBoxCount: 3,
      fastenerBoxPrice: 18,
      laborRatePerHour: 72,
      sheathingSheets: 0,
      sheathingSheetPrice: 28,
      crownLf: 0,
      crownPricePerLf: 3.1,
      adhesiveTubes: 2,
      adhesivePrice: 8,
      blockingBf: 20,
    },
    inputFields: [
      nField("framingBf", "Framing lumber (BF)"),
      nField("lumberPricePerBf", "Lumber ($/BF)", { step: 0.05 }),
      nField("blockingBf", "Blocking (BF)"),
      nField("sheathingSheets", "Sheathing sheets"),
      nField("sheathingSheetPrice", "Sheathing sheet ($)"),
      nField("trimLf", "Interior trim (LF)"),
      nField("trimPricePerLf", "Trim ($/LF)", { step: 0.1 }),
      nField("crownLf", "Crown / specialty trim (LF)"),
      nField("crownPricePerLf", "Crown ($/LF)", { step: 0.1 }),
      nField("doorCount", "Doors to hang"),
      nField("doorPriceEach", "Door slab + jamb ($)"),
      nField("hardwareKitPrice", "Hinges / hardware kit ($)"),
      nField("fastenerBoxCount", "Fastener boxes"),
      nField("fastenerBoxPrice", "Fastener box ($)"),
      nField("adhesiveTubes", "Construction adhesive tubes"),
      nField("adhesivePrice", "Adhesive tube ($)"),
      nField("laborRatePerHour", "Carpenter ($/hr)"),
    ],
  },
  carpet_cleaning: {
    key: "carpet_cleaning",
    label: "Carpet Cleaning",
    catalogCategory: "Carpet Cleaning",
    defaultInputs: {
      carpetSqFt: 900,
      roomCount: 4,
      stairFlights: 0,
      includePetTreatment: true,
      petTreatmentPrice: 45,
      includeProtector: true,
      protectorPricePerSqFt: 0.12,
      cleaningPricePerSqFt: 0.28,
      laborRatePerHour: 50,
      furnitureMoves: 4,
      furnitureMovePrice: 12,
      includeDeodorizer: true,
      deodorizerPrice: 35,
      stairPricePerFlight: 28,
      priceBy: "sqft",
      roomPriceEach: 55,
      protectorSqFt: 900,
    },
    inputFields: [
      nField("carpetSqFt", "Carpet area (sq ft)", { min: 50, step: 10 }),
      nField("roomCount", "Rooms"),
      nField("stairFlights", "Stair flights"),
      nField("cleaningPricePerSqFt", "Carpet cleaning ($/sq ft)", { step: 0.02 }),
      bField("includePetTreatment", "Pet odor treatment"),
      nField("petTreatmentPrice", "Pet treatment ($)"),
      bField("includeProtector", "Carpet protector"),
      nField("protectorPricePerSqFt", "Protector ($/sq ft)", { step: 0.01 }),
      nField("stairPricePerFlight", "Stairs ($/flight)"),
      nField("furnitureMoves", "Furniture moves"),
      nField("furnitureMovePrice", "Furniture move ($)"),
      bField("includeDeodorizer", "Deodorizer"),
      nField("deodorizerPrice", "Deodorizer ($)"),
      nField("laborRatePerHour", "Technician ($/hr)"),
      sField("priceBy", "Price by", [
        { value: "sqft", label: "Square feet" },
        { value: "room", label: "Room" },
      ]),
      nField("roomPriceEach", "Carpet cleaning ($/room)"),
      nField("protectorSqFt", "Carpet protector (sq ft)"),
    ],
  },
  chimney: {
    key: "chimney",
    label: "Chimney Sweeping",
    catalogCategory: "Chimney",
    defaultInputs: {
      flueCount: 1,
      sweepPriceEach: 189,
      includeInspection: true,
      inspectionPrice: 75,
      includeCap: false,
      capPrice: 165,
      includeLiner: false,
      linerLf: 18,
      linerPricePerLf: 42,
      laborRatePerHour: 85,
      includeCrownRepair: false,
      crownRepairPrice: 285,
      flashingLf: 12,
      flashingPricePerLf: 18,
      damperCount: 0,
      damperPrice: 145,
    },
    inputFields: [
      nField("flueCount", "Flues to sweep", { min: 1 }),
      nField("sweepPriceEach", "Sweep ($/flue)", { step: 5 }),
      bField("includeInspection", "Level 1 inspection"),
      nField("inspectionPrice", "Inspection ($)"),
      bField("includeCap", "Chimney cap"),
      nField("capPrice", "Cap ($)"),
      bField("includeLiner", "Stainless liner"),
      nField("linerLf", "Liner (LF)"),
      nField("linerPricePerLf", "Liner ($/LF)"),
      bField("includeCrownRepair", "Crown repair"),
      nField("crownRepairPrice", "Crown repair ($)"),
      nField("flashingLf", "Chimney flashing (LF)"),
      nField("flashingPricePerLf", "Flashing ($/LF)"),
      nField("damperCount", "Dampers"),
      nField("damperPrice", "Damper ($)"),
      nField("laborRatePerHour", "Sweep tech ($/hr)"),
    ],
  },
  demolition: {
    key: "demolition",
    label: "Demolition",
    catalogCategory: "Demolition",
    defaultInputs: {
      demoSqFt: 400,
      debrisCy: 12,
      dumpsterCount: 0,
      dumpsterPrice: 575,
      dustControlKitPrice: 95,
      sawBladeCount: 2,
      sawBladePrice: 28,
      laborRatePerHour: 70,
      includeTempFence: false,
      tempFenceLf: 40,
      tempFencePricePerLf: 4.5,
      priceBy: "sqft",
      demoPricePerSqFt: 3.5,
      haulPricePerCy: 42,
    },
    inputFields: [
      nField("demoSqFt", "Demo area (sq ft)", { min: 20, step: 10 }),
      nField("debrisCy", "Debris to haul (CY)", { step: 0.5 }),
      nField("dumpsterCount", "Extra dumpsters"),
      nField("dumpsterPrice", "Extra dumpster ($ each)"),
      nField("dustControlKitPrice", "Dust control kit ($)"),
      nField("sawBladeCount", "Demo saw blades"),
      nField("sawBladePrice", "Blade ($)"),
      bField("includeTempFence", "Temporary demo fence"),
      nField("tempFenceLf", "Temp fence (LF)"),
      nField("tempFencePricePerLf", "Temp fence ($/LF)", { step: 0.25 }),
      nField("laborRatePerHour", "Demo crew ($/hr)"),
      sField("priceBy", "Price by", [
        { value: "sqft", label: "Square feet (labor included)" },
        { value: "hour", label: "Hourly crew" },
      ]),
      nField("demoPricePerSqFt", "Demolition ($/sq ft, labor included)", { step: 0.25 }),
      nField("haulPricePerCy", "Debris haul & disposal ($/CY)"),
    ],
  },
  dog_walking: {
    key: "dog_walking",
    label: "Dog Walking",
    catalogCategory: "Dog Walking",
    defaultInputs: {
      visitCount: 10,
      dogCount: 1,
      minutesPerWalk: 30,
      pricePerWalk: 22,
      wasteBagPacks: 1,
      wasteBagPackPrice: 8,
      keyPickupFee: 15,
      feedingVisits: 0,
      feedingPrice: 8,
      extraDogPrice: 8,
      laborRatePerHour: 28,
    },
    inputFields: [
      nField("visitCount", "Walk visits", { min: 1 }),
      nField("dogCount", "Dogs", { min: 1 }),
      nField("minutesPerWalk", "Minutes per walk", { min: 15, step: 5 }),
      nField("pricePerWalk", "Walk ($/dog)"),
      nField("extraDogPrice", "Additional dog ($/walk)"),
      nField("wasteBagPacks", "Waste bag packs"),
      nField("wasteBagPackPrice", "Bag pack ($)"),
      nField("keyPickupFee", "Key pickup / lockbox ($)"),
      nField("feedingVisits", "Feed / water add-on visits"),
      nField("feedingPrice", "Feed / water ($/visit)"),
      nField("laborRatePerHour", "Walker ($/hr)"),
    ],
  },
  elevator_maintenance: {
    key: "elevator_maintenance",
    label: "Elevator Maintenance",
    catalogCategory: "Elevator Maintenance",
    defaultInputs: {
      elevatorCount: 1,
      monthlyVisits: 1,
      inspectionPrice: 285,
      callbackVisits: 1,
      callbackPrice: 195,
      partsKitPrice: 120,
      laborRatePerHour: 135,
      doorRollerCount: 8,
      doorRollerPrice: 14,
      includeOilChange: true,
      oilPrice: 65,
      lampCount: 4,
      lampPrice: 8,
    },
    inputFields: [
      nField("elevatorCount", "Elevators", { min: 1 }),
      nField("monthlyVisits", "Maintenance visits", { min: 1 }),
      nField("inspectionPrice", "Maintenance ($/visit per elevator)"),
      nField("callbackVisits", "Callback visits"),
      nField("callbackPrice", "Callback ($)"),
      nField("partsKitPrice", "Wear-parts kit ($)"),
      nField("doorRollerCount", "Door rollers / gibs"),
      nField("doorRollerPrice", "Roller ($)"),
      bField("includeOilChange", "Machine oil service"),
      nField("oilPrice", "Oil service ($)"),
      nField("lampCount", "Cab / pit lamps"),
      nField("lampPrice", "Lamp ($)"),
      nField("laborRatePerHour", "Elevator tech ($/hr)"),
    ],
  },
  excavation: {
    key: "excavation",
    label: "Excavation",
    catalogCategory: "Excavation",
    defaultInputs: {
      cutCy: 40,
      fillCy: 18,
      haulLoads: 3,
      haulPricePerLoad: 185,
      gravelTons: 12,
      gravelPricePerTon: 38,
      includeCompaction: true,
      laborRatePerHour: 95,
      machineHours: 8,
      machineRatePerHour: 145,
      includeDewater: false,
      dewaterHours: 4,
      dewaterPricePerHour: 85,
      fabricSqYd: 0,
      fabricPricePerSqYd: 1.8,
      fillPricePerCy: 28,
      priceBy: "cy",
      cutPricePerCy: 14,
      compactionPrice: 165,
    },
    inputFields: [
      nField("cutCy", "Dirt to dig (CY)"),
      nField("fillCy", "Structural fill (CY)"),
      nField("fillPricePerCy", "Fill ($/CY)"),
      nField("haulLoads", "Haul-off loads"),
      nField("haulPricePerLoad", "Haul ($/load)"),
      nField("gravelTons", "Base gravel (tons)"),
      nField("gravelPricePerTon", "Gravel ($/ton)"),
      nField("machineHours", "Excavator / machine hours", { step: 0.5 }),
      nField("machineRatePerHour", "Machine ($/hr)"),
      bField("includeCompaction", "Plate / roller compaction"),
      bField("includeDewater", "Dewatering"),
      nField("dewaterHours", "Dewater hours", { step: 0.5 }),
      nField("dewaterPricePerHour", "Dewater ($/hr)"),
      nField("fabricSqYd", "Geotextile (sq yd)"),
      nField("fabricPricePerSqYd", "Fabric ($/sq yd)", { step: 0.1 }),
      nField("laborRatePerHour", "Operator + labor ($/hr)"),
      sField("priceBy", "Price by", [
        { value: "cy", label: "Cubic yard" },
        { value: "machine", label: "Machine hour" },
      ]),
      nField("cutPricePerCy", "Digging ($/CY)"),
      nField("compactionPrice", "Compaction ($)"),
    ],
  },
  fencing: {
    key: "fencing",
    label: "Fencing",
    catalogCategory: "Fencing",
    defaultInputs: {
      fenceLf: 150,
      fenceHeightFt: 6,
      postSpacingFt: 8,
      panelPricePerLf: 18,
      postPriceEach: 22,
      gateCount: 1,
      gatePriceEach: 285,
      concreteBagsPerPost: 2,
      concreteBagPrice: 6.5,
      laborRatePerHour: 62,
      railLf: 150,
      railPricePerLf: 2.8,
      hingeKitCount: 2,
      hingeKitPrice: 18,
      latchCount: 1,
      latchPrice: 22,
    },
    inputFields: [
      nField("fenceLf", "Fence run (LF)", { min: 8 }),
      nField("fenceHeightFt", "Fence height (ft)", { min: 3, step: 0.5 }),
      nField("postSpacingFt", "Post spacing (ft)", { min: 4, step: 0.5 }),
      nField("panelPricePerLf", "Panels / pickets ($/LF at 6 ft high)", { step: 0.5 }),
      nField("postPriceEach", "Post ($)"),
      nField("gateCount", "Gates"),
      nField("gatePriceEach", "Gate ($)"),
      nField("concreteBagsPerPost", "Concrete bags per post"),
      nField("concreteBagPrice", "Concrete bag ($)", { step: 0.25 }),
      nField("railLf", "Rails (LF)"),
      nField("railPricePerLf", "Rail ($/LF)", { step: 0.1 }),
      nField("hingeKitCount", "Gate hinge kits"),
      nField("hingeKitPrice", "Hinge kit ($)"),
      nField("latchCount", "Latches"),
      nField("latchPrice", "Latch ($)"),
      nField("laborRatePerHour", "Fence crew ($/hr)"),
    ],
  },
  flooring: {
    key: "flooring",
    label: "Flooring",
    catalogCategory: "Flooring",
    defaultInputs: {
      floorSqFt: 420,
      wastePct: 10,
      flooringPricePerSqFt: 4.8,
      includeUnderlayment: true,
      underlaymentPricePerSqFt: 0.45,
      adhesiveBucketCount: 2,
      adhesiveBucketPrice: 48,
      transitionCount: 3,
      transitionPriceEach: 28,
      laborRatePerHour: 58,
      includeMoistureBarrier: true,
      moistureBarrierPricePerSqFt: 0.22,
      shoeMoldingLf: 70,
      shoeMoldingPricePerLf: 1.6,
      floorPrepSqFt: 420,
      floorPrepPricePerSqFt: 0.85,
    },
    inputFields: [
      nField("floorSqFt", "Floor area (sq ft)", { min: 20, step: 5 }),
      nField("wastePct", "Waste (%)", { max: 25 }),
      nField("flooringPricePerSqFt", "Flooring ($/sq ft)", { step: 0.1 }),
      bField("includeUnderlayment", "Underlayment"),
      nField("underlaymentPricePerSqFt", "Underlayment ($/sq ft)", { step: 0.05 }),
      nField("adhesiveBucketCount", "Adhesive buckets"),
      nField("adhesiveBucketPrice", "Adhesive bucket ($)"),
      nField("transitionCount", "Transitions / reducers"),
      nField("transitionPriceEach", "Transition ($)"),
      bField("includeMoistureBarrier", "Moisture barrier"),
      nField("moistureBarrierPricePerSqFt", "Moisture barrier ($/sq ft)", { step: 0.01 }),
      nField("shoeMoldingLf", "Shoe / quarter round (LF)"),
      nField("shoeMoldingPricePerLf", "Shoe molding ($/LF)", { step: 0.1 }),
      nField("floorPrepSqFt", "Floor prep (sq ft)"),
      nField("floorPrepPricePerSqFt", "Floor prep ($/sq ft)", { step: 0.05 }),
      nField("laborRatePerHour", "Installer ($/hr)"),
    ],
  },
  garage_door: {
    key: "garage_door",
    label: "Garage Door Services",
    catalogCategory: "Garage Doors",
    defaultInputs: {
      doorCount: 1,
      includeSpringReplace: true,
      springPairPrice: 185,
      includeOpener: false,
      openerPrice: 425,
      rollerHingeKitPrice: 65,
      weatherSealLf: 18,
      weatherSealPricePerLf: 3.2,
      laborRatePerHour: 95,
      cablePairCount: 1,
      cablePairPrice: 42,
      includePhotoEyes: true,
      photoEyePrice: 55,
      remoteCount: 2,
      remotePrice: 28,
      serviceCallFee: 75,
      rollerKitCount: 1,
    },
    inputFields: [
      nField("doorCount", "Doors serviced", { min: 1 }),
      bField("includeSpringReplace", "Torsion springs"),
      nField("springPairPrice", "Spring pair ($)"),
      bField("includeOpener", "Opener replacement"),
      nField("openerPrice", "Opener ($)"),
      nField("rollerHingeKitPrice", "Roller / hinge kit ($)"),
      nField("weatherSealLf", "Bottom seal (LF)"),
      nField("weatherSealPricePerLf", "Seal ($/LF)", { step: 0.1 }),
      nField("cablePairCount", "Lift cable pairs"),
      nField("cablePairPrice", "Cable pair ($)"),
      bField("includePhotoEyes", "Photo eyes"),
      nField("photoEyePrice", "Photo eye pair ($)"),
      nField("remoteCount", "Remotes"),
      nField("remotePrice", "Remote ($)"),
      nField("laborRatePerHour", "Door tech ($/hr)"),
      nField("serviceCallFee", "Service call ($)"),
      nField("rollerKitCount", "Roller / hinge kits"),
    ],
  },
  irrigation: {
    key: "irrigation",
    label: "Irrigation Services",
    catalogCategory: "Irrigation",
    defaultInputs: {
      zoneCount: 4,
      headCount: 24,
      headPriceEach: 18,
      valveCount: 4,
      valvePriceEach: 42,
      controllerPrice: 165,
      pipeLf: 280,
      pipePricePerLf: 0.85,
      laborRatePerHour: 68,
      fittingKitPrice: 48,
      wireLf: 220,
      wirePricePerLf: 0.35,
      rainSensorPrice: 42,
      includeRainSensor: true,
      backflowPrice: 165,
      includeBackflow: false,
    },
    inputFields: [
      nField("zoneCount", "Zones", { min: 1 }),
      nField("headCount", "Spray / rotor heads"),
      nField("headPriceEach", "Head ($)"),
      nField("valveCount", "Zone valves"),
      nField("valvePriceEach", "Valve ($)"),
      nField("controllerPrice", "Controller ($)"),
      nField("pipeLf", "Lateral / main pipe (LF)"),
      nField("pipePricePerLf", "Pipe ($/LF)", { step: 0.05 }),
      nField("fittingKitPrice", "Fittings / glue kit ($)"),
      nField("wireLf", "Irrigation wire (LF)"),
      nField("wirePricePerLf", "Wire ($/LF)", { step: 0.05 }),
      bField("includeRainSensor", "Rain sensor"),
      nField("rainSensorPrice", "Rain sensor ($)"),
      bField("includeBackflow", "Backflow preventer"),
      nField("backflowPrice", "Backflow ($)"),
      nField("laborRatePerHour", "Irrigation tech ($/hr)"),
    ],
  },
  concierge: {
    key: "concierge",
    label: "Concierge Services",
    catalogCategory: "Concierge",
    defaultInputs: {
      visitCount: 4,
      hoursPerVisit: 0,
      hourlyRate: 55,
      errandAllowance: 40,
      mileage: 30,
      mileageRate: 0.7,
      waitHours: 0,
      afterHoursVisits: 1,
      afterHoursRate: 75,
      groceryStops: 1,
      groceryStopPrice: 18,
      priceBy: "visit",
      pricePerVisit: 110,
      waitRate: 45,
    },
    inputFields: [
      nField("visitCount", "Visits", { min: 1 }),
      nField("hoursPerVisit", "Hours per visit", { min: 0.5, step: 0.5 }),
      nField("hourlyRate", "Concierge ($/hr)"),
      nField("errandAllowance", "Errand / supply allowance ($)"),
      nField("mileage", "Mileage"),
      nField("mileageRate", "Mileage ($/mile)", { step: 0.05 }),
      nField("waitHours", "Vendor wait hours", { step: 0.5 }),
      nField("afterHoursVisits", "After-hours visits"),
      nField("afterHoursRate", "After-hours surcharge ($/visit)"),
      nField("groceryStops", "Grocery / pickup stops"),
      nField("groceryStopPrice", "Stop fee ($)"),
      sField("priceBy", "Price by", [
        { value: "visit", label: "Visit" },
        { value: "hour", label: "Hour" },
      ]),
      nField("pricePerVisit", "Price per visit ($)"),
      nField("waitRate", "Vendor wait ($/hr)"),
    ],
  },
  locksmith: {
    key: "locksmith",
    label: "Locksmith Services",
    catalogCategory: "Locksmith",
    defaultInputs: {
      lockCount: 3,
      rekeyPriceEach: 28,
      hardwarePriceEach: 85,
      tripCharge: 65,
      laborRatePerHour: 95,
      keyCopyCount: 2,
      keyCopyPrice: 4.5,
      deadboltCount: 0,
      deadboltPrice: 95,
      includeAfterHours: false,
      afterHoursFee: 85,
      includeLockout: false,
      lockoutPrice: 95,
      newLockCount: 1,
    },
    inputFields: [
      nField("lockCount", "Locks to rekey", { min: 1 }),
      nField("rekeyPriceEach", "Rekey ($ each)"),
      nField("hardwarePriceEach", "New lock ($ each)"),
      nField("keyCopyCount", "Duplicate keys"),
      nField("keyCopyPrice", "Key copy ($)"),
      nField("deadboltCount", "Deadbolts to install"),
      nField("deadboltPrice", "Deadbolt ($)"),
      bField("includeAfterHours", "After-hours call"),
      nField("afterHoursFee", "After-hours fee ($)"),
      bField("includeLockout", "Lockout service"),
      nField("lockoutPrice", "Lockout ($)"),
      nField("tripCharge", "Service call ($)"),
      nField("laborRatePerHour", "Locksmith ($/hr)"),
      nField("newLockCount", "New locks"),
    ],
  },
  paving: {
    key: "paving",
    label: "Paving",
    catalogCategory: "Paving",
    defaultInputs: {
      paveSqFt: 800,
      asphaltTons: 12,
      asphaltPricePerTon: 145,
      tackGallons: 8,
      tackPricePerGallon: 6.5,
      baseTons: 18,
      basePricePerTon: 32,
      laborRatePerHour: 78,
      millSqFt: 0,
      millPricePerSqFt: 1.8,
      includeSealcoat: false,
      sealcoatPricePerSqFt: 0.22,
      edgeLf: 80,
      edgePricePerLf: 2.4,
      sealcoatSqFt: 800,
    },
    inputFields: [
      nField("paveSqFt", "Pave area (sq ft)", { min: 50, step: 10 }),
      nField("asphaltTons", "Hot-mix asphalt (tons)", { step: 0.5 }),
      nField("asphaltPricePerTon", "Asphalt ($/ton)"),
      nField("tackGallons", "Tack coat (gal)"),
      nField("tackPricePerGallon", "Tack ($/gal)", { step: 0.25 }),
      nField("baseTons", "Aggregate base (tons)", { step: 0.5 }),
      nField("basePricePerTon", "Base ($/ton)"),
      nField("millSqFt", "Milling (sq ft)"),
      nField("millPricePerSqFt", "Milling ($/sq ft)", { step: 0.1 }),
      bField("includeSealcoat", "Sealcoat"),
      nField("sealcoatPricePerSqFt", "Sealcoat ($/sq ft)", { step: 0.01 }),
      nField("edgeLf", "Asphalt edge (LF)"),
      nField("edgePricePerLf", "Edge ($/LF)", { step: 0.1 }),
      nField("laborRatePerHour", "Paving crew ($/hr)"),
      nField("sealcoatSqFt", "Sealcoat (sq ft)"),
    ],
  },
  pest_control: {
    key: "pest_control",
    label: "Pest Control",
    catalogCategory: "Pest Control",
    defaultInputs: {
      perimeterLf: 180,
      visitCount: 1,
      baitStationCount: 8,
      baitStationPrice: 12,
      treatmentPricePerVisit: 145,
      laborRatePerHour: 72,
      glueBoardCount: 6,
      glueBoardPrice: 3.5,
      includeRodent: true,
      rodentPrice: 95,
      includeWasp: false,
      waspNestCount: 1,
      waspPriceEach: 85,
      monitorVisitCount: 1,
      monitorPrice: 65,
      perimeterPricePerLf: 0.45,
    },
    inputFields: [
      nField("perimeterLf", "Exterior perimeter (LF)"),
      nField("visitCount", "Service visits", { min: 1 }),
      nField("baitStationCount", "Bait stations"),
      nField("baitStationPrice", "Bait station ($)"),
      nField("glueBoardCount", "Glue boards / monitors"),
      nField("glueBoardPrice", "Glue board ($)", { step: 0.25 }),
      bField("includeRodent", "Rodent service"),
      nField("rodentPrice", "Rodent service ($)"),
      bField("includeWasp", "Wasp / nest removal"),
      nField("waspNestCount", "Nests"),
      nField("waspPriceEach", "Nest removal ($)"),
      nField("monitorVisitCount", "Follow-up monitor visits"),
      nField("monitorPrice", "Monitor visit ($)"),
      nField("treatmentPricePerVisit", "Treatment ($/visit)"),
      nField("laborRatePerHour", "Technician ($/hr)"),
      nField("perimeterPricePerLf", "Exterior perimeter ($/LF)", { step: 0.05 }),
    ],
  },
  pool_spa: {
    key: "pool_spa",
    label: "Pool and Hot Tub Services",
    catalogCategory: "Pool & Spa",
    defaultInputs: {
      serviceVisits: 4,
      visitPrice: 95,
      chemicalKitPrice: 48,
      includeFilterClean: true,
      filterCartridgePrice: 65,
      includeSaltCell: false,
      saltCellPrice: 420,
      laborRatePerHour: 70,
      shockBags: 2,
      shockBagPrice: 8,
      includeCoverClean: false,
      coverCleanPrice: 45,
      spaVisitCount: 1,
      spaVisitPrice: 55,
    },
    inputFields: [
      nField("serviceVisits", "Service visits", { min: 1 }),
      nField("visitPrice", "Pool service ($/visit)"),
      nField("chemicalKitPrice", "Chemical kit ($/visit)"),
      nField("shockBags", "Shock bags"),
      nField("shockBagPrice", "Shock bag ($)"),
      bField("includeFilterClean", "Filter cartridge"),
      nField("filterCartridgePrice", "Cartridge ($)"),
      bField("includeSaltCell", "Salt cell replacement"),
      nField("saltCellPrice", "Salt cell ($)"),
      bField("includeCoverClean", "Cover clean"),
      nField("coverCleanPrice", "Cover clean ($)"),
      nField("spaVisitCount", "Hot tub / spa visits"),
      nField("spaVisitPrice", "Spa visit ($)"),
      nField("laborRatePerHour", "Pool tech ($/hr)"),
    ],
  },
  pressure_washing: {
    key: "pressure_washing",
    label: "Pressure Washing",
    catalogCategory: "Pressure Washing",
    defaultInputs: {
      surfaceSqFt: 1600,
      houseWashPricePerSqFt: 0.18,
      includeFlatwork: true,
      flatworkSqFt: 600,
      flatworkPricePerSqFt: 0.12,
      detergentGallons: 2,
      detergentPricePerGallon: 18,
      laborRatePerHour: 65,
      includeDeck: false,
      deckSqFt: 200,
      deckPricePerSqFt: 0.35,
      includeFenceWash: false,
      fenceLf: 80,
      fencePricePerLf: 1.4,
      plantProtectPrice: 25,
    },
    inputFields: [
      nField("surfaceSqFt", "House / siding (sq ft)", { min: 50, step: 25 }),
      nField("houseWashPricePerSqFt", "House wash ($/sq ft)", { step: 0.01 }),
      bField("includeFlatwork", "Drive / walk flatwork"),
      nField("flatworkSqFt", "Flatwork (sq ft)", { step: 25 }),
      nField("flatworkPricePerSqFt", "Flatwork wash ($/sq ft)", { step: 0.01 }),
      nField("detergentGallons", "Detergent (gal)", { step: 0.5 }),
      nField("detergentPricePerGallon", "Detergent ($/gal)"),
      bField("includeDeck", "Deck wash"),
      nField("deckSqFt", "Deck (sq ft)"),
      nField("deckPricePerSqFt", "Deck wash ($/sq ft)", { step: 0.01 }),
      bField("includeFenceWash", "Fence wash"),
      nField("fenceLf", "Fence (LF)"),
      nField("fencePricePerLf", "Fence wash ($/LF)", { step: 0.05 }),
      nField("plantProtectPrice", "Plant protection ($)"),
      nField("laborRatePerHour", "Wash crew ($/hr)"),
    ],
  },
  property_maintenance: {
    key: "property_maintenance",
    label: "Property Maintenance",
    catalogCategory: "Property Maintenance",
    defaultInputs: {
      visitHours: 0,
      supplyKitPrice: 55,
      filterCount: 2,
      filterPriceEach: 18,
      bulbCount: 6,
      bulbPriceEach: 4.5,
      laborRatePerHour: 68,
      batteryCount: 4,
      batteryPriceEach: 3,
      weatherstripLf: 0,
      weatherstripPricePerLf: 1.8,
      caulkTubes: 2,
      caulkPrice: 6,
      visitCount: 1,
      visitPrice: 85,
    },
    inputFields: [
      nField("visitHours", "Labor hours", { min: 1, step: 0.5 }),
      nField("supplyKitPrice", "Maintenance supply kit ($)"),
      nField("filterCount", "HVAC filters"),
      nField("filterPriceEach", "Filter ($)", { step: 0.5 }),
      nField("bulbCount", "Lamps / bulbs"),
      nField("bulbPriceEach", "Bulb ($)", { step: 0.25 }),
      nField("batteryCount", "Detector batteries"),
      nField("batteryPriceEach", "Battery ($)", { step: 0.25 }),
      nField("weatherstripLf", "Weatherstrip (LF)"),
      nField("weatherstripPricePerLf", "Weatherstrip ($/LF)", { step: 0.1 }),
      nField("caulkTubes", "Caulk tubes"),
      nField("caulkPrice", "Caulk tube ($)"),
      nField("laborRatePerHour", "Maintenance tech ($/hr)"),
      nField("visitCount", "Maintenance visits"),
      nField("visitPrice", "Visit charge ($/visit)"),
    ],
  },
  restoration: {
    key: "restoration",
    label: "Restoration",
    catalogCategory: "Restoration",
    defaultInputs: {
      affectedSqFt: 350,
      dryingDays: 4,
      airMoverCount: 6,
      airMoverDayPrice: 28,
      dehuCount: 2,
      dehuDayPrice: 85,
      antimicrobialGallons: 2,
      antimicrobialPricePerGallon: 42,
      tearOutSqFt: 120,
      tearOutPricePerSqFt: 3.5,
      laborRatePerHour: 78,
      polyRollPrice: 48,
      includeMoistureMap: true,
      moistureMapPrice: 125,
      ppeKitPrice: 35,
      extractionPricePerSqFt: 1.5,
      containmentKitCount: 1,
    },
    inputFields: [
      nField("affectedSqFt", "Affected area (sq ft)", { min: 20, step: 10 }),
      nField("dryingDays", "Drying days", { min: 1 }),
      nField("airMoverCount", "Air movers"),
      nField("airMoverDayPrice", "Air mover ($/day)"),
      nField("dehuCount", "Dehumidifiers"),
      nField("dehuDayPrice", "Dehumidifier ($/day)"),
      nField("antimicrobialGallons", "Antimicrobial (gal)", { step: 0.5 }),
      nField("antimicrobialPricePerGallon", "Antimicrobial ($/gal)"),
      nField("tearOutSqFt", "Wet material tear-out (sq ft)"),
      nField("tearOutPricePerSqFt", "Tear-out ($/sq ft)", { step: 0.25 }),
      nField("polyRollPrice", "Containment kit ($ each)"),
      bField("includeMoistureMap", "Moisture map"),
      nField("moistureMapPrice", "Moisture map ($)"),
      nField("ppeKitPrice", "PPE kit ($)"),
      nField("laborRatePerHour", "Restoration crew ($/hr)"),
      nField("extractionPricePerSqFt", "Water extraction ($/sq ft)", { step: 0.05 }),
      nField("containmentKitCount", "Containment kits"),
    ],
  },
  snow_removal: {
    key: "snow_removal",
    label: "Snow Removal",
    catalogCategory: "Snow Removal",
    defaultInputs: {
      lotSqFt: 4000,
      sidewalkLf: 80,
      stormEvents: 1,
      plowPricePerEvent: 85,
      sidewalkPricePerEvent: 45,
      saltBags: 3,
      saltBagPrice: 14,
      laborRatePerHour: 62,
      includeHaulSnow: false,
      haulLoads: 1,
      haulPricePerLoad: 145,
      sandBags: 0,
      sandBagPrice: 8,
      afterHoursEvents: 1,
      afterHoursFee: 40,
      priceBy: "size",
      plowPricePer1000: 21,
      sidewalkPricePerLf: 0.55,
    },
    inputFields: [
      nField("lotSqFt", "Lot / drive (sq ft)", { min: 100, step: 50 }),
      nField("sidewalkLf", "Sidewalk (LF)"),
      nField("stormEvents", "Storm events", { min: 1 }),
      nField("plowPricePerEvent", "Plow / blow ($/event)"),
      nField("sidewalkPricePerEvent", "Sidewalk clear ($/event)"),
      nField("saltBags", "Ice melt bags"),
      nField("saltBagPrice", "Salt bag ($)"),
      nField("sandBags", "Sand bags"),
      nField("sandBagPrice", "Sand bag ($)"),
      bField("includeHaulSnow", "Haul snow off-site"),
      nField("haulLoads", "Snow haul loads"),
      nField("haulPricePerLoad", "Haul ($/load)"),
      nField("afterHoursEvents", "After-hours storms"),
      nField("afterHoursFee", "After-hours fee ($)"),
      nField("laborRatePerHour", "Crew ($/hr)"),
      sField("priceBy", "Price by", [
        { value: "size", label: "Lot size (labor included)" },
        { value: "storm", label: "Flat price per storm (labor included)" },
        { value: "hour", label: "Hourly crew" },
      ]),
      nField("plowPricePer1000", "Plowing ($ per 1,000 sq ft)", { step: 0.5 }),
      nField("sidewalkPricePerLf", "Sidewalk clearing ($/LF)", { step: 0.05 }),
    ],
  },
  tile: {
    key: "tile",
    label: "Tile Installation",
    catalogCategory: "Tile",
    defaultInputs: {
      tileSqFt: 120,
      wastePct: 12,
      tilePricePerSqFt: 4.2,
      backerSheetCount: 8,
      backerSheetPrice: 16,
      thinsetBagCount: 4,
      thinsetBagPrice: 22,
      groutBagCount: 2,
      groutBagPrice: 18,
      laborRatePerHour: 64,
      spacerBagPrice: 8,
      sealantTubeCount: 2,
      sealantPrice: 9,
      trimPieceCount: 6,
      trimPiecePrice: 7,
    },
    inputFields: [
      nField("tileSqFt", "Tile area (sq ft)", { min: 10, step: 5 }),
      nField("wastePct", "Waste (%)", { max: 25 }),
      nField("tilePricePerSqFt", "Tile ($/sq ft)", { step: 0.1 }),
      nField("backerSheetCount", "Cement board sheets"),
      nField("backerSheetPrice", "Backer sheet ($)"),
      nField("thinsetBagCount", "Thinset bags"),
      nField("thinsetBagPrice", "Thinset bag ($)"),
      nField("groutBagCount", "Grout bags"),
      nField("groutBagPrice", "Grout bag ($)"),
      nField("spacerBagPrice", "Spacers ($)"),
      nField("sealantTubeCount", "Sealant tubes"),
      nField("sealantPrice", "Sealant tube ($)"),
      nField("trimPieceCount", "Tile trim / bullnose"),
      nField("trimPiecePrice", "Trim piece ($)"),
      nField("laborRatePerHour", "Tile setter ($/hr)"),
    ],
  },
  well_services: {
    key: "well_services",
    label: "Well Services",
    catalogCategory: "Well Services",
    defaultInputs: {
      includePump: true,
      pumpPrice: 780,
      includePressureTank: true,
      pressureTankPrice: 325,
      dropPipeLf: 80,
      dropPipePricePerLf: 4.8,
      pitlessAdapterPrice: 145,
      laborRatePerHour: 110,
      pressureSwitchPrice: 48,
      includePressureSwitch: true,
      checkValveCount: 1,
      checkValvePrice: 32,
      chlorinatePrice: 85,
      includeChlorinate: true,
      wireSpliceKitPrice: 28,
      pitlessCount: 1,
    },
    inputFields: [
      bField("includePump", "Submersible pump"),
      nField("pumpPrice", "Pump ($)"),
      bField("includePressureTank", "Pressure tank"),
      nField("pressureTankPrice", "Pressure tank ($)"),
      nField("dropPipeLf", "Drop pipe (LF)"),
      nField("dropPipePricePerLf", "Drop pipe ($/LF)", { step: 0.1 }),
      nField("pitlessAdapterPrice", "Pitless adapter ($)"),
      bField("includePressureSwitch", "Pressure switch"),
      nField("pressureSwitchPrice", "Pressure switch ($)"),
      nField("checkValveCount", "Check valves"),
      nField("checkValvePrice", "Check valve ($)"),
      bField("includeChlorinate", "Chlorinate & flush"),
      nField("chlorinatePrice", "Chlorinate ($)"),
      nField("wireSpliceKitPrice", "Wire splice kit ($)"),
      nField("laborRatePerHour", "Well tech ($/hr)"),
      nField("pitlessCount", "Pitless adapters"),
    ],
  },
  window_cleaning: {
    key: "window_cleaning",
    label: "Window Cleaning",
    catalogCategory: "Window Cleaning",
    defaultInputs: {
      windowCount: 18,
      storyCount: 2,
      includeScreens: true,
      screenCount: 16,
      pricePerPane: 8,
      screenPriceEach: 4,
      laborRatePerHour: 52,
      trackCount: 16,
      trackPriceEach: 3,
      includeHardWater: false,
      hardWaterPaneCount: 6,
      hardWaterPriceEach: 6,
      skylightCount: 0,
      skylightPriceEach: 18,
      priceBy: "pane",
      upperStoryPct: 15,
    },
    inputFields: [
      nField("windowCount", "Panes / windows", { min: 1 }),
      nField("storyCount", "Stories", { min: 1 }),
      nField("pricePerPane", "Pane clean ($)"),
      bField("includeScreens", "Screens"),
      nField("screenCount", "Screens to clean"),
      nField("screenPriceEach", "Screen clean ($)"),
      nField("trackCount", "Tracks / sills"),
      nField("trackPriceEach", "Track clean ($)"),
      bField("includeHardWater", "Hard-water stain removal"),
      nField("hardWaterPaneCount", "Hard-water panes"),
      nField("hardWaterPriceEach", "Hard-water ($/pane)"),
      nField("skylightCount", "Skylights"),
      nField("skylightPriceEach", "Skylight ($)"),
      nField("laborRatePerHour", "Window tech ($/hr)"),
      sField("priceBy", "Price by", [
        { value: "pane", label: "Pane (labor included)" },
        { value: "hour", label: "Hourly crew" },
      ]),
      nField("upperStoryPct", "Each story above the first (%)"),
    ],
  },
  semi_hauling: {
    key: "semi_hauling",
    label: "Semi Hauling",
    catalogCategory: "Semi Hauling",
    defaultInputs: {
      materialType: "gravel",
      truckType: "semi_end_dump",
      loadCount: 4,
      cubicYards: 88,
      tons: 123,
      loadedMiles: 18,
      emptyMiles: 18,
      truckHours: 0,
      waitHours: 0,
      travelHours: 0,
      nightWeekend: false,
      loadSiteType: "jobsite_stockpile",
      dumpSiteType: "approved_dump",
      dumpFeePerTon: 12,
      fuelSurchargePct: 8,
      // Blank, not 0: these depend on the haul and add no line until entered.
      permitFee: "",
      overweightFee: "",
      tarpLoads: 0,
      loaderHours: 0,
      excavatorHours: 0,
      minimumLoads: 2,
      mobilizationFee: 185,
      pricePerLoad: 285,
      pricePerTon: "",
      pricePerCy: "",
      loadedMilePrice: 4.25,
      emptyMilePrice: 2.75,
      hourlyTruckRate: 145,
      waitHourPrice: 95,
      nightWeekendPct: 20,
      tarpPricePerLoad: 35,
      loaderRatePerHour: 165,
      excavatorRatePerHour: 185,
      laborRatePerHour: 42,
    },
    inputFields: [
      sField("materialType", "Material", SEMI_MATERIAL_OPTIONS),
      sField("truckType", "Truck type / capacity", SEMI_TRUCK_OPTIONS),
      nField("loadCount", "Loads", { min: 1 }),
      nField("cubicYards", "Cubic yards", { step: 0.5 }),
      nField("tons", "Tons", { step: 0.5 }),
      nField("loadedMiles", "Loaded miles (haul distance)", { step: 0.5 }),
      nField("emptyMiles", "Return empty miles", { step: 0.5 }),
      nField("truckHours", "Hourly truck + driver (hours)", { step: 0.5 }),
      nField("waitHours", "Wait time (hours)", { step: 0.25 }),
      nField("travelHours", "Paid travel time (hours)", { step: 0.01 }),
      bField("nightWeekend", "Night / weekend haul"),
      sField("loadSiteType", "Load site", [
        { value: "jobsite_stockpile", label: "Jobsite stockpile" },
        { value: "pit_quarry", label: "Pit / quarry" },
        { value: "plant", label: "Plant / yard" },
      ]),
      sField("dumpSiteType", "Dump site", [
        { value: "approved_dump", label: "Approved dump / landfill" },
        { value: "recycle_yard", label: "Recycle yard" },
        { value: "quarry_fill", label: "Quarry / fill site" },
        { value: "onsite_fill", label: "On-site fill (no tip fee)" },
      ]),
      nField("dumpFeePerTon", "Dump / tipping ($/ton)", { step: 0.5 }),
      nField("fuelSurchargePct", "Fuel surcharge (%)", { step: 0.5 }),
      nField("permitFee", "Permits ($)"),
      nField("overweightFee", "Overweight ($)"),
      nField("tarpLoads", "Tarped loads"),
      nField("loaderHours", "Loader load-out (hours)", { step: 0.5 }),
      nField("excavatorHours", "Excavator load-out (hours)", { step: 0.5 }),
      nField("minimumLoads", "Minimum loads"),
      nField("mobilizationFee", "Mobilization ($)"),
      nField("pricePerLoad", "Haul ($/load)"),
      nField("pricePerTon", "Haul ($/ton)", { step: 0.25 }),
      nField("pricePerCy", "Haul ($/CY)", { step: 0.25 }),
      nField("loadedMilePrice", "Loaded mile ($)"),
      nField("emptyMilePrice", "Empty return mile ($)"),
      nField("hourlyTruckRate", "Truck + driver ($/hr)"),
      nField("waitHourPrice", "Wait time ($/hr)"),
      nField("nightWeekendPct", "Night / weekend (%)", { step: 1 }),
      nField("tarpPricePerLoad", "Tarping ($/load)"),
      nField("loaderRatePerHour", "Loader ($/hr)"),
      nField("excavatorRatePerHour", "Excavator load-out ($/hr)"),
      nField("laborRatePerHour", "Driver labor ($/hr)"),
    ],
  },
};

export const EXTRA_TRADE_SCOPE_LAYOUT = {
  lawn_care: [
    { id: "mow", label: "Mowing & edging", optional: false, fieldKeys: ["lawnSqFt", "mowingVisits", "mowingPricePerVisit", "edgingLf", "edgingPricePerLf"] },
    { id: "fert", label: "Fertilizer", optional: false, fieldKeys: ["fertilizerApps", "fertilizerPricePerApp"] },
    { id: "aerate", label: "Aeration", optional: true, enableKey: "includeAeration", fieldKeys: ["aerationPricePerSqFt"] },
    { id: "seed", label: "Overseed", optional: true, enableKey: "includeOverseed", fieldKeys: ["seedLbs", "seedPricePerLb"] },
    { id: "weed", label: "Weed control", optional: true, enableKey: "includeWeedControl", fieldKeys: ["weedControlPrice"] },
    { id: "seasonal", label: "Leaves & hedges", optional: false, fieldKeys: ["leafCleanupVisits", "leafCleanupPrice", "hedgeTrimHours", "laborRatePerHour"] },
  ],
  appliance_repair: [
    { id: "call", label: "Service call", optional: false, fieldKeys: ["applianceCount", "diagnosticFee", "tripCharge"] },
    { id: "parts", label: "Parts & labor", optional: false, fieldKeys: ["partCount", "partPriceEach", "sealGasketCount", "sealGasketPrice", "beltCount", "beltPrice", "drainPumpCount", "drainPumpPrice", "laborHours", "laborRatePerHour"] },
    { id: "haul", label: "Haul away", optional: true, enableKey: "includeHaulAway", fieldKeys: ["haulAwayPrice"] },
  ],
  carpentry: [
    { id: "framing", label: "Framing lumber", optional: false, fieldKeys: ["framingBf", "lumberPricePerBf"] },
    { id: "trim", label: "Trim & doors", optional: false, fieldKeys: ["trimLf", "trimPricePerLf", "doorCount", "doorPriceEach", "hardwareKitPrice"] },
    { id: "fasteners", label: "Fasteners, sheathing & labor", optional: false, fieldKeys: ["blockingBf", "sheathingSheets", "sheathingSheetPrice", "crownLf", "crownPricePerLf", "fastenerBoxCount", "fastenerBoxPrice", "adhesiveTubes", "adhesivePrice", "laborRatePerHour"] },
  ],
  carpet_cleaning: [
    { id: "area", label: "Carpet area", optional: false, fieldKeys: ["carpetSqFt", "roomCount", "stairFlights", "cleaningPricePerSqFt", "stairPricePerFlight", "furnitureMoves", "furnitureMovePrice"] },
    { id: "deodorize", label: "Deodorizer", optional: true, enableKey: "includeDeodorizer", fieldKeys: ["deodorizerPrice"] },
    { id: "pet", label: "Pet treatment", optional: true, enableKey: "includePetTreatment", fieldKeys: ["petTreatmentPrice"] },
    { id: "protect", label: "Protector", optional: true, enableKey: "includeProtector", fieldKeys: ["protectorPricePerSqFt"] },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  chimney: [
    { id: "sweep", label: "Sweep", optional: false, fieldKeys: ["flueCount", "sweepPriceEach"] },
    { id: "inspect", label: "Inspection", optional: true, enableKey: "includeInspection", fieldKeys: ["inspectionPrice"] },
    { id: "cap", label: "Chimney cap", optional: true, enableKey: "includeCap", fieldKeys: ["capPrice"] },
    { id: "liner", label: "Liner", optional: true, enableKey: "includeLiner", fieldKeys: ["linerLf", "linerPricePerLf"] },
    { id: "crown", label: "Crown repair", optional: true, enableKey: "includeCrownRepair", fieldKeys: ["crownRepairPrice"] },
    { id: "flash", label: "Flashing & dampers", optional: false, fieldKeys: ["flashingLf", "flashingPricePerLf", "damperCount", "damperPrice"] },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  demolition: [
    { id: "scope", label: "Demo scope", optional: false, fieldKeys: ["demoSqFt", "debrisCy"] },
    { id: "haul", label: "Dumpsters & consumables", optional: false, fieldKeys: ["dumpsterCount", "dumpsterPrice", "haulLoads", "dumpFeePerLoad", "dustControlKitPrice", "sawBladeCount", "sawBladePrice", "laborRatePerHour"] },
    { id: "fence", label: "Temporary fence", optional: true, enableKey: "includeTempFence", fieldKeys: ["tempFenceLf", "tempFencePricePerLf"] },
  ],
  dog_walking: [
    { id: "walks", label: "Walk schedule", optional: false, fieldKeys: ["visitCount", "dogCount", "minutesPerWalk", "pricePerWalk", "extraDogPrice", "laborRatePerHour"] },
    { id: "supplies", label: "Walk supplies & access", optional: false, fieldKeys: ["wasteBagPacks", "wasteBagPackPrice", "keyPickupFee", "feedingVisits", "feedingPrice"] },
  ],
  elevator_maintenance: [
    { id: "pm", label: "Preventive visits", optional: false, fieldKeys: ["elevatorCount", "monthlyVisits", "inspectionPrice"] },
    { id: "callback", label: "Callbacks & parts", optional: false, fieldKeys: ["callbackVisits", "callbackPrice", "partsKitPrice", "doorRollerCount", "doorRollerPrice", "lampCount", "lampPrice", "laborRatePerHour"] },
    { id: "oil", label: "Machine oil", optional: true, enableKey: "includeOilChange", fieldKeys: ["oilPrice"] },
  ],
  excavation: [
    { id: "earth", label: "Cut & fill", optional: false, fieldKeys: ["cutCy", "fillCy", "fillPricePerCy", "haulLoads", "haulPricePerLoad", "machineHours", "machineRatePerHour"] },
    { id: "dewater", label: "Dewatering", optional: true, enableKey: "includeDewater", fieldKeys: ["dewaterHours", "dewaterPricePerHour"] },
    { id: "fabric", label: "Geotextile", optional: false, fieldKeys: ["fabricSqYd", "fabricPricePerSqYd"] },
    { id: "base", label: "Base gravel", optional: false, fieldKeys: ["gravelTons", "gravelPricePerTon"] },
    { id: "compact", label: "Compaction", optional: true, enableKey: "includeCompaction", fieldKeys: [] },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  fencing: [
    { id: "run", label: "Fence run", optional: false, fieldKeys: ["fenceLf", "fenceHeightFt", "postSpacingFt", "panelPricePerLf", "postPriceEach"] },
    { id: "gates", label: "Gates, rails & hardware", optional: false, fieldKeys: ["gateCount", "gatePriceEach", "railLf", "railPricePerLf", "hingeKitCount", "hingeKitPrice", "latchCount", "latchPrice", "concreteBagsPerPost", "concreteBagPrice", "laborRatePerHour"] },
  ],
  flooring: [
    { id: "floor", label: "Flooring takeoff", optional: false, fieldKeys: ["floorSqFt", "wastePct", "flooringPricePerSqFt"] },
    { id: "under", label: "Underlayment", optional: true, enableKey: "includeUnderlayment", fieldKeys: ["underlaymentPricePerSqFt"] },
    { id: "moisture", label: "Moisture barrier", optional: true, enableKey: "includeMoistureBarrier", fieldKeys: ["moistureBarrierPricePerSqFt"] },
    { id: "trim", label: "Prep, adhesive & transitions", optional: false, fieldKeys: ["floorPrepSqFt", "floorPrepPricePerSqFt", "adhesiveBucketCount", "adhesiveBucketPrice", "transitionCount", "transitionPriceEach", "shoeMoldingLf", "shoeMoldingPricePerLf", "laborRatePerHour"] },
  ],
  garage_door: [
    { id: "doors", label: "Doors", optional: false, fieldKeys: ["doorCount", "rollerHingeKitPrice", "weatherSealLf", "weatherSealPricePerLf", "cablePairCount", "cablePairPrice", "remoteCount", "remotePrice"] },
    { id: "eyes", label: "Photo eyes", optional: true, enableKey: "includePhotoEyes", fieldKeys: ["photoEyePrice"] },
    { id: "springs", label: "Torsion springs", optional: true, enableKey: "includeSpringReplace", fieldKeys: ["springPairPrice"] },
    { id: "opener", label: "Opener", optional: true, enableKey: "includeOpener", fieldKeys: ["openerPrice"] },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  irrigation: [
    { id: "heads", label: "Heads & valves", optional: false, fieldKeys: ["zoneCount", "headCount", "headPriceEach", "valveCount", "valvePriceEach"] },
    { id: "pipe", label: "Pipe, wire & controller", optional: false, fieldKeys: ["pipeLf", "pipePricePerLf", "fittingKitPrice", "wireLf", "wirePricePerLf", "controllerPrice", "laborRatePerHour"] },
    { id: "rain", label: "Rain sensor", optional: true, enableKey: "includeRainSensor", fieldKeys: ["rainSensorPrice"] },
    { id: "backflow", label: "Backflow", optional: true, enableKey: "includeBackflow", fieldKeys: ["backflowPrice"] },
  ],
  concierge: [
    { id: "visits", label: "Visits", optional: false, fieldKeys: ["visitCount", "hoursPerVisit", "hourlyRate"] },
    { id: "expenses", label: "Errands, wait & mileage", optional: false, fieldKeys: ["errandAllowance", "mileage", "mileageRate", "waitHours", "afterHoursVisits", "afterHoursRate", "groceryStops", "groceryStopPrice"] },
  ],
  locksmith: [
    { id: "call", label: "Service call", optional: false, fieldKeys: ["lockCount", "tripCharge", "hardwarePriceEach", "keyCopyCount", "keyCopyPrice", "deadboltCount", "deadboltPrice"] },
    { id: "rekey", label: "Rekey", optional: true, enableKey: "includeRekey", fieldKeys: ["rekeyPriceEach"] },
    { id: "lockout", label: "Lockout", optional: true, enableKey: "includeLockout", fieldKeys: ["lockoutPrice"] },
    { id: "after", label: "After hours", optional: true, enableKey: "includeAfterHours", fieldKeys: ["afterHoursFee"] },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  paving: [
    { id: "mix", label: "Asphalt & tack", optional: false, fieldKeys: ["paveSqFt", "asphaltTons", "asphaltPricePerTon", "tackGallons", "tackPricePerGallon"] },
    { id: "base", label: "Base, mill & edges", optional: false, fieldKeys: ["baseTons", "basePricePerTon", "millSqFt", "millPricePerSqFt", "edgeLf", "edgePricePerLf", "laborRatePerHour"] },
    { id: "seal", label: "Sealcoat", optional: true, enableKey: "includeSealcoat", fieldKeys: ["sealcoatPricePerSqFt"] },
  ],
  pest_control: [
    { id: "treat", label: "Treatment area", optional: false, fieldKeys: ["interiorSqFt", "perimeterLf", "visitCount", "treatmentPricePerVisit"] },
    { id: "bait", label: "Bait, monitors & labor", optional: false, fieldKeys: ["baitStationCount", "baitStationPrice", "glueBoardCount", "glueBoardPrice", "monitorVisitCount", "monitorPrice", "laborRatePerHour"] },
    { id: "rodent", label: "Rodent", optional: true, enableKey: "includeRodent", fieldKeys: ["rodentPrice"] },
    { id: "wasp", label: "Wasp nests", optional: true, enableKey: "includeWasp", fieldKeys: ["waspNestCount", "waspPriceEach"] },
  ],
  pool_spa: [
    { id: "service", label: "Service visits", optional: false, fieldKeys: ["serviceVisits", "visitPrice", "chemicalKitPrice", "shockBags", "shockBagPrice", "spaVisitCount", "spaVisitPrice"] },
    { id: "cover", label: "Cover clean", optional: true, enableKey: "includeCoverClean", fieldKeys: ["coverCleanPrice"] },
    { id: "filter", label: "Filter cartridge", optional: true, enableKey: "includeFilterClean", fieldKeys: ["filterCartridgePrice"] },
    { id: "salt", label: "Salt cell", optional: true, enableKey: "includeSaltCell", fieldKeys: ["saltCellPrice"] },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  pressure_washing: [
    { id: "house", label: "House wash", optional: true, enableKey: "includeHouseWash", fieldKeys: ["surfaceSqFt", "houseWashPricePerSqFt"] },
    { id: "flat", label: "Flatwork wash", optional: true, enableKey: "includeFlatwork", fieldKeys: ["flatworkSqFt", "flatworkPricePerSqFt"] },
    { id: "deck", label: "Deck wash", optional: true, enableKey: "includeDeck", fieldKeys: ["deckSqFt", "deckPricePerSqFt"] },
    { id: "fencewash", label: "Fence wash", optional: true, enableKey: "includeFenceWash", fieldKeys: ["fenceLf", "fencePricePerLf"] },
    { id: "chem", label: "Detergent, plants & labor", optional: false, fieldKeys: ["detergentGallons", "detergentPricePerGallon", "plantProtectPrice", "laborRatePerHour"] },
  ],
  property_maintenance: [
    { id: "visit", label: "Visit & punch list", optional: false, fieldKeys: ["visitHours", "punchTaskCount", "supplyKitPrice"] },
    { id: "consumables", label: "Filters, lamps, batteries, labor", optional: false, fieldKeys: ["filterCount", "filterPriceEach", "bulbCount", "bulbPriceEach", "batteryCount", "batteryPriceEach", "weatherstripLf", "weatherstripPricePerLf", "caulkTubes", "caulkPrice", "laborRatePerHour"] },
  ],
  restoration: [
    { id: "dry", label: "Drying equipment", optional: false, fieldKeys: ["affectedSqFt", "dryingDays", "airMoverCount", "airMoverDayPrice", "dehuCount", "dehuDayPrice"] },
    { id: "clean", label: "Antimicrobial, containment & tear-out", optional: false, fieldKeys: ["antimicrobialGallons", "antimicrobialPricePerGallon", "tearOutSqFt", "tearOutPricePerSqFt", "containmentSqFt", "polyRollPrice", "ppeKitPrice", "laborRatePerHour"] },
    { id: "map", label: "Moisture map", optional: true, enableKey: "includeMoistureMap", fieldKeys: ["moistureMapPrice"] },
  ],
  snow_removal: [
    { id: "plow", label: "Plow & sidewalk", optional: false, fieldKeys: ["lotSqFt", "sidewalkLf", "stormEvents", "plowPricePerEvent", "sidewalkPricePerEvent"] },
    { id: "salt", label: "Ice melt, sand & labor", optional: false, fieldKeys: ["saltBags", "saltBagPrice", "sandBags", "sandBagPrice", "afterHoursEvents", "afterHoursFee", "laborRatePerHour"] },
    { id: "haul", label: "Haul snow", optional: true, enableKey: "includeHaulSnow", fieldKeys: ["haulLoads", "haulPricePerLoad"] },
  ],
  tile: [
    { id: "tile", label: "Tile takeoff", optional: false, fieldKeys: ["tileSqFt", "wastePct", "tilePricePerSqFt", "backerSheetCount", "backerSheetPrice"] },
    { id: "set", label: "Thinset, grout, trim, labor", optional: false, fieldKeys: ["thinsetBagCount", "thinsetBagPrice", "groutBagCount", "groutBagPrice", "spacerBagPrice", "sealantTubeCount", "sealantPrice", "trimPieceCount", "trimPiecePrice", "laborRatePerHour"] },
  ],
  well_services: [
    { id: "pump", label: "Pump", optional: true, enableKey: "includePump", fieldKeys: ["pumpPrice"] },
    { id: "tank", label: "Pressure tank", optional: true, enableKey: "includePressureTank", fieldKeys: ["pressureTankPrice"] },
    { id: "pipe", label: "Drop pipe, valves & adapter", optional: false, fieldKeys: ["dropPipeLf", "dropPipePricePerLf", "pitlessAdapterPrice", "checkValveCount", "checkValvePrice", "wireSpliceKitPrice", "laborRatePerHour"] },
    { id: "switch", label: "Pressure switch", optional: true, enableKey: "includePressureSwitch", fieldKeys: ["pressureSwitchPrice"] },
    { id: "chlorine", label: "Chlorinate", optional: true, enableKey: "includeChlorinate", fieldKeys: ["chlorinatePrice"] },
  ],
  window_cleaning: [
    { id: "glass", label: "Glass, tracks & skylights", optional: false, fieldKeys: ["windowCount", "storyCount", "pricePerPane", "trackCount", "trackPriceEach", "skylightCount", "skylightPriceEach"] },
    { id: "hardwater", label: "Hard-water stains", optional: true, enableKey: "includeHardWater", fieldKeys: ["hardWaterPaneCount", "hardWaterPriceEach"] },
    { id: "screens", label: "Screens", optional: true, enableKey: "includeScreens", fieldKeys: ["screenCount", "screenPriceEach"] },
    { id: "labor", label: "Labor rate", optional: false, fieldKeys: ["laborRatePerHour"] },
  ],
  semi_hauling: [
    { id: "haul", label: "Material, truck & loads", optional: false, fieldKeys: ["materialType", "truckType", "loadCount", "cubicYards", "tons", "loadedMiles", "emptyMiles"] },
    { id: "sites", label: "Load site, dump site & tipping", optional: true, enableKey: "includeSemiDumpFees", fieldKeys: ["loadSiteType", "dumpSiteType", "dumpFeePerTon"] },
    { id: "hourly", label: "Hourly truck, wait, night / weekend", optional: true, enableKey: "includeSemiHourly", fieldKeys: ["truckHours", "waitHours", "nightWeekend"] },
    { id: "travel", label: "Travel time: yard or shop to first load, and last unload back to the yard", optional: true, enableKey: "includeSemiTravelTime", fieldKeys: ["travelHours", "laborRatePerHour"] },
    { id: "surcharge", label: "Fuel, permits, overweight, tarping", optional: true, enableKey: "includeSemiSurcharges", fieldKeys: ["fuelSurchargePct", "permitFee", "overweightFee", "tarpLoads"] },
    { id: "loadout", label: "Loader / excavator load-out", optional: true, enableKey: "includeSemiLoadOut", fieldKeys: ["loaderHours", "excavatorHours"] },
    { id: "minimum", label: "Minimum load & mobilization", optional: true, enableKey: "includeSemiMinimum", fieldKeys: ["minimumLoads", "mobilizationFee"] },
    { id: "rates", label: "Haul rates", optional: false, fieldKeys: ["pricePerLoad", "pricePerTon", "pricePerCy", "loadedMilePrice", "emptyMilePrice", "hourlyTruckRate", "waitHourPrice", "tarpPricePerLoad", "loaderRatePerHour", "excavatorRatePerHour", "laborRatePerHour"] },
  ],
};

export function computeLawnCareTradeEstimate(inputs = {}) {
  const lawnSqFt = num(inputs.lawnSqFt, 6000);
  const visits = num(inputs.mowingVisits, 4);
  const laborRate = num(inputs.laborRatePerHour, 48);
  const services = [];
  if (visits > 0) {
    services.push(
      inputs.priceBy === "visit"
        ? serviceRow("lawn-mow", "Mowing, trim, blow", `${visits} visit(s)`, visits, num(inputs.mowingPricePerVisit, 75))
        : serviceRow("lawn-mow", "Mowing, trim, blow", `${lawnSqFt} sq ft × ${visits} visit(s), priced per 1,000 sq ft`, (lawnSqFt * visits) / 1000, num(inputs.mowingPricePer1000, 12.5)),
    );
  }
  const edgingLf = num(inputs.edgingLf, 220);
  if (edgingLf > 0) {
    services.push(serviceRow("lawn-edge", "Hard-edge sidewalks & beds", visits > 0 ? `${edgingLf} LF × ${visits} visit(s)` : `${edgingLf} LF`, round2(edgingLf * (visits || 1)), num(inputs.edgingPricePerLf, 0.35)));
  }
  const fertApps = num(inputs.fertilizerApps, 2);
  if (fertApps > 0) {
    services.push(serviceRow("lawn-fert", "Granular fertilizer", `${fertApps} application(s)`, fertApps, num(inputs.fertilizerPricePerApp, 85)));
  }
  if (on(inputs, "includeAeration")) {
    services.push(serviceRow("lawn-aeration", "Core aeration", `${num(inputs.aerationSqFt)} sq ft`, num(inputs.aerationSqFt), num(inputs.aerationPricePerSqFt, 0.04)));
  }
  if (on(inputs, "includeOverseed")) {
    const seedLbs = num(inputs.seedLbs, 20);
    services.push(serviceRow("lawn-seed", "Turf seed", `${seedLbs} lbs`, seedLbs, num(inputs.seedPricePerLb, 4.5)));
  }
  if (on(inputs, "includeWeedControl")) {
    services.push(serviceRow("lawn-weed", "Broadleaf weed control", "Selective herbicide application", 1, num(inputs.weedControlPrice, 65)));
  }
  const leafVisits = num(inputs.leafCleanupVisits, 1);
  if (leafVisits > 0) {
    services.push(serviceRow("lawn-leaves", "Leaf cleanup & haul", `${leafVisits} visit(s)`, leafVisits, num(inputs.leafCleanupPrice, 180)));
  }
  const hedgeHours = num(inputs.hedgeTrimHours, 2);
  const laborHours = round2(Math.max(2, visits * 1.4 + leafVisits * 2 + hedgeHours + (on(inputs, "includeAeration") ? 1.5 : 0)));
  if (hedgeHours > 0) {
    services.push(laborRow("labor-hedge", "Labor — hedge & shrub trim", hedgeHours, laborRate, "Shape hedges and foundation shrubs"));
  }
  services.push(laborRow("labor-lawn", "Labor — lawn crew", laborHours, laborRate, "Mow, edge, seasonal lawn tasks"));
  return finish("lawn_care", { lawnSqFt, visits, edgingLf }, laborHours + hedgeHours, services, `Lawn care: ${visits} mowing visit(s)${lawnSqFt > 0 ? `, ${lawnSqFt} sq ft` : ""}.`);
}

export function computeApplianceRepairTradeEstimate(inputs = {}) {
  const appliances = num(inputs.applianceCount, 1);
  const parts = num(inputs.partCount, 2);
  const services = [
    serviceRow("appliance-trip", "Trip / service call", `${appliances} appliance(s)`, 1, num(inputs.tripCharge, 45)),
    serviceRow("appliance-diagnostic", "Diagnostic", "Test, fault find, quote repair", appliances, num(inputs.diagnosticFee, 89)),
  ];
  if (parts > 0) {
    services.push(serviceRow("appliance-parts", "Replacement parts", "OEM / equivalent parts", parts, num(inputs.partPriceEach, 65)));
  }
  const seals = num(inputs.sealGasketCount, 1);
  if (seals > 0) {
    services.push(serviceRow("appliance-seals", "Door seals / gaskets", `${seals} seal(s)`, seals, num(inputs.sealGasketPrice, 42)));
  }
  const belts = num(inputs.beltCount, 0);
  if (belts > 0) {
    services.push(serviceRow("appliance-belts", "Drive belts", `${belts} belt(s)`, belts, num(inputs.beltPrice, 28)));
  }
  const pumps = num(inputs.drainPumpCount, 0);
  if (pumps > 0) {
    services.push(serviceRow("appliance-drain-pump", "Drain pumps", `${pumps} pump(s)`, pumps, num(inputs.drainPumpPrice, 55)));
  }
  if (on(inputs, "includeHaulAway", false)) {
    services.push(serviceRow("appliance-haul", "Haul away failed unit", "Remove and recycle", num(inputs.haulAwayCount, 1), num(inputs.haulAwayPrice, 75)));
  }
  return finish("appliance_repair", { appliances, parts }, 0, services, `Appliance repair: ${appliances} appliance(s).`);
}

export function computeCarpentryTradeEstimate(inputs = {}) {
  const framingBf = num(inputs.framingBf, 240);
  const trimLf = num(inputs.trimLf, 80);
  const doors = num(inputs.doorCount, 2);
  const laborRate = num(inputs.laborRatePerHour, 72);
  const laborHours = round2(Math.max(6, framingBf / 40 + trimLf / 20 + doors * 1.5));
  const services = [];
  if (framingBf > 0) {
    services.push(serviceRow("carpentry-lumber", "Framing lumber", `${framingBf} BF`, framingBf, num(inputs.lumberPricePerBf, 1.15)));
  }
  if (trimLf > 0) {
    services.push(serviceRow("carpentry-trim", "Casing / base trim", `${trimLf} LF`, trimLf, num(inputs.trimPricePerLf, 2.4)));
  }
  if (doors > 0) {
    services.push(serviceRow("carpentry-doors", "Door slabs & jambs", `${doors} opening(s)`, doors, num(inputs.doorPriceEach, 185)));
    services.push(serviceRow("carpentry-hardware", "Hinges & locksets kit", "Carpentry hardware", 1, num(inputs.hardwareKitPrice, 55)));
  }
  const boxes = num(inputs.fastenerBoxCount, 3);
  services.push(serviceRow("carpentry-fasteners", "Nails / screws", `${boxes} box(es)`, boxes, num(inputs.fastenerBoxPrice, 18)));
  const blocking = num(inputs.blockingBf, 20);
  if (blocking > 0) {
    services.push(serviceRow("carpentry-blocking", "Blocking lumber", `${blocking} BF`, blocking, num(inputs.lumberPricePerBf, 1.15)));
  }
  const sheathing = num(inputs.sheathingSheets, 0);
  if (sheathing > 0) {
    services.push(serviceRow("carpentry-sheathing", "Sheathing", `${sheathing} sheet(s)`, sheathing, num(inputs.sheathingSheetPrice, 28)));
  }
  const crown = num(inputs.crownLf, 0);
  if (crown > 0) {
    services.push(serviceRow("carpentry-crown", "Crown / specialty trim", `${crown} LF`, crown, num(inputs.crownPricePerLf, 3.1)));
  }
  const adhesive = num(inputs.adhesiveTubes, 2);
  if (adhesive > 0) {
    services.push(serviceRow("carpentry-adhesive", "Construction adhesive", `${adhesive} tube(s)`, adhesive, num(inputs.adhesivePrice, 8)));
  }
  services.push(laborRow("labor-carpentry-layout", "Labor — layout & cut", round2(laborHours * 0.35), laborRate, "Measure, cut, fit"));
  services.push(laborRow("labor-carpentry-install", "Labor — install & finish carpentry", round2(laborHours * 0.65), laborRate, "Fasten, hang, cope, nail"));
  return finish("carpentry", { framingBf, trimLf, doors }, laborHours, services, `Carpentry: ${framingBf} BF framing, ${trimLf} LF trim, ${doors} door(s).`);
}

export function computeCarpetCleaningTradeEstimate(inputs = {}) {
  const carpetSqFt = num(inputs.carpetSqFt, 900);
  const rooms = num(inputs.roomCount, 4);
  const stairs = num(inputs.stairFlights, 1);
  const laborRate = num(inputs.laborRatePerHour, 50);
  const laborHours = round2(Math.max(2, carpetSqFt / 280 + rooms * 0.2 + stairs * 0.4));
  const services = [
    serviceRow("carpet-extract", "Hot-water extraction", `${carpetSqFt} sq ft`, carpetSqFt, num(inputs.cleaningPricePerSqFt, 0.28)),
    serviceRow("carpet-rooms", "Carpet cleaning by room", `${rooms} room(s)`, rooms, num(inputs.roomPriceEach, 55)),
  ];
  if (stairs > 0) {
    services.push(serviceRow("carpet-stairs", "Stair cleaning", `${stairs} flight(s)`, stairs, num(inputs.stairPricePerFlight, 28)));
  }
  const furniture = num(inputs.furnitureMoves, 4);
  if (furniture > 0) {
    services.push(serviceRow("carpet-furniture", "Furniture moves", `${furniture} piece(s)`, furniture, num(inputs.furnitureMovePrice, 12)));
  }
  if (on(inputs, "includeDeodorizer")) {
    services.push(serviceRow("carpet-deodorizer", "Deodorizer", "Whole-area deodorizer", 1, num(inputs.deodorizerPrice, 35)));
  }
  if (on(inputs, "includePetTreatment")) {
    services.push(serviceRow("carpet-pet", "Pet odor treatment", "Enzyme treatment", 1, num(inputs.petTreatmentPrice, 45)));
  }
  if (on(inputs, "includeProtector")) {
    services.push(serviceRow("carpet-protector", "Carpet protector", `${num(inputs.protectorSqFt)} sq ft`, num(inputs.protectorSqFt), num(inputs.protectorPricePerSqFt, 0.12)));
  }
  services.push(laborRow("labor-carpet", "Labor — pre-spray & extract", laborHours, laborRate, "Furniture move light, extract, groom"));
  return finish("carpet_cleaning", { carpetSqFt, rooms, stairs }, laborHours, services, carpetSqFt > 0 ? `Carpet cleaning ${carpetSqFt} sq ft.` : `Carpet cleaning ${rooms} room(s).`);
}

export function computeChimneyTradeEstimate(inputs = {}) {
  const flues = num(inputs.flueCount, 1);
  const laborRate = num(inputs.laborRatePerHour, 85);
  const laborHours = round2(Math.max(1.5, flues * 1.25 + (on(inputs, "includeLiner") ? num(inputs.linerLf, 18) / 10 : 0)));
  const services = [
    serviceRow("chimney-sweep", "Chimney sweep", `${flues} flue(s)`, flues, num(inputs.sweepPriceEach, 189)),
  ];
  if (on(inputs, "includeInspection")) {
    services.push(serviceRow("chimney-inspect", "Level 1 chimney inspection", "Visual flue & firebox", 1, num(inputs.inspectionPrice, 75)));
  }
  if (on(inputs, "includeCap", false)) {
    services.push(serviceRow("chimney-cap", "Stainless chimney cap", "Cap & storm collar", flues, num(inputs.capPrice, 165)));
  }
  if (on(inputs, "includeLiner", false)) {
    const linerLf = num(inputs.linerLf, 18);
    services.push(serviceRow("chimney-liner", "Stainless flue liner", `${linerLf} LF`, linerLf, num(inputs.linerPricePerLf, 42)));
  }
  if (on(inputs, "includeCrownRepair", false)) {
    services.push(serviceRow("chimney-crown", "Crown repair", "Seal or rebuild crown", 1, num(inputs.crownRepairPrice, 285)));
  }
  const flashLf = num(inputs.flashingLf, 0);
  if (flashLf > 0) {
    services.push(serviceRow("chimney-flashing", "Chimney flashing", `${flashLf} LF`, flashLf, num(inputs.flashingPricePerLf, 18)));
  }
  const dampers = num(inputs.damperCount, 0);
  if (dampers > 0) {
    services.push(serviceRow("chimney-damper", "Damper", `${dampers} damper(s)`, dampers, num(inputs.damperPrice, 145)));
  }
  services.push(laborRow("labor-chimney", "Labor — sweep & inspect", laborHours, laborRate, "Drop cloths, brushes, camera if needed"));
  return finish("chimney", { flues }, laborHours, services, `Chimney: ${flues} flue(s) swept.`);
}

export function computeDemolitionTradeEstimate(inputs = {}) {
  const demoSqFt = num(inputs.demoSqFt, 400);
  const debrisCy = num(inputs.debrisCy, 12);
  const dumpsters = num(inputs.dumpsterCount, 0);
  const fenceLf = num(inputs.tempFenceLf, 40);
  const services = [
    serviceRow("demo-tear-out", "Demolition & tear-out", `${demoSqFt} sq ft`, demoSqFt, num(inputs.demoPricePerSqFt, 3.5)),
    serviceRow("demo-haul", "Debris haul & disposal", `${debrisCy} CY`, debrisCy, num(inputs.haulPricePerCy, 42)),
    serviceRow("demo-dumpster", "Demolition dumpster", `${dumpsters} dumpster(s)`, dumpsters, num(inputs.dumpsterPrice, 575)),
    serviceRow("demo-dust", "Dust control & floor protection", "Poly, zip poles, floor cover", 1, num(inputs.dustControlKitPrice, 95)),
    serviceRow("demo-blades", "Demolition saw blades", "Abrasive / carbide blades", num(inputs.sawBladeCount, 2), num(inputs.sawBladePrice, 28)),
  ];
  if (on(inputs, "includeTempFence", false)) {
    services.push(serviceRow("demo-temp-fence", "Temporary demo fence", `${fenceLf} LF`, fenceLf, num(inputs.tempFencePricePerLf, 4.5)));
  }
  return finish("demolition", { demoSqFt, debrisCy, dumpsters }, 0, services, `Demolition${demoSqFt > 0 ? ` ~${demoSqFt} sq ft` : ""}, ${debrisCy} CY debris.`);
}

export function computeDogWalkingTradeEstimate(inputs = {}) {
  const visits = num(inputs.visitCount, 10);
  const dogs = num(inputs.dogCount, 1);
  const minutes = num(inputs.minutesPerWalk, 30);
  const laborHours = round2((visits * dogs * minutes) / 60);
  const extraDogs = Math.max(0, dogs - 1);
  const services = [
    serviceRow("dog-walks", "Scheduled dog walks", `${visits} visit(s), ${dogs} dog(s), ${minutes} min`, visits, num(inputs.pricePerWalk, 22)),
    serviceRow("dog-bags", "Waste bag packs", "On-walk cleanup supplies", num(inputs.wasteBagPacks, 1), num(inputs.wasteBagPackPrice, 8)),
  ];
  if (extraDogs > 0) {
    services.push(serviceRow("dog-extra", "Additional dog", `${extraDogs} extra dog(s) × ${visits} visit(s)`, extraDogs * visits, num(inputs.extraDogPrice, 8)));
  }
  const keyFee = num(inputs.keyPickupFee, 0);
  if (keyFee > 0) {
    services.push(serviceRow("dog-keys", "Key pickup / lockbox", "Access coordination", 1, keyFee));
  }
  const feedVisits = num(inputs.feedingVisits, 0);
  if (feedVisits > 0) {
    services.push(serviceRow("dog-feed", "Feed / water add-on", `${feedVisits} visit(s)`, feedVisits, num(inputs.feedingPrice, 8)));
  }
  services.push(laborRow("labor-dog-walk", "Labor — walk time", laborHours, num(inputs.laborRatePerHour, 28), "On-leash walk and return"));
  return finish("dog_walking", { visits, dogs, minutes }, laborHours, services, `Dog walking: ${visits} visit(s) for ${dogs} dog(s).`);
}

export function computeElevatorMaintenanceTradeEstimate(inputs = {}) {
  const cars = num(inputs.elevatorCount, 1);
  const visits = num(inputs.monthlyVisits, 1);
  const callbacks = num(inputs.callbackVisits, 0);
  const laborRate = num(inputs.laborRatePerHour, 135);
  const laborHours = round2(Math.max(2, cars * visits * 2 + callbacks * 1.5));
  const services = [
    serviceRow("elevator-pm", "Preventive maintenance visit", `${cars} car(s) × ${visits} visit(s)`, cars * visits, num(inputs.inspectionPrice, 285)),
    serviceRow("elevator-parts", "Wear-parts kit", "Rollers, lamps, lubricants", cars, num(inputs.partsKitPrice, 120)),
  ];
  if (callbacks > 0) {
    services.push(serviceRow("elevator-callback", "Callback / trouble call", `${callbacks} visit(s)`, callbacks, num(inputs.callbackPrice, 195)));
  }
  const rollers = num(inputs.doorRollerCount, 8);
  if (rollers > 0) {
    services.push(serviceRow("elevator-rollers", "Door rollers / gibs", `${rollers} piece(s)`, rollers, num(inputs.doorRollerPrice, 14)));
  }
  if (on(inputs, "includeOilChange")) {
    services.push(serviceRow("elevator-oil", "Machine oil service", "Check and top off machine oil", cars, num(inputs.oilPrice, 65)));
  }
  const lamps = num(inputs.lampCount, 4);
  if (lamps > 0) {
    services.push(serviceRow("elevator-lamps", "Cab / pit lamps", `${lamps} lamp(s)`, lamps, num(inputs.lampPrice, 8)));
  }
  services.push(laborRow("labor-elevator", "Labor — inspect, lube, adjust", laborHours, laborRate, "Machine room, pit, cab, and door checks"));
  return finish("elevator_maintenance", { cars, visits, callbacks }, laborHours, services, `Elevator maintenance: ${cars} car(s), ${visits} PM visit(s).`);
}

export function computeExcavationTradeEstimate(inputs = {}) {
  const cutCy = num(inputs.cutCy, 40);
  const fillCy = num(inputs.fillCy, 18);
  const haulLoads = num(inputs.haulLoads, 3);
  const gravelTons = num(inputs.gravelTons, 12);
  const laborRate = num(inputs.laborRatePerHour, 95);
  const laborHours = round2(Math.max(8, cutCy * 0.2 + fillCy * 0.15 + gravelTons * 0.2));
  const services = [
    serviceRow("excavation-dig", "Digging", `${cutCy} CY`, cutCy, num(inputs.cutPricePerCy, 14)),
  ];
  if (haulLoads > 0) {
    services.push(serviceRow("excavation-haul", "Spoil haul-off", `${haulLoads} load(s)`, haulLoads, num(inputs.haulPricePerLoad, 185)));
  }
  if (fillCy > 0) {
    services.push(serviceRow("excavation-fill", "Structural fill", `${fillCy} CY placed`, fillCy, num(inputs.fillPricePerCy, 28)));
  }
  const machineHours = num(inputs.machineHours, 8);
  if (machineHours > 0) {
    services.push(serviceRow("excavation-machine", "Excavator / machine time", `${machineHours} hr`, machineHours, num(inputs.machineRatePerHour, 145)));
  }
  if (on(inputs, "includeDewater", false)) {
    const dw = num(inputs.dewaterHours, 4);
    services.push(serviceRow("excavation-dewater", "Dewatering", `${dw} hr`, dw, num(inputs.dewaterPricePerHour, 85)));
  }
  const fabric = num(inputs.fabricSqYd, 0);
  if (fabric > 0) {
    services.push(serviceRow("excavation-fabric", "Geotextile fabric", `${fabric} sq yd`, fabric, num(inputs.fabricPricePerSqYd, 1.8)));
  }
  if (gravelTons > 0) {
    services.push(serviceRow("excavation-gravel", "Base gravel", `${gravelTons} tons`, gravelTons, num(inputs.gravelPricePerTon, 38)));
  }
  if (on(inputs, "includeCompaction")) {
    services.push(serviceRow("excavation-compact", "Compaction", "Plate or roller passes", 1, num(inputs.compactionPrice, 165)));
  }
  services.push(laborRow("labor-excavation", "Labor — excavate, grade, compact", laborHours, laborRate, "Machine time and grade labor"));
  return finish("excavation", { cutCy, fillCy, haulLoads, gravelTons }, laborHours, services, `Excavation: ${machineHours > 0 ? `${machineHours} machine hour(s)` : `${cutCy} CY cut`}, ${fillCy} CY fill${gravelTons > 0 ? `, ${gravelTons} tons base` : ""}.`);
}

export function computeFencingTradeEstimate(inputs = {}) {
  const fenceLf = num(inputs.fenceLf, 150);
  const heightFt = num(inputs.fenceHeightFt, 6);
  const panelPrice = num(inputs.panelPricePerLf, 18);
  const posts = Math.max(0, num(inputs.postCount, 0));
  const gates = num(inputs.gateCount, 1);
  const bags = posts > 0 ? posts * Math.max(0, num(inputs.concreteBagsPerPost, 0)) : 0;
  const laborRate = num(inputs.laborRatePerHour, 62);
  const laborHours = round2(Math.max(8, fenceLf / 12 + gates * 1.5));
  const services = [
    serviceRow(
      "fence-panels",
      "Fence panels / pickets",
      heightFt === 6 ? `${fenceLf} LF × 6 ft` : `${fenceLf} LF × ${heightFt} ft. $${panelPrice} × (${heightFt} ft / 6 ft) = $${round2((panelPrice * heightFt) / 6)}`,
      fenceLf,
      round2((panelPrice * heightFt) / 6),
    ),
  ];
  if (posts > 0) {
    services.push(serviceRow("fence-posts", "Line / end / corner posts", `${posts} posts`, posts, num(inputs.postPriceEach, 22)));
  }
  if (bags > 0) {
    services.push(serviceRow("fence-concrete", "Post concrete", `${bags} bags`, bags, num(inputs.concreteBagPrice, 6.5)));
  }
  const railLf = num(inputs.railLf, 0);
  if (railLf > 0) {
    services.push(serviceRow("fence-rails", "Rails", `${railLf} LF`, railLf, num(inputs.railPricePerLf, 2.8)));
  }
  const hinges = num(inputs.hingeKitCount, 0);
  if (hinges > 0) {
    services.push(serviceRow("fence-hinges", "Gate hinge kits", `${hinges} kit(s)`, hinges, num(inputs.hingeKitPrice, 18)));
  }
  const latches = num(inputs.latchCount, 0);
  if (latches > 0) {
    services.push(serviceRow("fence-latch", "Latches", `${latches} latch(es)`, latches, num(inputs.latchPrice, 22)));
  }
  if (gates > 0) {
    services.push(serviceRow("fence-gates", "Walk / drive gates", `${gates} gate(s)`, gates, num(inputs.gatePriceEach, 285)));
  }
  services.push(laborRow("labor-fence-set", "Labor — set posts", round2(laborHours * 0.45), laborRate, "Layout, dig, set, brace"));
  services.push(laborRow("labor-fence-hang", "Labor — hang panels & gates", round2(laborHours * 0.55), laborRate, "Fasten, plumb, hardware"));
  return finish("fencing", { fenceLf, posts, gates, bags }, laborHours, services, `Fencing ${fenceLf} LF, ${posts} posts, ${gates} gate(s).`);
}

export function computeFlooringTradeEstimate(inputs = {}) {
  const floorSqFt = num(inputs.floorSqFt, 420);
  const wastePct = num(inputs.wastePct, 10);
  const orderSqFt = round2(floorSqFt * (1 + wastePct / 100));
  const laborRate = num(inputs.laborRatePerHour, 58);
  const laborHours = round2(Math.max(6, floorSqFt / 45));
  const services = [
    serviceRow("flooring-material", "Flooring material", `${orderSqFt} sq ft with ${wastePct}% waste`, orderSqFt, num(inputs.flooringPricePerSqFt, 4.8)),
  ];
  if (on(inputs, "includeUnderlayment")) {
    services.push(serviceRow("flooring-underlayment", "Underlayment", `${floorSqFt} sq ft`, floorSqFt, num(inputs.underlaymentPricePerSqFt, 0.45)));
  }
  if (on(inputs, "includeMoistureBarrier")) {
    services.push(serviceRow("flooring-moisture", "Moisture barrier", `${floorSqFt} sq ft`, floorSqFt, num(inputs.moistureBarrierPricePerSqFt, 0.22)));
  }
  const prep = num(inputs.floorPrepSqFt, floorSqFt);
  if (prep > 0) {
    services.push(serviceRow("flooring-prep", "Floor prep / leveling", `${prep} sq ft`, prep, num(inputs.floorPrepPricePerSqFt, 0.85)));
  }
  const shoe = num(inputs.shoeMoldingLf, 70);
  if (shoe > 0) {
    services.push(serviceRow("flooring-shoe", "Shoe / quarter round", `${shoe} LF`, shoe, num(inputs.shoeMoldingPricePerLf, 1.6)));
  }
  const adhesive = num(inputs.adhesiveBucketCount, 2);
  if (adhesive > 0) {
    services.push(serviceRow("flooring-adhesive", "Flooring adhesive", `${adhesive} bucket(s)`, adhesive, num(inputs.adhesiveBucketPrice, 48)));
  }
  const transitions = num(inputs.transitionCount, 3);
  if (transitions > 0) {
    services.push(serviceRow("flooring-transitions", "Transitions / reducers", `${transitions} piece(s)`, transitions, num(inputs.transitionPriceEach, 28)));
  }
  services.push(laborRow("labor-flooring", "Labor — prep & install flooring", laborHours, laborRate, "Acclimate, cut, glue or float, transitions"));
  return finish("flooring", { floorSqFt, orderSqFt, wastePct }, laborHours, services, `Flooring ${floorSqFt} sq ft (${orderSqFt} sq ft ordered).`);
}

export function computeGarageDoorTradeEstimate(inputs = {}) {
  const doors = num(inputs.doorCount, 1);
  const cables = num(inputs.cablePairCount, 1);
  const kits = num(inputs.rollerKitCount, 1);
  const sealLf = num(inputs.weatherSealLf, 18);
  const remotes = num(inputs.remoteCount, 2);
  const services = [
    serviceRow("garage-call", "Service call & tune-up", `${doors} door(s)`, 1, num(inputs.serviceCallFee, 75)),
  ];
  if (on(inputs, "includeSpringReplace")) {
    services.push(serviceRow("garage-springs", "Torsion spring pair", "Replace & wind", doors, num(inputs.springPairPrice, 185)));
  }
  if (on(inputs, "includeDoorHardware")) {
    services.push(serviceRow("garage-rollers", "Roller / hinge kit", `${kits} kit(s)`, kits, num(inputs.rollerHingeKitPrice, 65)));
    services.push(serviceRow("garage-cables", "Lift cable pairs", `${cables} pair(s)`, cables, num(inputs.cablePairPrice, 42)));
    services.push(serviceRow("garage-seal", "Bottom weather seal", `${sealLf} LF`, sealLf, num(inputs.weatherSealPricePerLf, 3.2)));
  }
  if (on(inputs, "includeOpener")) {
    services.push(serviceRow("garage-opener", "Garage door opener", "Head unit, rail, remotes", doors, num(inputs.openerPrice, 425)));
  }
  if (on(inputs, "includePhotoEyes")) {
    services.push(serviceRow("garage-photo-eyes", "Photo eyes", "Safety sensors", doors, num(inputs.photoEyePrice, 55)));
  }
  if (on(inputs, "includeRemotes")) {
    services.push(serviceRow("garage-remotes", "Remotes", `${remotes} remote(s)`, remotes, num(inputs.remotePrice, 28)));
  }
  return finish("garage_door", { doors }, 0, services, `Garage door service for ${doors} door(s).`);
}

export function computeIrrigationTradeEstimate(inputs = {}) {
  const zones = num(inputs.zoneCount, 4);
  const heads = num(inputs.headCount, 24);
  const valves = num(inputs.valveCount, zones);
  const pipeLf = num(inputs.pipeLf, 280);
  const laborRate = num(inputs.laborRatePerHour, 68);
  const laborHours = round2(Math.max(8, zones * 2 + heads * 0.2 + pipeLf / 40));
  const services = [
    serviceRow("irrigation-heads", "Spray / rotor heads", `${heads} heads`, heads, num(inputs.headPriceEach, 18)),
    serviceRow("irrigation-valves", "Zone valves", `${valves} valves`, valves, num(inputs.valvePriceEach, 42)),
    serviceRow("irrigation-pipe", "PVC / poly pipe", `${pipeLf} LF`, pipeLf, num(inputs.pipePricePerLf, 0.85)),
    serviceRow("irrigation-controller", "Irrigation controller", `${zones} zone timer`, 1, num(inputs.controllerPrice, 165)),
    serviceRow("irrigation-fittings", "Fittings / glue kit", "Tees, ells, primer, cement", 1, num(inputs.fittingKitPrice, 48)),
  ];
  const wireLf = num(inputs.wireLf, 220);
  if (wireLf > 0) {
    services.push(serviceRow("irrigation-wire", "Irrigation control wire", `${wireLf} LF`, wireLf, num(inputs.wirePricePerLf, 0.35)));
  }
  if (on(inputs, "includeRainSensor")) {
    services.push(serviceRow("irrigation-rain", "Rain sensor", "Wireless or wired rain shutoff", 1, num(inputs.rainSensorPrice, 42)));
  }
  if (on(inputs, "includeBackflow", false)) {
    services.push(serviceRow("irrigation-backflow", "Backflow preventer", "PVB / RPZ as specified", 1, num(inputs.backflowPrice, 165)));
  }
  services.push(laborRow("labor-irrigation-trench", "Labor — trench & pipe", round2(laborHours * 0.55), laborRate, "Layout, trench, glue laterals"));
  services.push(laborRow("labor-irrigation", "Labor — wire, program, test", round2(laborHours * 0.45), laborRate, "Valves, controller, coverage audit"));
  return finish("irrigation", { zones, heads, valves, pipeLf, wireLf }, laborHours, services, `Irrigation: ${zones} zones, ${heads} heads, ${pipeLf} LF pipe.`);
}

export function computeConciergeTradeEstimate(inputs = {}) {
  const visits = num(inputs.visitCount, 4);
  const hoursEach = num(inputs.hoursPerVisit, 0);
  const hours = round2(visits * hoursEach);
  const waitHours = num(inputs.waitHours, 0);
  const afterHours = num(inputs.afterHoursVisits, 0);
  const groceryStops = num(inputs.groceryStops, 0);
  const mileage = num(inputs.mileage, 0);
  const services = [
    serviceRow("concierge-visits", "Concierge visits", `${visits} visit(s)`, visits, num(inputs.pricePerVisit, 110)),
    laborRow("labor-concierge", "Concierge visit time", hours, num(inputs.hourlyRate, 55), `${visits} visit(s) × ${hoursEach} hr`),
    serviceRow("concierge-errands", "Errand / supply allowance", "Purchases and household supplies", 1, num(inputs.errandAllowance, 0)),
    serviceRow("concierge-mileage", "Mileage", `${mileage} miles`, mileage, num(inputs.mileageRate, 0.7)),
    serviceRow("concierge-grocery", "Grocery / pickup stops", `${groceryStops} stop(s)`, groceryStops, num(inputs.groceryStopPrice, 18)),
    laborRow("labor-concierge-wait", "Vendor wait time", waitHours, num(inputs.waitRate, 45), "On-site wait for vendors"),
    serviceRow("concierge-after-hours", "After-hours surcharge", `${afterHours} after-hours visit(s)`, afterHours, num(inputs.afterHoursRate, 75)),
  ];
  return finish("concierge", { visits, hours }, round2(hours + waitHours), services, `Concierge: ${visits} visit(s).`);
}

export function computeLocksmithTradeEstimate(inputs = {}) {
  const locks = num(inputs.lockCount, 3);
  const newLocks = num(inputs.newLockCount, 0);
  const keys = num(inputs.keyCopyCount, 0);
  const deadbolts = num(inputs.deadboltCount, 0);
  const services = [
    serviceRow("locksmith-trip", "Service call", "Dispatch", 1, num(inputs.tripCharge, 65)),
    serviceRow("locksmith-rekey", "Rekey locks", `${locks} lock(s)`, locks, num(inputs.rekeyPriceEach, 28)),
    serviceRow("locksmith-hardware", "New locks", `${newLocks} lock(s)`, newLocks, num(inputs.hardwarePriceEach, 85)),
    serviceRow("locksmith-deadbolt", "Deadbolts", `${deadbolts} deadbolt(s)`, deadbolts, num(inputs.deadboltPrice, 95)),
    serviceRow("locksmith-keys", "Duplicate keys", `${keys} key(s)`, keys, num(inputs.keyCopyPrice, 4.5)),
  ];
  if (on(inputs, "includeLockout", false)) {
    services.push(serviceRow("locksmith-lockout", "Lockout service", "Gain entry, no damage assumed", 1, num(inputs.lockoutPrice, 95)));
  }
  if (on(inputs, "includeAfterHours", false)) {
    services.push(serviceRow("locksmith-after-hours", "After-hours fee", "Nights / weekend dispatch", 1, num(inputs.afterHoursFee, 85)));
  }
  return finish("locksmith", { locks, newLocks, keys, deadbolts }, 0, services, `Locksmith: ${locks} lock(s) to rekey.`);
}

export function computePavingTradeEstimate(inputs = {}) {
  const paveSqFt = num(inputs.paveSqFt, 800);
  const asphaltTons = num(inputs.asphaltTons, 12);
  const laborRate = num(inputs.laborRatePerHour, 78);
  const laborHours = round2(Math.max(8, paveSqFt / 80 + asphaltTons * 0.25));
  const services = [
    serviceRow("paving-asphalt", "Hot-mix asphalt", `${asphaltTons} tons, ${paveSqFt} sq ft`, asphaltTons, num(inputs.asphaltPricePerTon, 145)),
  ];
  const baseTons = num(inputs.baseTons, 18);
  if (baseTons > 0) {
    services.unshift(serviceRow("paving-base", "Aggregate base", `${baseTons} tons`, baseTons, num(inputs.basePricePerTon, 32)));
  }
  const tackGallons = num(inputs.tackGallons, 8);
  if (tackGallons > 0) {
    services.push(serviceRow("paving-tack", "Tack coat", `${tackGallons} gal`, tackGallons, num(inputs.tackPricePerGallon, 6.5)));
  }
  const millSqFt = num(inputs.millSqFt, 0);
  if (millSqFt > 0) {
    services.push(serviceRow("paving-mill", "Milling", `${millSqFt} sq ft`, millSqFt, num(inputs.millPricePerSqFt, 1.8)));
  }
  const edgeLf = num(inputs.edgeLf, 80);
  if (edgeLf > 0) {
    services.push(serviceRow("paving-edge", "Asphalt edge / shoulder", `${edgeLf} LF`, edgeLf, num(inputs.edgePricePerLf, 2.4)));
  }
  if (on(inputs, "includeSealcoat", false)) {
    services.push(serviceRow("paving-seal", "Sealcoat", `${num(inputs.sealcoatSqFt)} sq ft`, num(inputs.sealcoatSqFt), num(inputs.sealcoatPricePerSqFt, 0.22)));
  }
  services.push(laborRow("labor-paving-base", "Labor — grade & base", round2(laborHours * 0.4), laborRate, "Fine grade and compact base"));
  services.push(laborRow("labor-paving", "Labor — place, roll, finish", round2(laborHours * 0.6), laborRate, "Paver, roller, lute, edges"));
  return finish("paving", { paveSqFt, asphaltTons, millSqFt }, laborHours, services, `Paving ${paveSqFt} sq ft, ${asphaltTons} tons asphalt.`);
}

export function computePestControlTradeEstimate(inputs = {}) {
  const visits = num(inputs.visitCount, 1);
  const perimeterLf = num(inputs.perimeterLf, 0);
  const stations = num(inputs.baitStationCount, 0);
  const boards = num(inputs.glueBoardCount, 0);
  const nests = num(inputs.waspNestCount, 1);
  const monitors = num(inputs.monitorVisitCount, 0);
  const services = [
    serviceRow("pest-treatment", "Pest treatment", `${visits} visit(s)`, visits, num(inputs.treatmentPricePerVisit, 145)),
    serviceRow("pest-perimeter", "Exterior perimeter treatment", `${perimeterLf} LF`, perimeterLf, num(inputs.perimeterPricePerLf, 0.45)),
    serviceRow("pest-bait", "Bait stations", `${stations} stations`, stations, num(inputs.baitStationPrice, 12)),
    serviceRow("pest-glue", "Glue boards / monitors", `${boards} board(s)`, boards, num(inputs.glueBoardPrice, 3.5)),
  ];
  if (on(inputs, "includeRodent")) {
    services.push(serviceRow("pest-rodent", "Rodent service", "Bait, trap, exclusion check", 1, num(inputs.rodentPrice, 95)));
  }
  if (on(inputs, "includeWasp", false)) {
    services.push(serviceRow("pest-wasp", "Wasp nest removal", `${nests} nest(s)`, nests, num(inputs.waspPriceEach, 85)));
  }
  services.push(serviceRow("pest-monitor", "Follow-up monitor visit", `${monitors} visit(s)`, monitors, num(inputs.monitorPrice, 65)));
  return finish("pest_control", { visits, stations, boards }, 0, services, `Pest control: ${visits} visit(s).`);
}

export function computePoolSpaTradeEstimate(inputs = {}) {
  const visits = num(inputs.serviceVisits, 4);
  const laborRate = num(inputs.laborRatePerHour, 70);
  const laborHours = round2(Math.max(2, visits * 0.85));
  const services = [
    serviceRow("pool-visit", "Pool / spa service visit", `${visits} visit(s)`, visits, num(inputs.visitPrice, 95)),
    serviceRow("pool-chemicals", "Pool chemicals", "Chlorine, pH, alkalinity per visit", visits, num(inputs.chemicalKitPrice, 48)),
  ];
  if (on(inputs, "includeFilterClean")) {
    services.push(serviceRow("pool-filter", "Filter cartridge", "Clean or replace cartridge", 1, num(inputs.filterCartridgePrice, 65)));
  }
  if (on(inputs, "includeSaltCell", false)) {
    services.push(serviceRow("pool-salt-cell", "Salt chlorine cell", "Replace salt cell", 1, num(inputs.saltCellPrice, 420)));
  }
  const shock = num(inputs.shockBags, 2);
  if (shock > 0) {
    services.push(serviceRow("pool-shock", "Shock treatment", `${shock} bag(s)`, shock, num(inputs.shockBagPrice, 8)));
  }
  if (on(inputs, "includeCoverClean", false)) {
    services.push(serviceRow("pool-cover", "Cover clean", "Brush and rinse cover", 1, num(inputs.coverCleanPrice, 45)));
  }
  const spaVisits = num(inputs.spaVisitCount, 0);
  if (spaVisits > 0) {
    services.push(serviceRow("pool-spa-visit", "Hot tub / spa service", `${spaVisits} visit(s)`, spaVisits, num(inputs.spaVisitPrice, 55)));
  }
  services.push(laborRow("labor-pool", "Labor — vacuum, brush, chemistry", laborHours, laborRate, "Skim, vacuum, test, dose, baskets"));
  return finish("pool_spa", { visits, spaVisits }, laborHours, services, `Pool/spa service: ${visits} visit(s).`);
}

export function computePressureWashingTradeEstimate(inputs = {}) {
  const houseSqFt = num(inputs.surfaceSqFt, 1600);
  const flatSqFt = num(inputs.flatworkSqFt, 600);
  const deck = num(inputs.deckSqFt, 200);
  const fenceLf = num(inputs.fenceLf, 80);
  const gal = num(inputs.detergentGallons, 2);
  const services = [
    serviceRow("wash-house", "Soft-wash house / siding", `${houseSqFt} sq ft`, houseSqFt, num(inputs.houseWashPricePerSqFt, 0.18)),
  ];
  if (on(inputs, "includeFlatwork")) {
    services.push(serviceRow("wash-flatwork", "Drive & walk wash", `${flatSqFt} sq ft`, flatSqFt, num(inputs.flatworkPricePerSqFt, 0.12)));
  }
  if (on(inputs, "includeDeck", false)) {
    services.push(serviceRow("wash-deck", "Deck wash", `${deck} sq ft`, deck, num(inputs.deckPricePerSqFt, 0.35)));
  }
  if (on(inputs, "includeFenceWash", false)) {
    services.push(serviceRow("wash-fence", "Fence wash", `${fenceLf} LF`, fenceLf, num(inputs.fencePricePerLf, 1.4)));
  }
  if (on(inputs, "includeWashSupplies")) {
    services.push(serviceRow("wash-detergent", "House-wash detergent", `${gal} gal`, gal, num(inputs.detergentPricePerGallon, 18)));
    services.push(serviceRow("wash-plants", "Plant protection", "Wet down and cover plantings", 1, num(inputs.plantProtectPrice, 25)));
  }
  return finish("pressure_washing", { houseSqFt, flatSqFt, gal }, 0, services, `Pressure washing ${houseSqFt} sq ft house${flatSqFt > 0 ? ` and ${flatSqFt} sq ft drive / walk` : ""}.`);
}

export function computePropertyMaintenanceTradeEstimate(inputs = {}) {
  const visits = num(inputs.visitCount, 1);
  const services = [
    serviceRow("maint-visit", "Maintenance visits", `${visits} visit(s)`, visits, num(inputs.visitPrice, 85)),
    serviceRow("maint-supplies", "Maintenance supply kit", "Misc supplies", 1, num(inputs.supplyKitPrice, 55)),
  ];
  const filters = num(inputs.filterCount, 2);
  if (filters > 0) {
    services.push(serviceRow("maint-filters", "HVAC filters", `${filters} filter(s)`, filters, num(inputs.filterPriceEach, 18)));
  }
  const bulbs = num(inputs.bulbCount, 6);
  if (bulbs > 0) {
    services.push(serviceRow("maint-bulbs", "Lamps / bulbs", `${bulbs} lamp(s)`, bulbs, num(inputs.bulbPriceEach, 4.5)));
  }
  const batteries = num(inputs.batteryCount, 4);
  if (batteries > 0) {
    services.push(serviceRow("maint-batteries", "Detector batteries", `${batteries} battery(ies)`, batteries, num(inputs.batteryPriceEach, 3)));
  }
  const weather = num(inputs.weatherstripLf, 0);
  if (weather > 0) {
    services.push(serviceRow("maint-weatherstrip", "Weatherstrip", `${weather} LF`, weather, num(inputs.weatherstripPricePerLf, 1.8)));
  }
  const caulk = num(inputs.caulkTubes, 2);
  if (caulk > 0) {
    services.push(serviceRow("maint-caulk", "Caulk", `${caulk} tube(s)`, caulk, num(inputs.caulkPrice, 6)));
  }
  return finish("property_maintenance", { visits }, 0, services, `Property maintenance: ${visits} visit(s).`);
}

export function computeRestorationTradeEstimate(inputs = {}) {
  const days = num(inputs.dryingDays, 4);
  const affectedSqFt = num(inputs.affectedSqFt, 350);
  const kits = num(inputs.containmentKitCount, 1);
  const movers = num(inputs.airMoverCount, 6);
  const dehus = num(inputs.dehuCount, 2);
  const tearSqFt = num(inputs.tearOutSqFt, 120);
  const laborRate = num(inputs.laborRatePerHour, 78);
  const laborHours = round2(Math.max(8, days * 2 + tearSqFt / 25));
  const services = [
    serviceRow("resto-extraction", "Water extraction", `${affectedSqFt} sq ft`, affectedSqFt, num(inputs.extractionPricePerSqFt, 1.5)),
    serviceRow("resto-airmovers", "Air mover rental", `${movers} units × ${days} days`, movers * days, num(inputs.airMoverDayPrice, 28)),
    serviceRow("resto-dehu", "Dehumidifier rental", `${dehus} units × ${days} days`, dehus * days, num(inputs.dehuDayPrice, 85)),
    serviceRow("resto-antimicrobial", "Antimicrobial application", `${num(inputs.antimicrobialGallons, 2)} gal`, num(inputs.antimicrobialGallons, 2), num(inputs.antimicrobialPricePerGallon, 42)),
  ];
  if (tearSqFt > 0) {
    services.push(serviceRow("resto-tearout", "Wet material tear-out", `${tearSqFt} sq ft`, tearSqFt, num(inputs.tearOutPricePerSqFt, 3.5)));
  }
  services.push(serviceRow("resto-containment", "Containment poly / zippers", `${kits} kit(s)`, kits, num(inputs.polyRollPrice, 48)));
  services.push(serviceRow("resto-ppe", "PPE kit", "Suits, gloves, respirators", 1, num(inputs.ppeKitPrice, 35)));
  if (on(inputs, "includeMoistureMap")) {
    services.push(serviceRow("resto-moisture-map", "Moisture map", "Meter readings and dry log start", 1, num(inputs.moistureMapPrice, 125)));
  }
  services.push(laborRow("labor-resto-extract", "Labor — extract & demo wet materials", round2(laborHours * 0.45), laborRate, "Extract water, tear out unsalvageable"));
  services.push(laborRow("labor-resto-dry", "Labor — set equipment & monitor dry", round2(laborHours * 0.55), laborRate, `${days} day dry log`));
  return finish("restoration", { days, movers, dehus, tearSqFt }, laborHours, services, `Restoration: ${affectedSqFt} sq ft, ${days} dry day(s).`);
}

export function computeSnowRemovalTradeEstimate(inputs = {}) {
  const events = num(inputs.stormEvents, 1);
  const lotSqFt = num(inputs.lotSqFt, 4000);
  const walkLf = num(inputs.sidewalkLf, 80);
  const salt = num(inputs.saltBags, 0);
  const sand = num(inputs.sandBags, 0);
  const loads = num(inputs.haulLoads, 0);
  const afterHours = num(inputs.afterHoursEvents, 0);
  const bySize = inputs.priceBy === "size";
  const services = [
    bySize
      ? serviceRow("snow-plow", "Plow / blow lot & drive", `${lotSqFt} sq ft × ${events} storm(s), priced per 1,000 sq ft`, (lotSqFt * events) / 1000, num(inputs.plowPricePer1000, 21))
      : serviceRow("snow-plow", "Plow / blow lot & drive", `${events} storm(s)`, events, num(inputs.plowPricePerEvent, 85)),
    bySize
      ? serviceRow("snow-walks", "Sidewalk clearing", `${walkLf} LF × ${events} storm(s)`, walkLf * events, num(inputs.sidewalkPricePerLf, 0.55))
      : serviceRow("snow-walks", "Sidewalk clearing", `${events} storm(s)`, events, num(inputs.sidewalkPricePerEvent, 45)),
    serviceRow("snow-salt", "Ice melt", `${salt} bag(s)`, salt, num(inputs.saltBagPrice, 14)),
    serviceRow("snow-sand", "Sand / grit", `${sand} bag(s)`, sand, num(inputs.sandBagPrice, 8)),
    serviceRow("snow-haul", "Haul snow off-site", `${loads} load(s)`, loads, num(inputs.haulPricePerLoad, 145)),
    serviceRow("snow-after-hours", "After-hours storm response", `${afterHours} event(s)`, afterHours, num(inputs.afterHoursFee, 40)),
  ];
  return finish("snow_removal", { events }, 0, services, events > 0 ? `Snow removal: ${events} storm event(s).` : "Snow removal priced by the hour.");
}

export function computeTileTradeEstimate(inputs = {}) {
  const tileSqFt = num(inputs.tileSqFt, 120);
  const wastePct = num(inputs.wastePct, 12);
  const orderSqFt = round2(tileSqFt * (1 + wastePct / 100));
  const laborRate = num(inputs.laborRatePerHour, 64);
  const laborHours = round2(Math.max(6, tileSqFt / 18));
  const services = [
    serviceRow("tile-material", "Tile", `${orderSqFt} sq ft with ${wastePct}% waste`, orderSqFt, num(inputs.tilePricePerSqFt, 4.2)),
    serviceRow("tile-backer", "Cement backer board", `${num(inputs.backerSheetCount, 8)} sheets`, num(inputs.backerSheetCount, 8), num(inputs.backerSheetPrice, 16)),
    serviceRow("tile-thinset", "Thinset mortar", `${num(inputs.thinsetBagCount, 4)} bags`, num(inputs.thinsetBagCount, 4), num(inputs.thinsetBagPrice, 22)),
    serviceRow("tile-grout", "Grout", `${num(inputs.groutBagCount, 2)} bags`, num(inputs.groutBagCount, 2), num(inputs.groutBagPrice, 18)),
    serviceRow("tile-spacers", "Tile spacers", "Spacer bag", 1, num(inputs.spacerBagPrice, 8)),
    serviceRow("tile-sealant", "Change-of-plane sealant", `${num(inputs.sealantTubeCount, 2)} tube(s)`, num(inputs.sealantTubeCount, 2), num(inputs.sealantPrice, 9)),
    serviceRow("tile-trim", "Tile trim / bullnose", `${num(inputs.trimPieceCount, 6)} piece(s)`, num(inputs.trimPieceCount, 6), num(inputs.trimPiecePrice, 7)),
    laborRow("labor-tile-set", "Labor — set tile", round2(laborHours * 0.7), laborRate, "Layout, thinset, set, spacers"),
    laborRow("labor-tile-grout", "Labor — grout & seal", round2(laborHours * 0.3), laborRate, "Grout, haze clean, seal if specified"),
  ];
  return finish("tile", { tileSqFt, orderSqFt, wastePct }, laborHours, services, `Tile ${tileSqFt} sq ft (${orderSqFt} sq ft ordered).`);
}

export function computeWellServicesTradeEstimate(inputs = {}) {
  const laborRate = num(inputs.laborRatePerHour, 110);
  const dropLf = num(inputs.dropPipeLf, 80);
  const laborHours = round2(Math.max(4, dropLf / 20 + (on(inputs, "includePump") ? 3 : 0)));
  const services = [];
  if (on(inputs, "includePump")) {
    services.push(serviceRow("well-pump", "Submersible well pump", "Pump, splice kit, torque arrestor", 1, num(inputs.pumpPrice, 780)));
  }
  if (on(inputs, "includePressureTank")) {
    services.push(serviceRow("well-tank", "Pressure tank", "Tank, tee, gauge, switch", 1, num(inputs.pressureTankPrice, 325)));
  }
  if (dropLf > 0) {
    services.push(serviceRow("well-drop-pipe", "Drop pipe", `${dropLf} LF`, dropLf, num(inputs.dropPipePricePerLf, 4.8)));
  }
  services.push(serviceRow("well-pitless", "Pitless adapter", "Pitless, safety rope, sanitary well seal as needed", num(inputs.pitlessCount, 1), num(inputs.pitlessAdapterPrice, 145)));
  services.push(serviceRow("well-splice", "Wire splice kit", "Heat-shrink splice for pump leads", 1, num(inputs.wireSpliceKitPrice, 28)));
  if (on(inputs, "includePressureSwitch")) {
    services.push(serviceRow("well-switch", "Pressure switch", "40/60 or specified switch", 1, num(inputs.pressureSwitchPrice, 48)));
  }
  const checks = num(inputs.checkValveCount, 1);
  if (checks > 0) {
    services.push(serviceRow("well-check", "Check valves", `${checks} valve(s)`, checks, num(inputs.checkValvePrice, 32)));
  }
  if (on(inputs, "includeChlorinate")) {
    services.push(serviceRow("well-chlorinate", "Chlorinate & flush", "Shock well and flush lines", 1, num(inputs.chlorinatePrice, 85)));
  }
  services.push(laborRow("labor-well-pull", "Labor — pull pump", round2(laborHours * 0.45), laborRate, "Pull drop pipe and pump"));
  services.push(laborRow("labor-well", "Labor — set, chlorinate, test", round2(laborHours * 0.55), laborRate, "Set equipment, chlorinate, test pressure"));
  return finish("well_services", { dropLf }, laborHours, services, `Well service: ${dropLf} LF drop pipe.`);
}

export function computeWindowCleaningTradeEstimate(inputs = {}) {
  const windows = num(inputs.windowCount, 18);
  const stories = num(inputs.storyCount, 2);
  const panePrice = num(inputs.pricePerPane, 8);
  const upperPct = Math.max(0, stories - 1) * num(inputs.upperStoryPct, 15);
  const laborRate = num(inputs.laborRatePerHour, 52);
  const laborHours = round2(Math.max(2, windows * 0.12 * stories));
  const services = [
    serviceRow("window-panes", "Interior / exterior pane clean", upperPct > 0 ? `${windows} pane(s), ${stories} stories. $${panePrice} + ${upperPct}%` : `${windows} pane(s)`, windows, round2(panePrice * (1 + upperPct / 100))),
  ];
  if (on(inputs, "includeScreens")) {
    const screens = num(inputs.screenCount, 16);
    services.push(serviceRow("window-screens", "Screen wash", `${screens} screen(s)`, screens, num(inputs.screenPriceEach, 4)));
  }
  const tracks = num(inputs.trackCount, 16);
  if (tracks > 0) {
    services.push(serviceRow("window-tracks", "Track / sill detail", `${tracks} opening(s)`, tracks, num(inputs.trackPriceEach, 3)));
  }
  if (on(inputs, "includeHardWater", false)) {
    const hw = num(inputs.hardWaterPaneCount, 0);
    if (hw > 0) {
      services.push(serviceRow("window-hard-water", "Hard-water stain removal", `${hw} pane(s)`, hw, num(inputs.hardWaterPriceEach, 6)));
    }
  }
  const skylights = num(inputs.skylightCount, 0);
  if (skylights > 0) {
    services.push(serviceRow("window-skylight", "Skylight clean", `${skylights} skylight(s)`, skylights, num(inputs.skylightPriceEach, 18)));
  }
  services.push(laborRow("labor-windows", "Labor — wash glass & screens", laborHours, laborRate, "Squeegee, detail frames, screens, tracks"));
  return finish("window_cleaning", { windows, stories }, laborHours, services, windows > 0 ? `Window cleaning: ${windows} pane(s), ${stories} story.` : "Window cleaning priced by the hour.");
}

export function computeSemiHaulingTradeEstimate(inputs = {}) {
  const materialKey = String(inputs.materialType || "gravel");
  const truckKey = String(inputs.truckType || "semi_end_dump");
  const materialLabel = (SEMI_MATERIAL_OPTIONS.find((row) => row.value === materialKey) || SEMI_MATERIAL_OPTIONS[3]).label;
  const truck = SEMI_TRUCK_CAPACITY[truckKey] || SEMI_TRUCK_CAPACITY.semi_end_dump;
  const requestedLoads = Math.max(0, num(inputs.loadCount, 4));
  const minimumLoads = Math.max(0, num(inputs.minimumLoads, 2));
  const billedLoads = Math.max(requestedLoads, minimumLoads || 0);
  const yards = Math.max(0, num(inputs.cubicYards, 0));
  const tons = Math.max(0, num(inputs.tons, 0));
  const loadedMiles = Math.max(0, num(inputs.loadedMiles, 18));
  const emptyMiles = Math.max(0, num(inputs.emptyMiles, 18));
  const laborRate = num(inputs.laborRatePerHour, 42);
  const truckHours = Math.max(0, num(inputs.truckHours, 0));
  const waitHours = Math.max(0, num(inputs.waitHours, 0));
  const travelHours = Math.max(0, num(inputs.travelHours, 0));
  const laborHours = round2(truckHours + waitHours + travelHours);

  const services = [
    serviceRow(
      "semi-haul-loads",
      `${truck.label} haul — ${materialLabel}`,
      `${billedLoads} load(s), ${truck.cy} CY / ${truck.tons} ton capacity`,
      billedLoads,
      num(inputs.pricePerLoad, 285),
    ),
  ];

  if (tons > 0 && num(inputs.pricePerTon, 0) > 0) {
    services.push(
      serviceRow(
        "semi-haul-tons",
        `${materialLabel} by ton`,
        `${tons} tons hauled`,
        tons,
        num(inputs.pricePerTon, 0),
      ),
    );
  }
  if (yards > 0 && num(inputs.pricePerCy, 0) > 0) {
    services.push(
      serviceRow(
        "semi-haul-yards",
        `${materialLabel} by cubic yard`,
        `${yards} CY`,
        yards,
        num(inputs.pricePerCy, 0),
      ),
    );
  }
  if (loadedMiles > 0) {
    services.push(
      serviceRow(
        "semi-haul-loaded-miles",
        "Loaded miles",
        `${loadedMiles} entered loaded mile(s) × ${billedLoads} load(s) = ${round2(loadedMiles * billedLoads)} billed mile(s)`,
        round2(loadedMiles * billedLoads),
        num(inputs.loadedMilePrice, 4.25),
      ),
    );
  }
  if (emptyMiles > 0) {
    services.push(
      serviceRow(
        "semi-haul-empty-miles",
        "Return empty miles",
        `${emptyMiles} entered empty mile(s) × ${billedLoads} load(s) = ${round2(emptyMiles * billedLoads)} billed mile(s)`,
        round2(emptyMiles * billedLoads),
        num(inputs.emptyMilePrice, 2.75),
      ),
    );
  }

  const dumpSite = String(inputs.dumpSiteType || "approved_dump");
  const dumpFee = dumpSite === "onsite_fill" ? 0 : num(inputs.dumpFeePerTon, 12);
  if (dumpFee > 0 && tons > 0) {
    services.push(
      serviceRow(
        "semi-haul-dump",
        "Dump / tipping fees",
        `${tons} tons at dump site`,
        tons,
        dumpFee,
      ),
    );
  }

  if (truckHours > 0) {
    services.push(
      laborRow(
        "labor-semi-hourly",
        "Labor — hourly truck + driver",
        truckHours,
        num(inputs.hourlyTruckRate, 145),
        "Hourly dump truck and driver time",
      ),
    );
  }
  if (waitHours > 0) {
    services.push(
      laborRow(
        "labor-semi-wait",
        "Labor — wait time",
        waitHours,
        num(inputs.waitHourPrice, 95),
        "Load-site or dump-site wait",
      ),
    );
  }
  if (travelHours > 0) {
    services.push(
      laborRow(
        "labor-semi-travel",
        "Labor — travel time",
        travelHours,
        laborRate,
        `Yard or shop to first load, and last unload back to the yard. ${travelHours} entered hour(s) at the driver rate`,
      ),
    );
  }

  const haulSubtotal = services
    .filter((row) => String(row.id).startsWith("semi-haul-"))
    .reduce((sum, row) => sum + num(row.price), 0);

  if (inputs.nightWeekend === true) {
    const pct = Math.max(0, num(inputs.nightWeekendPct, 20));
    const amount = round2(haulSubtotal * (pct / 100));
    if (amount > 0) {
      services.push(serviceRow("semi-haul-night", "Night / weekend haul", `${pct}% of haul`, 1, amount));
    }
  }

  const fuelPct = Math.max(0, num(inputs.fuelSurchargePct, 0));
  if (fuelPct > 0) {
    const amount = round2(haulSubtotal * (fuelPct / 100));
    if (amount > 0) {
      services.push(serviceRow("semi-haul-fuel", "Fuel surcharge", `${fuelPct}% of haul`, 1, amount));
    }
  }

  const permits = num(inputs.permitFee, 0);
  if (permits > 0) {
    services.push(serviceRow("semi-haul-permits", "Haul permits", "Oversize / route permits", 1, permits));
  }
  const overweight = num(inputs.overweightFee, 0);
  if (overweight > 0) {
    services.push(serviceRow("semi-haul-overweight", "Overweight permit / fee", "Scale and overweight charges", 1, overweight));
  }
  const tarpLoads = num(inputs.tarpLoads, 0);
  if (tarpLoads > 0) {
    services.push(
      serviceRow(
        "semi-haul-tarp",
        "Tarping",
        `${tarpLoads} tarped load(s)`,
        tarpLoads,
        num(inputs.tarpPricePerLoad, 35),
      ),
    );
  }

  const loaderHours = num(inputs.loaderHours, 0);
  if (loaderHours > 0) {
    services.push(
      serviceRow(
        "semi-haul-loader",
        "Loader load-out",
        `${loaderHours} hr loading trucks`,
        loaderHours,
        num(inputs.loaderRatePerHour, 165),
      ),
    );
  }
  const excavatorHours = num(inputs.excavatorHours, 0);
  if (excavatorHours > 0) {
    services.push(
      serviceRow(
        "semi-haul-excavator-loadout",
        "Excavator load-out",
        `${excavatorHours} hr loading trucks for haul`,
        excavatorHours,
        num(inputs.excavatorRatePerHour, 185),
      ),
    );
  }

  const mobilization = num(inputs.mobilizationFee, 0);
  if (mobilization > 0) {
    services.push(serviceRow("semi-haul-mobilization", "Mobilization", "Truck move-in to load site", 1, mobilization));
  }

  return finish(
    "semi_hauling",
    { materialKey, truckKey, billedLoads, yards, tons, loadedMiles, emptyMiles },
    laborHours,
    services.filter((row) => row.price > 0),
    `Semi hauling: ${billedLoads} ${truck.label} load(s) of ${materialLabel}, ${yards} CY / ${tons} tons, ${loadedMiles} loaded miles.`,
  );
}

export const EXTRA_TRADE_COMPUTE_FN = {
  lawn_care: computeLawnCareTradeEstimate,
  appliance_repair: computeApplianceRepairTradeEstimate,
  carpentry: computeCarpentryTradeEstimate,
  carpet_cleaning: computeCarpetCleaningTradeEstimate,
  chimney: computeChimneyTradeEstimate,
  demolition: computeDemolitionTradeEstimate,
  dog_walking: computeDogWalkingTradeEstimate,
  elevator_maintenance: computeElevatorMaintenanceTradeEstimate,
  excavation: computeExcavationTradeEstimate,
  fencing: computeFencingTradeEstimate,
  flooring: computeFlooringTradeEstimate,
  garage_door: computeGarageDoorTradeEstimate,
  irrigation: computeIrrigationTradeEstimate,
  concierge: computeConciergeTradeEstimate,
  locksmith: computeLocksmithTradeEstimate,
  paving: computePavingTradeEstimate,
  pest_control: computePestControlTradeEstimate,
  pool_spa: computePoolSpaTradeEstimate,
  pressure_washing: computePressureWashingTradeEstimate,
  property_maintenance: computePropertyMaintenanceTradeEstimate,
  restoration: computeRestorationTradeEstimate,
  snow_removal: computeSnowRemovalTradeEstimate,
  tile: computeTileTradeEstimate,
  well_services: computeWellServicesTradeEstimate,
  window_cleaning: computeWindowCleaningTradeEstimate,
  semi_hauling: computeSemiHaulingTradeEstimate,
};

export const EXTRA_TRADE_KEYS = Object.keys(EXTRA_TRADE_TEMPLATE_REGISTRY);
