/**
 * Studio V2 property intelligence.
 * Classification uses multiple source signals. Area is a warning, never the only rule.
 * Visual reconstruction confidence is stored separately from measurement provenance.
 */

import { PROVENANCE } from "./schema.js";

export const BUILDING_CLASSES = Object.freeze([
  "single-family",
  "townhouse",
  "duplex",
  "multi-family",
  "apartment",
  "commercial",
  "industrial",
  "civic",
  "garage",
  "shed",
  "unknown",
]);

export const RECONSTRUCTION_OUTCOMES = Object.freeze({
  UNAVAILABLE: "unavailable",
  UNCERTAIN: "uncertain",
  ESTIMATED_MASSING: "estimated-massing",
  RESIDENTIAL_UNMODELED: "residential-unmodeled",
  NON_RESIDENTIAL: "non-residential-context",
  EXCEEDS_MODEL: "exceeds-model",
});

export const FUTURE_SITE_SYSTEMS = Object.freeze([
  "decks",
  "pools",
  "pergolas",
  "outdoor-kitchens",
  "grading",
  "landscape",
  "hardscape",
]);

const AREA_WARNING_SQFT = 60000;
const RESIDENTIAL_MODEL_MAX_STORIES = 2;
const RESIDENTIAL_MODEL_MAX_HEIGHT_FT = 40;
const RESIDENTIAL_MODEL_MAX_WALL_M = 9;

const OSM_SINGLE_FAMILY = /^(house|detached|bungalow|farmhouse|static_caravan)$/;
const OSM_TOWNHOUSE = /^(terrace|townhouse|terraced)$/;
const OSM_DUPLEX = /^(semidetached|semidetached_house|duplex)$/;
const OSM_MULTI = /^(residential)$/;
const OSM_APARTMENT = /^(apartments|dormitory)$/;
const OSM_COMMERCIAL = /^(commercial|retail|office|supermarket|hotel|motel|mall|kiosk|shop)$/;
const OSM_INDUSTRIAL = /^(industrial|warehouse|factory|manufacture|hangar)$/;
const OSM_CIVIC = /^(civic|church|cathedral|chapel|mosque|synagogue|temple|school|university|college|hospital|government|public|kindergarten|fire_station|train_station|transportation)$/;
const OSM_GARAGE = /^(garage|garages|carport)$/;
const OSM_SHED = /^(shed|hut|cabin|barn|farm_auxiliary|greenhouse)$/;

function text(value) {
  return String(value || "").trim().toLowerCase();
}

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function evidence(value, provenance, source, confidence, note = "") {
  return {
    value: value ?? null,
    provenance,
    source: source || "",
    confidence,
    note,
  };
}

function missing(component, source = "") {
  return evidence(null, PROVENANCE.UNAVAILABLE, source, "none", `${component} no disponible`);
}

/** Compact source attributes used for classification. Raw imagery is never stored. */
export function sourceAttributesFromCandidate(candidate = {}) {
  const tags = candidate.tags && typeof candidate.tags === "object" ? candidate.tags : {};
  const existing = candidate.sourceAttributes && typeof candidate.sourceAttributes === "object" ? candidate.sourceAttributes : {};
  const levelsRaw = existing.levels ?? tags["building:levels"] ?? candidate.levelsFromSource;
  const heightRaw = existing.height ?? tags.height ?? candidate.heightFromSource;
  return {
    building: text(existing.building || tags.building || candidate.osmBuilding),
    buildingUse: text(existing.buildingUse || tags["building:use"] || tags.amenity || tags.shop || tags.office || tags.tourism),
    amenity: text(existing.amenity || tags.amenity),
    levels: levelsRaw == null || levelsRaw === "" ? null : finiteNumber(levelsRaw),
    height: heightRaw == null || heightRaw === "" ? null : String(heightRaw),
    roofShape: text(existing.roofShape || tags["roof:shape"] || candidate.roofType),
    occupancyClass: text(existing.occupancyClass || candidate.occupancyClass),
    primaryOccupancy: text(existing.primaryOccupancy || candidate.primaryOccupancy),
    secondaryOccupancy: text(existing.secondaryOccupancy || candidate.secondaryOccupancy),
    outbuilding: text(existing.outbuilding || candidate.outbuilding),
    name: String(existing.name || candidate.name || tags.name || "").slice(0, 80),
    address: String(existing.address || candidate.address || "").slice(0, 120),
    geometrySource: String(candidate.geometrySource || existing.geometrySource || ""),
  };
}

