/**
 * Optional add-ons per trade. Each option is one Include box with one or more
 * quantity × rate lines. Everything here starts off. Rates are editable
 * starting prices and show under the collapsed rates block once included.
 */

const UNITS = {
  "": { qty: "", rate: " each" },
  LF: { qty: " (LF)", rate: "/LF" },
  "sq ft": { qty: " (sq ft)", rate: "/sq ft" },
  CY: { qty: " (CY)", rate: "/CY" },
  ton: { qty: " (tons)", rate: "/ton" },
  hour: { qty: " (hours)", rate: "/hr" },
  day: { qty: " (days)", rate: "/day" },
  month: { qty: " (months)", rate: "/month" },
  visit: { qty: "", rate: "/visit" },
  load: { qty: "", rate: "/load" },
  night: { qty: "", rate: "/night" },
};

/** kind: "material", "service", or "work" (a service whose price covers labor). */
function per(key, name, unit, qty, rate, kind = "service") {
  const covers = kind === "work" ? ", labor included" : "";
  return {
    key,
    name,
    unit,
    kind: kind === "work" ? "service" : kind,
    qtyField: { key: `${key}Qty`, label: `${name}${UNITS[unit].qty}`, type: "number", min: 0, step: 1 },
    rateField: { key: `${key}Rate`, label: `${name} ($${UNITS[unit].rate}${covers})`, type: "number", min: 0, step: 0.05 },
    defaults: { [`${key}Qty`]: qty, [`${key}Rate`]: rate },
  };
}

function flat(key, name, price, kind = "service") {
  return {
    key,
    name,
    unit: "",
    kind,
    rateField: { key: `${key}Price`, label: `${name} ($)`, type: "number", min: 0, step: 5 },
    defaults: { [`${key}Price`]: price },
  };
}

function option(id, label, ...lines) {
  return { id, label, enableKey: `include${id[0].toUpperCase()}${id.slice(1)}`, lines };
}

/** Add lines to a module that already exists in the trade layout. */
function into(moduleId, ...lines) {
  return { into: moduleId, lines };
}

