/**
 * FieldBase Studio V2 — Canonical ProjectDocument v2 schema.
 * Pure JavaScript, shared across engine, UI, commands, takeoff, and persistence.
 *
 * Coordinate frame (local ENU-ish matching cad-plan-to-enu & ReorientationPlugin):
 *   +X = west (meters)
 *   +Y = up (meters)
 *   +Z = north (meters)
 *   Origin (0, 0, 0) = site geocode center.
 */

export const SCHEMA_VERSION = 2;

export const PROVENANCE = Object.freeze({
  VERIFIED: "verificado",
  CALCULATED: "calculado",
  ESTIMATED: "estimado",
  UNAVAILABLE: "no-disponible",
});

export const DEFAULT_WORKSPACE_SIZE_M = 120;
export const METERS_PER_INCH = 0.0254;
export const FEET_PER_METER = 3.280839895;
export const SQFT_PER_SQM = 10.7639104167;
export const CUYD_PER_CUM = 1.3079506193;

let _seq = 1;
export function makeId(prefix = "el") {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${_seq++}-${rand}`;
}

export function clamp(val, min, max, fallback = min) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function rectFootprint(widthM = 12, depthM = 8) {
  const hw = Math.max(0.5, widthM) / 2;
  const hd = Math.max(0.5, depthM) / 2;
  // Counter-clockwise when viewed from +Y above (in X-west, Z-north right-handed frame)
  return [
    { x: -hw, z: -hd },
    { x: hw, z: -hd },
    { x: hw, z: hd },
    { x: -hw, z: hd },
  ];
}

export function createDefaultMaterials(role = "primary") {
  if (role === "garage") {
    return {
      wall: { id: "lap-siding", tint: "#d8d5ce" },
      roof: { id: "asphalt-shingle", tint: "#4b4f56" },
      trim: { id: "painted-trim", tint: "#f2f1ed" },
      foundation: { id: "brushed-concrete", tint: "#b7b9bc" },
      door: { id: "painted-trim", tint: "#5a3d2b" },
      garageDoor: { id: "painted-trim", tint: "#e9e7e2" },
      shutters: { id: "painted-trim", tint: "#2f3a45" },
    };
  }
  return {
    wall: { id: "painted-trim", tint: "#e6e2da" },
    roof: { id: "asphalt-shingle", tint: "#4a4f57" },
    trim: { id: "painted-trim", tint: "#f5f4f0" },
    foundation: { id: "brushed-concrete", tint: "#b0b4b8" },
    door: { id: "painted-trim", tint: "#4a372d" },
    garageDoor: { id: "painted-trim", tint: "#eceae5" },
    shutters: { id: "painted-trim", tint: "#303a44" },
  };
}

export function createOpening({
  id = makeId("op"),
  wallIndex = 0,
  kind = "window",
  offsetRatio = 0.5,
  widthM,
  heightM,
  sillM,
  mullions = { cols: 2, rows: 2 },
  shutters = false,
  lites = 4,
  provenance = PROVENANCE.ESTIMATED,
} = {}) {
  const defaults =
    kind === "garage_door"
      ? { w: 4.88, h: 2.13, s: 0 }
      : kind === "door"
        ? { w: 0.96, h: 2.08, s: 0 }
        : { w: 1.22, h: 1.37, s: 0.91 };
  return {
    id,
    wallIndex: Math.max(0, Math.floor(Number(wallIndex) || 0)),
    kind: kind === "door" || kind === "garage_door" ? kind : "window",
    offsetRatio: clamp(offsetRatio, 0.08, 0.92, 0.5),
    widthM: clamp(widthM ?? defaults.w, 0.4, 8.0, defaults.w),
    heightM: clamp(heightM ?? defaults.h, 0.4, 3.6, defaults.h),
    sillM: kind === "window" ? clamp(sillM ?? defaults.s, 0.2, 5.0, defaults.s) : 0,
    mullions: {
      cols: clamp(mullions?.cols ?? 2, 1, 6, 2),
      rows: clamp(mullions?.rows ?? 2, 1, 4, 2),
    },
    shutters: Boolean(shutters),
    lites: clamp(lites ?? 4, 0, 8, 4),
    provenance,
  };
}

export function createBuilding({
  id = makeId("bldg"),
  name = "Casa principal",
  role = "primary",
  widthM = role === "garage" ? 5.5 : 12.2,
  depthM = role === "garage" ? 5.5 : 7.6,
  footprint = null,
  transform = { x: 0, z: 0, rotationRad: 0 },
  stories = 1,
  wallHeightM = 2.75,
  foundationHeightM = 0.35,
  roof = {},
  openings = [],
  porch = {},
  wings = [],
  wainscot = {},
  chimney = {},
  coachLights = false,
  frieze = true,
  materials = null,
  source = "plantilla inicial",
  provenance = PROVENANCE.ESTIMATED,
  isMassingOnly = false,
  buildingClass = "",
  evidence = null,
  visualConfidence = null,
  measurementProvenance = "",
} = {}) {
  const pts =
    Array.isArray(footprint) && footprint.length >= 3
      ? footprint.map((p) => ({ x: Number(p.x) || 0, z: Number(p.z) || 0 }))
      : rectFootprint(widthM, depthM);
  return {
    id,
    name,
    role: role === "garage" || role === "accessory" ? role : "primary",
    widthM: clamp(widthM, 1.5, 65, 12),
    depthM: clamp(depthM, 1.5, 65, 8),
    footprint: pts,
    isRect: pts.length === 4,
    transform: {
      x: Number(transform?.x) || 0,
      z: Number(transform?.z) || 0,
      rotationRad: Number(transform?.rotationRad) || 0,
    },
    stories: stories === 1.5 || stories === 2 ? stories : 1,
    wallHeightM: clamp(wallHeightM, 2.0, 9.0, 2.75),
    foundationHeightM: clamp(foundationHeightM, 0.1, 1.2, 0.35),
    roof: {
      type: roof.type === "hip" || roof.type === "flat" ? roof.type : "gable",
      pitch: clamp(roof.pitch ?? (role === "garage" ? 6 : 7), 1, 14, 7),
      overhangM: clamp(roof.overhangM ?? (role === "garage" ? 0.35 : 0.55), 0.1, 1.2, 0.45),
      ridgeAxis: roof.ridgeAxis === "z" ? "z" : "x",
      gutters: roof.gutters !== false,
    },
    openings: Array.isArray(openings) ? openings.map((o) => createOpening(o)) : [],
    porch: {
      enabled: Boolean(porch.enabled),
      wallIndex: Math.max(0, Math.floor(Number(porch.wallIndex) || 0)),
      widthM: clamp(porch.widthM ?? 2.2, 1.2, 12, 2.2),
      depthM: clamp(porch.depthM ?? 1.5, 0.8, 4.5, 1.5),
      canopy: porch.canopy !== false,
      offsetRatio: clamp(porch.offsetRatio ?? 0.5, 0.15, 0.85, 0.5),
      roofStyle: porch.roofStyle === "hip" || porch.roofStyle === "shed" ? porch.roofStyle : "gable",
      columnStyle: porch.columnStyle === "square" ? "square" : "craftsman",
    },
    wings: Array.isArray(wings)
      ? wings.map((wg, idx) => ({
          id: wg.id || makeId(`wing${idx}`),
          name: wg.name || "Ala / Cochera",
          widthM: clamp(wg.widthM ?? 5.6, 1.8, 30, 5.6),
          depthM: clamp(wg.depthM ?? 5.8, 1.8, 30, 5.8),
          offsetX: Number(wg.offsetX) || 0,
          offsetZ: Number(wg.offsetZ) || 0,
          rotationRad: Number(wg.rotationRad) || 0,
          wallHeightM: clamp(wg.wallHeightM ?? wallHeightM, 2.0, 9.0, wallHeightM),
          stories: wg.stories === 2 ? 2 : 1,
          roof: {
            type: wg.roof?.type === "hip" || wg.roof?.type === "flat" ? wg.roof.type : "gable",
            pitch: clamp(wg.roof?.pitch ?? 6, 1, 14, 6),
            overhangM: clamp(wg.roof?.overhangM ?? 0.45, 0.1, 1.2, 0.45),
            ridgeAxis: wg.roof?.ridgeAxis === "x" ? "x" : "z",
            gutters: wg.roof?.gutters !== false,
          },
          openings: Array.isArray(wg.openings) ? wg.openings.map((o) => createOpening(o)) : [],
        }))
      : [],
    wainscot: {
      enabled: Boolean(wainscot?.enabled),
      heightM: clamp(wainscot?.heightM ?? 0.92, 0.3, 1.8, 0.92),
      materialId: wainscot?.materialId || "stone-veneer",
      tint: wainscot?.tint || "#d8d2c6",
      capColor: wainscot?.capColor || "#dbd6cb",
    },
    chimney: {
      enabled: Boolean(chimney?.enabled),
      offsetX: clamp(chimney?.offsetX ?? -0.28, -0.5, 0.5, -0.28),
      offsetZ: clamp(chimney?.offsetZ ?? -0.18, -0.5, 0.5, -0.18),
      widthM: clamp(chimney?.widthM ?? 1.05, 0.5, 2.4, 1.05),
      depthM: clamp(chimney?.depthM ?? 0.85, 0.5, 2.0, 0.85),
      heightAboveRidgeM: clamp(chimney?.heightAboveRidgeM ?? 0.95, 0.3, 2.5, 0.95),
      materialId: chimney?.materialId || "stone-veneer",
      tint: chimney?.tint || "#d2ccc0",
    },
    coachLights: Boolean(coachLights),
    frieze: frieze !== false,
    materials: materials ? { ...createDefaultMaterials(role), ...materials } : createDefaultMaterials(role),
    source,
    provenance,
    isMassingOnly: Boolean(isMassingOnly),
    buildingClass: String(buildingClass || ""),
    evidence: evidence && typeof evidence === "object" ? evidence : null,
    visualConfidence: visualConfidence && typeof visualConfidence === "object" ? visualConfidence : null,
    measurementProvenance: String(measurementProvenance || provenance || PROVENANCE.ESTIMATED),
  };
}

/** Starter architectural openings so a newly created house looks like a real house, clearly editable & estimated. */
export function createStarterOpenings(role = "primary") {
  if (role === "garage") {
    return [createOpening({ wallIndex: 2, kind: "garage_door", offsetRatio: 0.5, widthM: 4.5, heightM: 2.13, lites: 4 })];
  }
  return [
    createOpening({ wallIndex: 2, kind: "door", offsetRatio: 0.5, widthM: 0.96, heightM: 2.08 }),
    createOpening({ wallIndex: 2, kind: "window", offsetRatio: 0.22, widthM: 1.5, heightM: 1.35, shutters: true, mullions: { cols: 3, rows: 2 } }),
    createOpening({ wallIndex: 2, kind: "window", offsetRatio: 0.78, widthM: 1.5, heightM: 1.35, shutters: true, mullions: { cols: 3, rows: 2 } }),
    createOpening({ wallIndex: 0, kind: "window", offsetRatio: 0.3, widthM: 1.35, heightM: 1.25 }),
    createOpening({ wallIndex: 0, kind: "window", offsetRatio: 0.7, widthM: 1.35, heightM: 1.25 }),
    createOpening({ wallIndex: 1, kind: "window", offsetRatio: 0.5, widthM: 1.1, heightM: 1.2 }),
    createOpening({ wallIndex: 3, kind: "window", offsetRatio: 0.5, widthM: 1.1, heightM: 1.2 }),
  ];
}

export function createHardscape({
  id = makeId("hs"),
  kind = "patio", // patio | walkway | driveway
  name,
  points = [],
  thicknessM = 0.08,
  elevationM = 0.01,
  materialId,
  tint = "#ffffff",
  pattern, // running-bond | herringbone | basket-weave | stacked | modular | cobble | stone
  patternRotationDeg = 0,
  patternScale = 1.0,
  border = { enabled: true, widthM: 0.2, materialId: "paver-cobble", tint: "#6a635b" },
} = {}) {
  const defaultName = kind === "driveway" ? "Entrada (driveway)" : kind === "walkway" ? "Camino / Andador" : "Patio";
  const defaultMat =
    kind === "driveway"
      ? "asphalt-driveway"
      : kind === "walkway"
        ? "brushed-concrete"
        : "paver-running-bond";
  return {
    id,
    kind: kind === "walkway" || kind === "driveway" ? kind : "patio",
    name: name || defaultName,
    points: points.map((p) => ({ x: Number(p.x) || 0, z: Number(p.z) || 0 })),
    thicknessM: clamp(thicknessM, 0.03, 0.6, 0.08),
    elevationM: clamp(elevationM, 0, 1.5, 0.01),
    materialId: materialId || defaultMat,
    tint: tint || "#ffffff",
    pattern:
      pattern ||
      ((materialId || defaultMat) === "paver-herringbone"
        ? "herringbone"
        : (materialId || defaultMat) === "paver-cobble"
          ? "cobble"
          : (materialId || defaultMat) === "paver-stone"
            ? "stone"
            : "running-bond"),
    patternRotationDeg: clamp(patternRotationDeg, 0, 360, 0),
    patternScale: clamp(patternScale, 0.3, 4.0, 1.0),
    border: {
      enabled: border?.enabled !== false && kind === "patio",
      widthM: clamp(border?.widthM ?? 0.2, 0.08, 0.6, 0.2),
      materialId: border?.materialId || "paver-cobble",
      tint: border?.tint || "#6a635b",
    },
    takeoffCategory: "hardscape",
    productId: "",
  };
}

export function createPlantingBed({
  id = makeId("bed"),
  name = "Jardinera / Cama",
  points = [],
  materialId = "bark-mulch", // bark-mulch | river-rock
  tint = "#6e4e37",
  depthM = 0.08, // mulch depth (~3 in)
  edging = { enabled: true, color: "#4f4a44", heightM: 0.06, widthM: 0.08 },
} = {}) {
  return {
    id,
    name,
    points: points.map((p) => ({ x: Number(p.x) || 0, z: Number(p.z) || 0 })),
    materialId: materialId === "river-rock" ? "river-rock" : "bark-mulch",
    tint: tint || "#ffffff",
    depthM: clamp(depthM, 0.03, 0.3, 0.08),
    edging: {
      enabled: edging?.enabled !== false,
      color: edging?.color || "#4f4a44",
      heightM: clamp(edging?.heightM ?? 0.06, 0.02, 0.2, 0.06),
      widthM: clamp(edging?.widthM ?? 0.08, 0.03, 0.25, 0.08),
    },
    takeoffCategory: "planting-bed",
    productId: "",
  };
}

export function createPlant({
  id = makeId("plt"),
  speciesId = "shrub-green",
  name = "Arbusto verde",
  kind = "shrub", // tree | shrub | flower
  x = 0,
  z = 0,
  scale = 1.0,
  rotationRad = 0,
  targetHeightM = kind === "tree" ? 4.5 : 1.1,
} = {}) {
  return {
    id,
    speciesId,
    name,
    kind:
      kind === "tree" || kind === "flower" || kind === "grass" || kind === "prop"
        ? kind
        : "shrub",
    x: Number(x) || 0,
    z: Number(z) || 0,
    scale: clamp(scale, 0.25, 3.0, 1.0),
    rotationRad: Number(rotationRad) || 0,
    targetHeightM: clamp(targetHeightM, 0.2, 22, kind === "tree" ? 4.5 : 1.1),
    takeoffCategory: "plant",
    productId: "",
  };
}

export function createStructure({
  id = makeId("str"),
  kind = "retaining_wall", // retaining_wall | fence | firepit
  name,
  points = [],
  x = 0,
  z = 0,
  heightM,
  thicknessM,
  radiusM = 0.72,
  materialId,
  tint = "#d8d2c6",
  capColor = "#dbd6cb",
  hasCap = true,
  elevationM = 0,
} = {}) {
  const normKind = kind === "fence" || kind === "firepit" ? kind : "retaining_wall";
  const defaultName =
    normKind === "fence" ? "Cerca perimetral" : normKind === "firepit" ? "Fogatero (fire pit)" : "Muro de contención";
  const defaultMat =
    normKind === "fence" ? "cedar-fence" : normKind === "firepit" ? "stone-veneer" : "retaining-block";
  const defaultH = normKind === "fence" ? 1.85 : normKind === "firepit" ? 0.44 : 0.52;
  const defaultT = normKind === "fence" ? 0.08 : 0.34;
  return {
    id,
    kind: normKind,
    name: name || defaultName,
    points: Array.isArray(points) ? points.map((p) => ({ x: Number(p.x) || 0, z: Number(p.z) || 0 })) : [],
    x: Number(x) || 0,
    z: Number(z) || 0,
    heightM: clamp(heightM ?? defaultH, 0.2, 3.6, defaultH),
    thicknessM: clamp(thicknessM ?? defaultT, 0.04, 1.2, defaultT),
    radiusM: clamp(radiusM, 0.35, 2.2, 0.72),
    materialId: materialId || defaultMat,
    tint: tint || "#ffffff",
    capColor: capColor || "#dbd6cb",
    hasCap: hasCap !== false,
    elevationM: clamp(elevationM, 0, 1.5, 0),
    takeoffCategory: "structure",
    productId: "",
  };
}

export function createLight({
  id = makeId("lgt"),
  kind = "path_light", // path_light
  name = "Luminaria de camino",
  x = 0,
  z = 0,
  heightM = 0.48,
} = {}) {
  return {
    id,
    kind: "path_light",
    name,
    x: Number(x) || 0,
    z: Number(z) || 0,
    heightM: clamp(heightM, 0.2, 3.0, 0.48),
    takeoffCategory: "light",
    productId: "",
  };
}

export function createEmptyDocument({ site = null, buildings = [], propertyIntelligence = null, terrain = null } = {}) {
  return {
    version: SCHEMA_VERSION,
    unitSystem: "imperial",
    site: site
      ? {
          address: String(site.address || ""),
          lat: Number(site.lat) || 0,
          lng: Number(site.lng) || 0,
          aerial: {
            source: String(site.aerial?.source || "none"),
            attribution: String(site.aerial?.attribution || ""),
            zoom: Number(site.aerial?.zoom) || 19,
            widthPx: Number(site.aerial?.widthPx) || 960,
            heightPx: Number(site.aerial?.heightPx) || 640,
            widthM: Number(site.aerial?.widthM) || 0,
            heightM: Number(site.aerial?.heightM) || 0,
          },
          geocodeProvider: String(site.geocodeProvider || "desconocido"),
          calibrationNote:
            "Alineación Web Mercator aproximada (±0.5–2.0 m). Sin levantamiento topográfico.",
        }
      : {
          address: "",
          lat: 0,
          lng: 0,
          aerial: { source: "none", attribution: "", zoom: 19, widthPx: 960, heightPx: 640, widthM: 0, heightM: 0 },
          geocodeProvider: "ninguno",
          calibrationNote: "",
        },
    // Layer 1: Authoritative legal parcel boundary (null unless loaded from county GIS)
    parcelBoundary: null,
    // Property intelligence: classification, attempts, evidence. Never stores Google imagery.
    propertyIntelligence: propertyIntelligence || site?.propertyIntelligence || null,
    // Reserved for later modules. Empty collections are not implementations.
    futureSiteSystems: {
      decks: [],
      pools: [],
      pergolas: [],
      outdoorKitchens: [],
      grading: null,
      landscape: [],
      hardscape: [],
    },
    // Layer 4: Editable design workspace (explicitly NOT the legal lot line)
    workspace: {
      widthM: DEFAULT_WORKSPACE_SIZE_M,
      depthM: DEFAULT_WORKSPACE_SIZE_M,
      isLegalBoundary: false,
      label: "Área de trabajo (no es límite legal)",
    },
    // Layer 5: Terrain elevation datum. Public DEM grids stay estimated.
    terrain: terrain && typeof terrain === "object"
      ? {
          elevationSource: String(terrain.elevationSource || "flat-estimated"),
          elevationLabel: String(terrain.elevationLabel || "Terreno estimado plano · sin LiDAR"),
          turfMaterialId: String(terrain.turfMaterialId || "turf-grass"),
          provenance: terrain.provenance === PROVENANCE.UNAVAILABLE ? PROVENANCE.UNAVAILABLE : terrain.elevationSource === "usgs-3dep" ? PROVENANCE.ESTIMATED : PROVENANCE.ESTIMATED,
          status: String(terrain.status || (terrain.grid ? "available" : "unavailable")),
          coverage: String(terrain.coverage || (terrain.grid ? "complete" : "unavailable")),
          verticalDatum: String(terrain.verticalDatum || ""),
          units: String(terrain.units || "m"),
          originElevationM: terrain.originElevationM == null || terrain.originElevationM === "" || !Number.isFinite(Number(terrain.originElevationM)) ? null : Number(terrain.originElevationM),
          resolutionM: terrain.resolutionM == null || terrain.resolutionM === "" || !Number.isFinite(Number(terrain.resolutionM)) ? null : Number(terrain.resolutionM),
          attribution: String(terrain.attribution || ""),
          license: String(terrain.license || ""),
          reason: String(terrain.reason || ""),
          grid: terrain.grid && Array.isArray(terrain.grid.heights) ? terrain.grid : null,
        }
      : {
          elevationSource: "flat-estimated",
          elevationLabel: "Terreno estimado plano · sin LiDAR",
          turfMaterialId: "turf-grass",
          provenance: PROVENANCE.ESTIMATED,
          status: "unavailable",
          coverage: "unavailable",
          verticalDatum: "",
          units: "m",
          originElevationM: null,
          resolutionM: null,
          attribution: "",
          license: "",
          reason: "USGS 3DEP todavía no se consultó para este proyecto.",
          grid: null,
        },
    // Layer 2: Editable parametric buildings
    buildings: Array.isArray(buildings) ? buildings : [],
    // V2-1 editable landscape collections
    hardscapes: [],
    beds: [],
    plants: [],
    // Reserved permanent collections for V2-3 / V2-4
    structures: [],
    lights: [],
    props: [],
  };
}

export function cloneDoc(doc) {
  return JSON.parse(JSON.stringify(doc));
}