function occupancyText(attrs) {
  return `${attrs.occupancyClass} ${attrs.primaryOccupancy} ${attrs.secondaryOccupancy} ${attrs.buildingUse} ${attrs.amenity} ${attrs.name}`.trim();
}

function classFromOsmBuilding(kind) {
  if (!kind || kind === "yes" || kind === "building") return "";
  if (OSM_GARAGE.test(kind)) return "garage";
  if (OSM_SHED.test(kind)) return "shed";
  if (OSM_TOWNHOUSE.test(kind)) return "townhouse";
  if (OSM_DUPLEX.test(kind)) return "duplex";
  if (OSM_APARTMENT.test(kind)) return "apartment";
  if (OSM_COMMERCIAL.test(kind)) return "commercial";
  if (OSM_INDUSTRIAL.test(kind)) return "industrial";
  if (OSM_CIVIC.test(kind)) return "civic";
  if (OSM_SINGLE_FAMILY.test(kind)) return "single-family";
  if (OSM_MULTI.test(kind)) return "residential-generic";
  return "";
}

function classFromOccupancy(occ) {
  if (!occ) return "";
  if (/garage|carport/.test(occ)) return "garage";
  if (/\bshed\b|\bbarn\b|\bhut\b/.test(occ)) return "shed";
  if (/townhouse|townhome|rowhouse|row house/.test(occ)) return "townhouse";
  if (/\bduplex\b|two[- ]family|2[- ]family/.test(occ)) return "duplex";
  if (/apartment|condo|high[- ]rise|multi[- ]story residential/.test(occ)) return "apartment";
  if (/multi[- ]family|multifamily|triplex|fourplex|3[- ]family|4[- ]family/.test(occ)) return "multi-family";
  if (/single[- ]family|single family dwelling|sfr|detached/.test(occ)) return "single-family";
  if (/commercial|retail|office|hotel|store|restaurant|mixed use/.test(occ)) return "commercial";
  if (/industrial|warehouse|factory|manufactur/.test(occ)) return "industrial";
  if (/government|school|church|hospital|civic|education|religious|public/.test(occ)) return "civic";
  if (/\bresidential\b/.test(occ)) return "residential-generic";
  return "";
}

function knownStories(candidate, attrs) {
  if (attrs.levels != null && attrs.levels > 0) return attrs.levels;
  if (candidate.storiesFromSource === true && finiteNumber(candidate.stories) > 0) return finiteNumber(candidate.stories);
  return null;
}