export const TRADE_OPTIONS = {
  concrete: [
    option("decorative", "Decorative finish & sealer",
      per("stamped", "Stamped or exposed finish", "sq ft", 240, 4.5, "work"),
      per("concreteSealer", "Concrete sealer", "sq ft", 0, 0.35, "material")),
    option("oldConcrete", "Remove old concrete",
      per("oldConcrete", "Old concrete removal & haul", "sq ft", 240, 3.25, "work")),
  ],
  drywall: [
    option("insulation", "Insulation", per("insulation", "Wall insulation", "sq ft", 400, 1.1, "material")),
    option("oldDrywall", "Remove old drywall",
      per("oldDrywall", "Old drywall removal & haul", "sq ft", 400, 1.25, "work")),
    option("patches", "Patch repairs", per("wallPatch", "Wall patches", "", 2, 85, "work")),
    option("lift", "Lift or scaffold", per("lift", "Lift or scaffold rental", "day", 2, 55)),
  ],
  landscaping_hardscaping: [
    option("yardCleanup", "Cleanup, trimming & haul-away",
      per("cleanup", "Yard cleanup visits", "visit", 1, 225, "work"),
      per("shrubTrim", "Shrubs trimmed", "", 0, 18, "work"),
      per("debrisLoad", "Debris haul-away loads", "load", 0, 120)),
    into("plants", per("newTree", "New trees", "", 0, 285, "material")),
    into("pavers", per("paverBase", "Paver base gravel", "ton", 2, 38, "material")),
    option("walls", "Retaining wall & steps",
      per("retainingWall", "Retaining wall block", "sq ft", 60, 22, "material"),
      per("stoneStep", "Stone steps", "", 0, 185, "material")),
    option("stone", "Decorative stone",
      per("decorStone", "Decorative stone", "ton", 3, 95, "material"),
      per("weedFabric", "Weed fabric", "sq ft", 0, 0.25, "material")),
  ],
  cleaning: [
    into("kitchen", flat("kitchenDeep", "Kitchen deep clean", 65)),
    into("commercial", flat("restock", "Trash, restrooms & restocking", 45)),
    option("deepClean", "Whole-home deep clean", per("deepClean", "Deep clean add-on", "sq ft", 1800, 0.07)),
    option("moveOut", "Move-in / move-out", flat("moveOut", "Move-in / move-out clean", 120)),
    option("laundry", "Laundry & linens", per("laundry", "Laundry loads", "load", 2, 18)),
  ],
  general: [
    option("demolition", "Demolition", per("demolition", "Demolition & haul", "sq ft", 400, 4.5, "work")),
    option("openings", "Doors & windows",
      per("gcDoor", "Doors", "", 2, 485, "work"),
      per("gcWindow", "Windows", "", 2, 725, "work")),
    option("subs", "Electrical, plumbing & HVAC subs",
      flat("electricalSub", "Electrical sub", 2500),
      flat("plumbingSub", "Plumbing sub", 2500),
      flat("hvacSub", "HVAC sub", 2500)),
    option("kitchenBath", "Kitchen or bath", flat("kitchenBath", "Kitchen or bath allowance", 8500)),
    option("plans", "Plans & engineering", flat("plans", "Plans & engineering", 1200)),
    option("finalClean", "Final cleaning", per("finalClean", "Final cleaning", "sq ft", 400, 0.5)),
  ],
  electrical: [
    option("lights", "Lights & fans",
      per("lightFixture", "Light fixtures", "", 4, 65, "material"),
      per("recessedLight", "Recessed lights", "", 0, 28, "material"),
      per("ceilingFan", "Ceiling fans", "", 0, 120, "material")),
    option("evCharger", "EV charger or 240V circuit",
      per("evCircuit", "EV charger or 240V circuit", "", 1, 385, "material")),
    option("serviceCall", "Service call / troubleshooting",
      flat("electricalCall", "Service call / troubleshooting", 125)),
    option("electricalPermit", "Permit & inspection", flat("electricalPermit", "Electrical permit & inspection", 175)),
  ],
  hvac: [
    option("furnace", "Furnace", per("furnace", "Furnace", "", 1, 1450, "material")),
    option("miniSplit", "Mini-split heads", per("miniSplit", "Mini-split heads", "", 1, 1250, "material")),
    option("tuneUp", "Tune-up & duct cleaning",
      per("tuneUp", "Maintenance tune-ups", "", 1, 129, "work"),
      per("ductVent", "Duct vents cleaned", "", 0, 28, "work")),
    option("hvacPermit", "Permit & old unit removal",
      flat("hvacPermit", "HVAC permit", 150),
      flat("oldUnit", "Old unit removal", 125)),
  ],
  handyman: [
    option("flatTasks", "Flat-price tasks", per("flatTask", "Flat-price tasks", "", 2, 95, "work")),
    option("mounting", "Mounting & assembly",
      per("mounting", "TVs & shelves mounted", "", 1, 85, "work"),
      per("assembly", "Furniture pieces assembled", "", 0, 80, "work")),
    option("swaps", "Faucet, light & fan swaps", per("fixtureSwap", "Faucets, lights or fans swapped", "", 1, 110, "work")),
    option("gutters", "Gutter cleaning", per("gutterClean", "Gutter cleaning", "LF", 120, 1.25, "work")),
    option("debris", "Debris haul-away", per("debrisLoad", "Debris haul-away loads", "load", 1, 95)),
  ],
  painting: [
    option("wallpaper", "Wallpaper removal", per("wallpaper", "Wallpaper removal", "sq ft", 300, 1.25, "work")),
    option("patches", "Wall patches", per("wallPatch", "Wall patches", "", 3, 45, "work")),
    option("cabinets", "Cabinet painting", per("cabinetFront", "Cabinet doors & drawers painted", "", 20, 65, "work")),
    option("stain", "Deck or fence stain", per("deckStain", "Deck or fence stain", "sq ft", 300, 0.9, "work")),
  ],
  plumbing: [
    option("drainCleaning", "Drain cleaning", per("drainCleaning", "Drains cleaned", "", 1, 195, "work")),
    option("pumps", "Sump pump & disposal",
      per("sumpPump", "Sump pumps", "", 1, 385, "material"),
      per("disposal", "Garbage disposals", "", 0, 210, "material")),
    option("gasLine", "Gas line", per("gasLine", "Gas line", "LF", 20, 14, "material")),
    option("plumbingCall", "Service call & permit",
      flat("plumbingCall", "Service call", 95),
      flat("plumbingPermit", "Plumbing permit", 150)),
  ],
  roofing: [
    option("decking", "Roof decking", per("decking", "Roof decking sheets", "", 10, 48, "material")),
    option("vents", "Vents & pipe boots",
      per("roofVent", "Roof vents", "", 3, 35, "material"),
      per("pipeBoot", "Pipe boots", "", 2, 18, "material")),
    option("gutters", "Gutters & downspouts",
      per("gutter", "Gutters", "LF", 120, 8.5, "material"),
      per("downspout", "Downspouts", "LF", 40, 6.5, "material")),
    option("skylights", "Skylights & chimney",
      per("skylight", "Skylights", "", 1, 450, "material"),
      per("chimneyFlashing", "Chimney flashing kits", "", 0, 165, "material")),
    option("roofRepair", "Leak & shingle repair", per("roofRepair", "Leak or shingle repairs", "", 1, 350, "work")),
    option("roofPermit", "Permit", flat("roofPermit", "Roofing permit", 200)),
  ],
  tree_care: [
    option("crane", "Crane or bucket truck", per("crane", "Crane or bucket truck", "hour", 4, 195)),
    option("shrubs", "Shrubs & hedges", per("shrubTrim", "Shrubs trimmed", "", 5, 35, "work")),
    option("logs", "Log haul-away", per("logLoad", "Log haul-away loads", "load", 1, 180)),
    option("storm", "Storm or emergency call", flat("stormCall", "Storm or emergency call", 250)),
    option("treePermit", "Permit & traffic control", flat("treePermit", "Tree permit & traffic control", 150)),
  ],
  junk_removal: [
    option("heavy", "Concrete & dirt", per("heavyLoad", "Concrete or dirt load surcharge", "load", 1, 125)),
    option("cleanout", "Garage, basement or estate cleanout", per("cleanoutRoom", "Rooms cleaned out", "", 2, 150, "work")),
    option("tearDown", "Shed or hot tub tear-down", per("tearDown", "Sheds or hot tubs torn down", "", 1, 350, "work")),
    option("electronics", "Tires, TVs & electronics",
      per("tire", "Tires", "", 4, 15),
      per("tv", "TVs & monitors", "", 0, 35)),
    option("donation", "Donation drop-off", flat("donation", "Donation drop-off", 60)),
  ],
  remodeling: [
    option("walls", "Drywall & paint",
      per("newDrywall", "New drywall", "sq ft", 300, 1.4, "material"),
      per("wallPaint", "Wall & ceiling paint", "sq ft", 600, 0.6, "material")),
    option("plumbElec", "Plumbing & electrical",
      per("plumbFixture", "Plumbing fixtures", "", 2, 285, "material"),
      per("elecPoint", "Outlets, switches & lights", "", 6, 45, "material")),
    option("bath", "Tub, shower & wall tile",
      per("tubShower", "Tub or shower units", "", 1, 850, "material"),
      per("wallTile", "Wall tile", "sq ft", 80, 9, "material")),
    option("openings", "Doors & windows",
      per("intDoor", "Interior doors", "", 1, 185, "material"),
      per("newWindow", "Windows", "", 0, 425, "material")),
    option("remodelPermit", "Permit", flat("remodelPermit", "Remodel permit", 350)),
  ],
  lawn_care: [
    option("bedWeeding", "Bed weeding", per("bedWeeding", "Bed weeding visits", "visit", 1, 55, "work")),
    option("bedMulch", "Mulch", per("bedMulch", "Mulch installed", "CY", 3, 75, "work")),
  ],
  appliance_repair: [
    option("hookup", "New appliance hookup",
      per("hookup", "New appliances hooked up", "", 1, 150, "work"),
      per("hoseKit", "Hoses, cords & fittings", "", 1, 28, "material")),
    option("dryerVent", "Dryer vent cleaning", per("dryerVent", "Dryer vents cleaned", "", 1, 129, "work")),
    option("rush", "Same-day or after hours", flat("rush", "Same-day or after-hours fee", 85)),
  ],
  carpentry: [
    option("deck", "Deck or porch", per("deckBoard", "Deck or porch boards", "sq ft", 200, 9.5, "material")),
    option("stairs", "Stairs & railing",
      per("stairTread", "Stair treads", "", 12, 42, "material"),
      per("railing", "Railing", "LF", 12, 38, "material")),
    option("builtIns", "Built-ins & cabinets",
      per("builtIn", "Built-in shelving", "LF", 10, 85, "material"),
      per("cabinetHang", "Cabinets hung", "", 0, 75, "work")),
    option("windows", "Windows", per("newWindow", "Windows", "", 2, 425, "material")),
    option("rot", "Rot repair", per("rotRepair", "Rot repairs", "", 1, 175, "work")),
    option("debris", "Debris haul-away", per("debrisLoad", "Debris haul-away loads", "load", 1, 120)),
  ],
  carpet_cleaning: [
    option("upholstery", "Upholstery & rugs",
      per("upholstery", "Upholstered pieces", "", 1, 75),
      per("areaRug", "Area rugs", "", 0, 45)),
    option("tileGrout", "Tile & grout cleaning", per("tileGrout", "Tile & grout cleaning", "sq ft", 150, 0.75)),
    option("spots", "Stain spots", per("stainSpot", "Stain spots treated", "", 3, 20)),
  ],
  chimney: [
    option("masonry", "Brick & mortar repair", per("masonry", "Brick & mortar repair", "sq ft", 10, 28)),
    option("creosote", "Heavy creosote", flat("creosote", "Heavy creosote treatment", 225)),
    option("nest", "Animal or nest removal", flat("nest", "Animal or nest removal", 150)),
  ],
  demolition: [
    option("slab", "Concrete slab removal", per("slabRemoval", "Concrete slab removal", "sq ft", 200, 5, "work")),
    option("wallRemoval", "Wall removal", per("wallRemoval", "Wall removal", "LF", 20, 45, "work")),
    option("structures", "Shed, deck or garage", per("structure", "Sheds, decks or garages removed", "", 1, 950, "work")),
    option("machine", "Skid steer or excavator", per("demoMachine", "Skid steer or excavator", "hour", 4, 145)),
    option("testing", "Asbestos or lead testing", flat("hazardTest", "Asbestos or lead testing", 350)),
    option("demoPermit", "Permit & utility disconnect",
      flat("demoPermit", "Demolition permit", 200),
      flat("disconnect", "Utility disconnect", 150)),
  ],
  dog_walking: [
    option("holiday", "Weekend & holiday walks", per("holidayWalk", "Weekend or holiday walk surcharge", "visit", 2, 10)),
    option("overnight", "Overnight stays", per("overnight", "Overnight stays", "night", 1, 85)),
    option("dropIn", "Cat & small-pet visits", per("dropIn", "Cat or small-pet visits", "visit", 1, 20)),
    option("bath", "Dog bath", per("dogBath", "Dog baths", "", 1, 40)),
    option("petTaxi", "Pet taxi", per("petTaxi", "Pet taxi trips", "", 1, 25)),
  ],
  elevator_maintenance: [
    option("safetyInspection", "Annual safety inspection", per("safetyInspection", "Annual safety inspections", "", 1, 350)),
    option("loadTest", "Full-load test", per("loadTest", "Full-load tests", "", 1, 950)),
    option("doorOperator", "Door operator repair", per("doorOperator", "Door operator repairs", "", 1, 650)),
    option("phoneLine", "Emergency phone monitoring", per("phoneLine", "Emergency phone monitoring", "month", 12, 35)),
    option("pit", "Pit cleaning", per("pitClean", "Pit cleanings", "", 1, 225)),
  ],
  excavation: [
    option("trenching", "Trenching", per("trench", "Trenching", "LF", 100, 9)),
    option("clearing", "Site clearing", per("clearing", "Site clearing", "sq ft", 2000, 0.35)),
    option("grading", "Finish grading", per("grading", "Finish grading", "sq ft", 2000, 0.25)),
    option("moveIn", "Equipment move-in", flat("moveIn", "Equipment move-in", 350)),
    option("digPermit", "Permit & utility locate", flat("digPermit", "Digging permit & utility locate", 150)),
  ],
  fencing: [
    option("oldFence", "Remove old fence", per("oldFence", "Old fence removal & haul", "LF", 150, 4, "work")),
    option("driveGate", "Drive gate", per("driveGate", "Drive gates", "", 1, 650, "material")),
    option("postCaps", "Post caps", per("postCap", "Post caps", "", 20, 6, "material")),
    option("fenceStain", "Stain or sealer", per("fenceStain", "Fence stain or sealer", "LF", 150, 3.5, "work")),
    option("hardDig", "Rock or concrete digging", per("hardDig", "Posts dug in rock or concrete", "", 5, 35, "work")),
    option("fencePermit", "Permit & utility locate", flat("fencePermit", "Fence permit & utility locate", 75)),
  ],
  flooring: [
    option("oldFlooring", "Remove old flooring", per("oldFlooring", "Old flooring removal & haul", "sq ft", 420, 1.5, "work")),
    option("stairs", "Stairs", per("stairStep", "Stair steps covered", "", 12, 65, "work")),
    option("subfloor", "Subfloor repair", per("subfloor", "Subfloor sheets replaced", "", 3, 55, "material")),
    option("refinish", "Sand & refinish hardwood", per("refinish", "Hardwood sanding & refinish", "sq ft", 420, 3.75, "work")),
    option("furniture", "Furniture moving", per("furnitureRoom", "Rooms of furniture moved", "", 2, 75, "work")),
  ],
  garage_door: [
    option("newDoor", "New garage door", per("newDoor", "New garage doors", "", 1, 1150, "material")),
    option("panels", "Door panels", per("doorPanel", "Door panels replaced", "", 1, 325, "material")),
    into("remotes", per("keypad", "Wireless keypads", "", 0, 65, "material")),
  ],
  irrigation: [
    option("drip", "Drip zones", per("dripZone", "Drip zones", "", 1, 195, "material")),
    option("repairs", "Head & valve repairs", per("headRepair", "Heads or valves repaired", "", 3, 65, "work")),
    option("seasonal", "Start-up & winterizing",
      per("startUp", "Spring start-ups", "visit", 1, 85, "work"),
      per("winterize", "Winterizing blowouts", "visit", 0, 85, "work")),
    option("boring", "Boring under walks or drives", per("bore", "Bores under walks or drives", "", 1, 125, "work")),
  ],
  concierge: [
    option("houseCheck", "House checks & mail", per("houseCheck", "House checks & mail", "visit", 2, 35)),
    option("petPlant", "Pet & plant care", per("petPlant", "Pet & plant care visits", "visit", 2, 25)),
    option("rides", "Airport & driver trips", per("ride", "Airport or driver trips", "", 1, 75)),
    option("event", "Event or party setup", flat("eventSetup", "Event or party setup", 250)),
    option("retainer", "Monthly retainer", flat("retainer", "Monthly retainer", 350)),
  ],
  locksmith: [
    option("smartLock", "Smart locks", per("smartLock", "Smart locks or keypads", "", 1, 245, "material")),
    option("doorRepair", "Door & strike repair", per("doorRepair", "Doors or strikes repaired", "", 1, 95)),
    option("carKey", "Car keys", per("carKey", "Car keys or fobs", "", 1, 165)),
    option("panicBar", "Panic bars & closers", per("panicBar", "Panic bars or door closers", "", 1, 385, "material")),
    option("safe", "Safe opening", flat("safeOpening", "Safe opening", 275)),
  ],
  paving: [
    option("oldAsphalt", "Remove old asphalt", per("oldAsphalt", "Old asphalt removal & haul", "sq ft", 800, 2, "work")),
    option("patching", "Potholes & patches", per("potholePatch", "Pothole & patch repair", "sq ft", 60, 7, "work")),
    option("cracks", "Crack filling", per("crackFill", "Crack filling", "LF", 200, 1.1, "work")),
    option("striping", "Striping & wheel stops",
      per("stall", "Parking stalls striped", "", 10, 12, "work"),
      per("wheelStop", "Wheel stops & signs", "", 0, 65, "material")),
    option("drainage", "Drains & catch basins", per("catchBasin", "Drains or catch basins", "", 1, 650, "material")),
  ],
  pest_control: [
    option("termite", "Termite treatment", per("termite", "Termite treatment", "LF", 180, 8)),
    option("bedBug", "Bed bugs", per("bedBugRoom", "Rooms treated for bed bugs", "", 1, 275)),
    option("mosquito", "Mosquito yard treatment", per("mosquito", "Mosquito yard treatments", "visit", 1, 85)),
    option("sealing", "Seal entry points", per("entryPoint", "Entry points sealed", "", 5, 35)),
  ],
  pool_spa: [
    option("greenPool", "Green pool cleanup", flat("greenPool", "Green pool cleanup", 350)),
    option("openClose", "Opening & closing", per("openClose", "Pool openings or closings", "", 1, 275)),
    option("poolPump", "Pump or motor", per("poolPump", "Pumps or motors replaced", "", 1, 650)),
    option("leak", "Leak check", flat("leakCheck", "Leak check", 250)),
  ],
  pressure_washing: [
    option("roofWash", "Roof soft wash", per("roofWash", "Roof soft wash", "sq ft", 1600, 0.25)),
    option("gutters", "Gutter cleaning", per("gutterClean", "Gutter cleaning", "LF", 150, 1.25)),
    option("stains", "Rust & oil stains", per("rustStain", "Rust or oil stains treated", "", 2, 35)),
    option("sealing", "Concrete & paver sealing", per("surfaceSeal", "Concrete or paver sealing", "sq ft", 600, 0.6)),
  ],
  property_maintenance: [
    option("flatRepairs", "Flat-price repairs", per("flatRepair", "Flat-price repairs", "", 2, 85, "work")),
    option("unitTurn", "Unit turns", per("unitTurn", "Units turned & cleaned", "", 1, 225, "work")),
    option("grounds", "Grounds & lawn", per("groundsVisit", "Grounds & lawn visits", "visit", 1, 65, "work")),
    option("gutters", "Gutter cleaning", per("gutterClean", "Gutter cleaning", "LF", 150, 1.25, "work")),
    option("locks", "Lock changes", per("lockChange", "Locks changed", "", 1, 75, "work")),
    option("trashOut", "Trash-out", per("trashLoad", "Trash-out loads", "load", 1, 150, "work")),
    option("emergency", "Emergency call", flat("emergencyCall", "Emergency call", 125)),
  ],
  restoration: [
    option("mold", "Mold treatment", per("mold", "Mold treatment", "sq ft", 100, 4.5, "work")),
    option("packOut", "Move contents", per("contentRoom", "Rooms of contents moved", "", 1, 175, "work")),
    option("putBack", "Drywall put-back", per("putBack", "Drywall put-back", "sq ft", 120, 4.5, "work")),
    option("odor", "Odor or ozone treatment", per("odor", "Odor or ozone treatment", "day", 1, 95)),
    option("debris", "Debris haul-away", per("debrisLoad", "Debris haul-away loads", "load", 1, 195)),
    option("emergency", "Emergency call", flat("emergencyCall", "Emergency call", 150)),
  ],
  snow_removal: [
    option("entries", "Steps & entries", per("entry", "Steps & entries shoveled", "", 2, 15)),
    option("loader", "Loader or skid steer", per("snowLoader", "Loader or skid steer", "hour", 2, 145)),
    option("roofSnow", "Roof snow & ice dams", flat("roofSnow", "Roof snow & ice dam removal", 225)),
    option("markers", "Driveway markers", per("marker", "Driveway markers", "", 10, 4, "material")),
    option("season", "Seasonal contract", per("season", "Seasonal contract", "month", 4, 450)),
  ],
  tile: [
    option("oldTile", "Remove old tile", per("oldTile", "Old tile removal & haul", "sq ft", 120, 3.5, "work")),
    option("waterproofing", "Waterproofing", per("waterproofing", "Waterproofing membrane", "sq ft", 120, 2.2, "material")),
    option("showerParts", "Shower pan & niche",
      per("showerPan", "Shower pans", "", 1, 225, "material"),
      per("showerNiche", "Shower niches", "", 0, 95, "material")),
    option("leveling", "Floor leveling", per("leveling", "Floor leveling", "sq ft", 120, 1.8, "material")),
    option("heatedFloor", "Heated floor", per("heatedFloor", "Heated floor", "sq ft", 60, 14, "material")),
    option("groutSeal", "Grout sealing", per("groutSeal", "Grout sealing", "sq ft", 120, 0.6, "work")),
  ],
  well_services: [
    into("switch", per("controlBox", "Pump control boxes", "", 0, 165, "material")),
    option("wellTest", "Inspection & water test",
      flat("wellInspection", "Well & flow inspection", 195),
      flat("waterTest", "Water test", 95)),
    option("waterFilter", "Water filter or softener", per("waterFilter", "Water filters or softeners", "", 1, 850, "material")),
    option("waterLine", "Trench & water line", per("waterLine", "Trench & water line", "LF", 50, 14, "work")),
  ],
  window_cleaning: [
    option("stormWindow", "Storm windows", per("stormWindow", "Storm windows", "", 4, 6)),
    option("construction", "Paint & construction debris", per("debrisPane", "Panes scraped of paint or debris", "", 10, 5)),
    option("gutters", "Gutter cleaning", per("gutterClean", "Gutter cleaning", "LF", 150, 1.25)),
    option("lift", "Lift or high access", flat("highAccess", "Lift or high-access fee", 150)),
  ],
};