function knownHeightFt(candidate, attrs) {
  const fromCandidate = finiteNumber(candidate.heightFt);
  if (fromCandidate != null && fromCandidate >= 6) return fromCandidate;
  const raw = text(attrs.height);
  if (!raw) return null;
  const meters = raw.match(/^([\d.]+)\s*m(?:eters?)?$/);
  if (meters) return Number(meters[1]) * 3.2808399;
  const feet = raw.match(/^([\d.]+)\s*(ft|feet|')$/);
  if (feet) return Number(feet[1]);
  const unitless = raw.match(/^([\d.]+)$/);
  if (!unitless) return null;
  const amount = Number(unitless[1]);
  if (attrs.geometrySource === "openstreetmap" || attrs.geometrySource === "microsoft") {
    return amount * 3.2808399;
  }
  return amount;
}

function ringMetrics(candidate) {
  const ring = Array.isArray(candidate.ring) ? candidate.ring : [];
  if (ring.length < 3) {
    return { vertexCount: ring.length, aspectRatio: null, widthM: null, depthM: null };
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const point of ring) {
    minLat = Math.min(minLat, Number(point.lat));
    maxLat = Math.max(maxLat, Number(point.lat));
    minLng = Math.min(minLng, Number(point.lng));
    maxLng = Math.max(maxLng, Number(point.lng));
  }
  const midLat = (minLat + maxLat) / 2;
  const depthM = Math.abs(maxLat - minLat) * 111320;
  const widthM = Math.abs(maxLng - minLng) * 111320 * Math.cos((midLat * Math.PI) / 180);
  const longSide = Math.max(widthM, depthM);
  const shortSide = Math.max(0.1, Math.min(widthM, depthM));
  return {
    vertexCount: ring.length,
    aspectRatio: longSide / shortSide,
    widthM,
    depthM,
  };
}

function exceedsResidentialModel({ stories, heightFt, areaSqFt }) {
  if (stories != null && stories > RESIDENTIAL_MODEL_MAX_STORIES) return true;
  if (heightFt != null && heightFt > RESIDENTIAL_MODEL_MAX_HEIGHT_FT) return true;
  if (heightFt != null && heightFt * 0.3048 * 0.7 > RESIDENTIAL_MODEL_MAX_WALL_M) return true;
  if (areaSqFt != null && areaSqFt >= AREA_WARNING_SQFT) return true;
  return false;
}

/**
 * Classify one footprint from tags, occupancy, geometry, height, stories, and source attributes.
 * A 60,000 sq ft area is recorded as a warning and never used as the only rule.
 */
export function classifyBuilding(candidate = {}) {
  const attrs = sourceAttributesFromCandidate(candidate);
  const signals = [];
  const warnings = [];
  const areaSqFt = finiteNumber(candidate.areaSqFt);
  const stories = knownStories(candidate, attrs);
  const heightFt = knownHeightFt(candidate, attrs);
  const metrics = ringMetrics(candidate);
  const osmClass = classFromOsmBuilding(attrs.building);
  const occupancyClass = classFromOccupancy(occupancyText(attrs));
  const outbuilding = /^(y|yes|true|1|outbuilding)$/.test(attrs.outbuilding);

  if (attrs.building) signals.push({ kind: "osm-building", value: attrs.building });
  if (attrs.buildingUse) signals.push({ kind: "source-use", value: attrs.buildingUse });
  if (attrs.primaryOccupancy || attrs.occupancyClass) {
    signals.push({ kind: "occupancy", value: occupancyText(attrs) });
  }
  if (stories != null) signals.push({ kind: "stories", value: stories });
  if (heightFt != null) signals.push({ kind: "height-ft", value: Math.round(heightFt * 10) / 10 });
  if (areaSqFt != null) signals.push({ kind: "area-sqft", value: Math.round(areaSqFt) });
  if (metrics.aspectRatio != null) signals.push({ kind: "aspect-ratio", value: Math.round(metrics.aspectRatio * 100) / 100 });
  if (attrs.geometrySource) signals.push({ kind: "geometry-source", value: attrs.geometrySource });
  if (candidate.buildingType) signals.push({ kind: "legacy-building-type", value: candidate.buildingType });

  if (areaSqFt != null && areaSqFt >= AREA_WARNING_SQFT) {
    warnings.push("area-at-or-above-60000-sqft");
  }

  let buildingClass = "unknown";
  let confidence = "low";
  let reason = "No hay una clase de uso suficientemente respaldada.";

  if (osmClass && osmClass !== "residential-generic") {
    buildingClass = osmClass;
    confidence = "high";
    reason = `Etiqueta OSM building=${attrs.building}.`;
  } else if (occupancyClass && occupancyClass !== "residential-generic") {
    buildingClass = occupancyClass;
    confidence = "high";
    reason = "La ocupación de la fuente identifica el uso.";
  } else if (candidate.buildingType === "garage" || outbuilding) {
    buildingClass = "garage";
    confidence = candidate.buildingType === "garage" ? "medium" : "low";
    reason = outbuilding ? "La fuente marca la estructura como dependencia." : "La fuente marca cochera.";
  } else if (candidate.buildingType === "shed") {
    buildingClass = "shed";
    confidence = "medium";
    reason = "La fuente marca cobertizo o estructura auxiliar.";
  } else if (osmClass === "residential-generic" || occupancyClass === "residential-generic") {
    if (stories != null && stories >= 4) {
      buildingClass = "apartment";
      confidence = "medium";
      reason = "Uso residencial con cuatro o más niveles conocidos.";
    } else if (stories != null && stories === 3) {
      buildingClass = "multi-family";
      confidence = "medium";
      reason = "Uso residencial con tres niveles conocidos.";
    } else {
      buildingClass = "unknown";
      confidence = "low";
      reason = "El uso residencial genérico no distingue vivienda unifamiliar, townhouse, dúplex o multifamiliar.";
    }
  }

  if (buildingClass === "single-family" && stories != null && stories >= 3) {
    buildingClass = "multi-family";
    confidence = "medium";
    reason = "Los niveles conocidos superan una vivienda unifamiliar de 1–2 pisos.";
    warnings.push("stories-exceed-single-family-model");
  }

  if (buildingClass === "unknown" && warnings.includes("area-at-or-above-60000-sqft")) {
    reason = "El área es una señal de advertencia, pero no basta para asignar una clase.";
  }

  const exceedsModel = exceedsResidentialModel({ stories, heightFt, areaSqFt });
  if (exceedsModel) warnings.push("exceeds-current-residential-model");

  return {
    id: candidate.id || "",
    buildingClass,
    confidence,
    reason,
    signals,
    warnings,
    exceedsModel,
    areaSqFt,
    stories,
    heightFt,
    metrics,
    sourceAttributes: attrs,
    geometrySource: attrs.geometrySource,
    attribution: candidate.footprintAttribution || "",
    license: candidate.footprintLicense || "",
  };
}

function componentEvidence(classification, candidate, reconstructed) {
  const source = candidate.footprintAttribution || classification.attribution || classification.geometrySource || "";
  const roofKnown = Boolean(candidate.roofType);
  return {
    footprint: candidate.ring?.length >= 3
      ? evidence(true, PROVENANCE.ESTIMATED, source, "medium", "Huella pública estimada")
      : missing("footprint", source),
    orientation: reconstructed
      ? evidence(true, PROVENANCE.CALCULATED, source, "medium", "Orientación calculada desde la huella")
      : missing("orientation", source),
    dimensions: reconstructed
      ? evidence(true, PROVENANCE.CALCULATED, source, "medium", "Dimensiones calculadas desde la huella")
      : missing("dimensions", source),
    height: classification.heightFt != null
      ? evidence(classification.heightFt, PROVENANCE.ESTIMATED, source, "medium", "Altura de la fuente, no verificada en campo")
      : missing("height", source),
    stories: classification.stories != null
      ? evidence(classification.stories, PROVENANCE.ESTIMATED, source, "medium", "Niveles declarados por la fuente")
      : missing("stories", source),
    roof: roofKnown
      ? evidence(candidate.roofType, PROVENANCE.ESTIMATED, source, "low", "Forma de techo declarada por la fuente")
      : missing("roof", source),
    garage: missing("garage", source),
    openings: missing("openings", source),
    facade: missing("facade", source),
    siding: missing("siding", source),
    finishes: missing("finishes", source),
    proportions: missing("proportions", source),
  };
}

function outcomeFor(primary) {
  if (!primary) return RECONSTRUCTION_OUTCOMES.UNAVAILABLE;
  if (primary.buildingClass === "unknown") return RECONSTRUCTION_OUTCOMES.UNCERTAIN;
  if (primary.buildingClass === "commercial" || primary.buildingClass === "industrial" || primary.buildingClass === "civic") {
    return RECONSTRUCTION_OUTCOMES.NON_RESIDENTIAL;
  }
  if (primary.buildingClass === "townhouse" || primary.buildingClass === "duplex" || primary.buildingClass === "multi-family" || primary.buildingClass === "apartment") {
    return RECONSTRUCTION_OUTCOMES.RESIDENTIAL_UNMODELED;
  }
  if (primary.buildingClass === "garage" || primary.buildingClass === "shed") {
    return RECONSTRUCTION_OUTCOMES.UNCERTAIN;
  }
  if (primary.buildingClass === "single-family" && primary.exceedsModel) {
    return RECONSTRUCTION_OUTCOMES.EXCEEDS_MODEL;
  }
  if (primary.buildingClass === "single-family") return RECONSTRUCTION_OUTCOMES.ESTIMATED_MASSING;
  return RECONSTRUCTION_OUTCOMES.UNCERTAIN;
}

export function canReconstructSingleFamily(classification) {
  return classification?.buildingClass === "single-family" && classification.exceedsModel !== true;
}

/** Build the property-intelligence record stored on ProjectDocument. */
export function buildPropertyIntelligence({
  candidates = [],
  attempts = [],
  attribution = "",
  license = "",
  geometrySource = "",
  comparison = null,
  geocodeProvider = "",
  neighbors = [],
  enrichment = [],
  terrain = null,
} = {}) {
  const classified = candidates.map((candidate) => ({
    candidate,
    classification: classifyBuilding(candidate),
  }));
  const primaryEntry =
    classified.find((item) => item.candidate.contains) ||
    classified.find((item) => (item.candidate.distanceM ?? 999) <= 14) ||
    null;
  const unmatchedNearby = !primaryEntry && classified.length > 0;
  const primary = primaryEntry?.classification || null;
  const outcome = unmatchedNearby ? RECONSTRUCTION_OUTCOMES.UNCERTAIN : outcomeFor(primary);
  const reconstruct = canReconstructSingleFamily(primary);
  const garageEntry = reconstruct
    ? classified.find(
        (item) =>
          item.candidate.id !== primaryEntry.candidate.id &&
          (item.candidate.distanceM ?? 999) <= 22 &&
          (item.classification.buildingClass === "garage" || item.classification.buildingClass === "shed"),
      )
    : null;

  const missingEvidence = [];
  if (!candidates.length) missingEvidence.push("footprint");
  if (unmatchedNearby) missingEvidence.push("property-match");
  if (!primary || primary.stories == null) missingEvidence.push("stories");
  if (!primary || primary.heightFt == null) missingEvidence.push("height");
  if (!primaryEntry?.candidate.roofType) missingEvidence.push("roof");
  missingEvidence.push("openings", "siding", "finishes", "parcel");
  if (!terrain || terrain.status !== "available") missingEvidence.push("terrain");

  return {
    outcome,
    reconstructSingleFamily: reconstruct,
    primaryClass: unmatchedNearby ? "unknown" : primary?.buildingClass || "unknown",
    primary,
    garage: garageEntry?.classification || null,
    buildings: classified.map((item) => item.classification),
    attempts: Array.isArray(attempts) ? attempts : [],
    attribution,
    license,
    geometrySource,
    comparison,
    geocodeProvider,
    neighbors: Array.isArray(neighbors) ? neighbors : [],
    enrichment: Array.isArray(enrichment) ? enrichment : [],
    missingEvidence,
    areaWarningSqFt: AREA_WARNING_SQFT,
    confidence: {
      visualReconstruction: reconstruct
        ? { level: "low", note: "Masa estimada. El aspecto visual no implica medidas verificadas." }
        : { level: "none", note: "No se reconstruyó un edificio. La huella, si existe, queda como referencia." },
      measurement: candidates.length
        ? { level: "estimated", note: "La geometría de construcción proviene de una huella pública estimada." }
        : { level: "none", note: "No hay geometría de construcción autorizada." },
    },
    evidence: primaryEntry
      ? componentEvidence(primary, primaryEntry.candidate, reconstruct)
      : {
          footprint: missing("footprint"),
          orientation: missing("orientation"),
          dimensions: missing("dimensions"),
          height: missing("height"),
          stories: missing("stories"),
          roof: missing("roof"),
          garage: missing("garage"),
          openings: missing("openings"),
          facade: missing("facade"),
          siding: missing("siding"),
          finishes: missing("finishes"),
          proportions: missing("proportions"),
        },
    parcel: {
      status: "unavailable",
      provenance: PROVENANCE.UNAVAILABLE,
      reason: "La licencia de parcelas del condado no autoriza redistribuir el límite en esta aplicación.",
    },
    terrain: terrain && terrain.status === "available"
      ? {
          status: "available",
          provenance: PROVENANCE.ESTIMATED,
          source: terrain.elevationSource || "usgs-3dep",
          coverage: terrain.coverage || "complete",
          verticalDatum: terrain.verticalDatum || "NAVD88",
          originElevationM: terrain.originElevationM ?? null,
          reason: terrain.reason || "Malla USGS 3DEP estimada. No es un levantamiento topográfico.",
        }
      : {
          status: "unavailable",
          provenance: PROVENANCE.UNAVAILABLE,
          reason: terrain?.reason || "USGS 3DEP no está disponible. El terreno permanece plano estimado.",
        },
    futureSystems: FUTURE_SITE_SYSTEMS.map((id) => ({
      id,
      status: "reserved",
      implemented: false,
    })),
  };
}

export function classLabel(buildingClass) {
  const labels = {
    "single-family": "Vivienda unifamiliar",
    townhouse: "Townhouse",
    duplex: "Dúplex",
    "multi-family": "Residencial multifamiliar",
    apartment: "Edificio de apartamentos",
    commercial: "Comercial",
    industrial: "Industrial",
    civic: "Cívico",
    garage: "Cochera",
    shed: "Cobertizo",
    unknown: "Desconocido",
  };
  return labels[buildingClass] || labels.unknown;
}