function optionLines(tradeKey) {
  return (TRADE_OPTIONS[tradeKey] || []).flatMap((item) => item.lines);
}

const lineId = (tradeKey, line) => `opt-${tradeKey}-${line.key}`;

/** Line id → "material" or "service", used for the calculator totals. */
export const OPTION_LINE_KINDS = new Map(
  Object.keys(TRADE_OPTIONS).flatMap((tradeKey) =>
    optionLines(tradeKey).map((line) => [lineId(tradeKey, line), line.kind]),
  ),
);

export function optionDefaults(tradeKey) {
  return Object.assign({}, ...optionLines(tradeKey).map((line) => line.defaults));
}

export function optionInputFields(tradeKey) {
  return optionLines(tradeKey).flatMap((line) => [line.qtyField, line.rateField].filter(Boolean));
}

/** Quantity × rate lines. Fields of options that are off arrive here as 0. */
export function computeOptionLines(tradeKey, inputs = {}) {
  return optionLines(tradeKey).flatMap((line) => {
    const qty = line.qtyField ? Number(inputs[line.qtyField.key]) || 0 : 1;
    const rate = Number(inputs[line.rateField.key]) || 0;
    if (qty <= 0 || rate <= 0) return [];
    const unit = UNITS[line.unit].qty.replace(/[ ()]/g, " ").trim();
    return [{
      id: lineId(tradeKey, line),
      name: line.name,
      description: unit ? `${qty} ${unit}` : "",
      qty: Math.round(qty * 100) / 100,
      unitPrice: Math.round(rate * 100) / 100,
      price: Math.round(qty * rate * 100) / 100,
    }];
  });
}
