/**
 * Independent house reconstruction.
 * Geometry comes from a permitted footprint or from customer measurements.
 * Aerial imagery is never an input. Public footprints stay estimated.
 */

import {
  buildingWalls,
  createBuilding,
  houseParts,
  normalizeBuilding,
  updateOpening,
} from "./cad-building.js";
import { distanceMeters, footprintToPlanPoints } from "./cad-footprint.js";

export const FOOTPRINT_SOURCES = {
  openstreetmap: {
    label: "OpenStreetMap",
    attribution: "© OpenStreetMap contributors",
    license: "ODbL 1.0",
  },
  "usa-structures": {
    label: "USA Structures",
    attribution: "USA Structures, FEMA / Oak Ridge National Laboratory / USGS",
    license: "CC BY 4.0",
  },
  microsoft: {
    label: "Microsoft",
    attribution: "Microsoft Global ML Building Footprints",
    license: "CDLA-Permissive 2.0",
  },
  county: {
    label: "huella del condado",
    attribution: "",
    license: "",
  },
};

function permittedSource(value) {
  if (value === "measurement") return "measurement";
  return FOOTPRINT_SOURCES[value] ? value : "";
}

/** Stable building id for a footprint. OpenStreetMap keeps the osm- prefix. */
export function buildingIdForFootprint(footprint = {}) {
  const source = permittedSource(footprint.geometrySource) || "openstreetmap";
  const raw = String(footprint.id || "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "");
  if (!raw) return "";
  const prefix = source === "measurement" ? "med" : source === "openstreetmap" ? "osm" : source === "usa-structures" ? "usa" : source === "microsoft" ? "ms" : "county";
  return `${prefix}-${raw}`;
}

function fail(code, message) {
  return { ok: false, code, message, building: null, parts: [] };
}

function finitePoint(point) {
  const x = Number(point?.x);
  const y = Number(point?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function cleanRing(points) {
  if (!Array.isArray(points)) return null;
  const out = [];
  for (const point of points) {
    const next = finitePoint(point);
    if (!next) return null;
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - next.x, prev.y - next.y) < 0.5) continue;
    out.push(next);
  }
  if (out.length >= 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 0.5) out.pop();
  }
  return out.length >= 3 ? out : null;
}

function ringArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function rectangle(x, y, widthIn, depthIn) {
  return [
    { x, y },
    { x: x + widthIn, y },
    { x: x + widthIn, y: y + depthIn },
    { x, y: y + depthIn },
  ];
}

/**
 * Build one editable house from a permitted footprint.
 * Public sources stay estimated. `verified` applies only to customer measurements,
 * and only for dimensions the caller actually supplied.
 */
export function reconstructHouse(input = {}) {
  const source = permittedSource(input.source);
  if (!source) return fail("no_source", "Indica una huella permitida o medidas del cliente.");
  const info = FOOTPRINT_SOURCES[source];

  const widthIn = Number(input.widthIn);
  const depthIn = Number(input.depthIn);
  let points = cleanRing(input.points);
  if (!points && Number.isFinite(widthIn) && Number.isFinite(depthIn) && widthIn >= 24 && depthIn >= 24) {
    points = rectangle(Number(input.x) || 0, Number(input.y) || 0, widthIn, depthIn);
  }
  if (!points) return fail("no_footprint", "Falta una huella válida. La foto no se usa para inventar la casa.");

  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 6) {
      return fail("invalid_footprint", "La huella tiene un lado demasiado corto.");
    }
  }
  if (Math.abs(ringArea(points)) < 576) {
    return fail("invalid_footprint", "La huella no tiene área suficiente.");
  }

  const footprintVerified = source === "measurement" && input.verified === true;
  const heightSupplied = Number.isFinite(Number(input.wallHeightIn));
  const pitchSupplied = Number.isFinite(Number(input.roofPitch));
  const building = normalizeBuilding({
    ...createBuilding({
      points,
      id: input.id || "",
      name: input.name || "Casa",
      buildingType: input.buildingType || "house",
      stories: input.stories || 1,
      roofType: input.roofType || "gable",
      openings: Array.isArray(input.openings) ? input.openings : [],
      wallHeightIn: heightSupplied ? Number(input.wallHeightIn) : undefined,
      roofPitch: pitchSupplied ? Number(input.roofPitch) : undefined,
    }),
    geometrySource: source,
    footprintVerified,
    heightVerified: footprintVerified && heightSupplied,
    roofVerified: footprintVerified && pitchSupplied,
    estimated: !footprintVerified,
    osmId: source === "measurement" ? "" : input.osmId || "",
    traceSource: source === "measurement" ? "Medidas" : source === "county" ? String(input.footprintAttribution || info?.label || "").slice(0, 80) : info?.label || "",
    footprintAttribution: String(input.footprintAttribution || info?.attribution || "").slice(0, 160),
    footprintLicense: String(input.footprintLicense || info?.license || "").slice(0, 80),
    photoTextured: false,
  });

  return { ok: true, code: "ok", message: "", building, parts: building.parts || houseParts(building) };
}

const OUTBUILDING = new Set(["garage", "shed", "carport"]);

function houseNumber(text) {
  const match = String(text || "").match(/\b(\d+[a-zA-Z]?)\b/);
  return match ? match[1].toLowerCase() : "";
}

function sameAddress(candidate, query) {
  const wanted = houseNumber(query);
  const found = houseNumber(candidate?.address);
  return Boolean(wanted && found && wanted === found);
}

function differentAddress(candidate, query) {
  const wanted = houseNumber(query);
  const found = houseNumber(candidate?.address);
  return Boolean(wanted && found && wanted !== found);
}

function ringCentroid(ring = []) {
  return {
    lat: ring.reduce((sum, point) => sum + Number(point.lat), 0) / ring.length,
    lng: ring.reduce((sum, point) => sum + Number(point.lng), 0) / ring.length,
  };
}

/**
 * Keep the building that belongs to this address, plus a detached garage on the same lot.
 * A nearer neighbor is left out. An empty or ambiguous set invents nothing.
 */
export function selectPropertyFootprints(candidates = [], { lat, lng, address = "" } = {}) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter((item) => Array.isArray(item?.ring) && item.ring.length >= 3)
    .map((item) => ({ ...item, centroid: item.centroid || ringCentroid(item.ring) }));
  if (!list.length || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
    return { ok: false, code: "no_footprint", footprints: [] };
  }

  const addressed = list.filter((item) => sameAddress(item, address) && !OUTBUILDING.has(item.buildingType));
  const containing = list.filter((item) => item.contains && !differentAddress(item, address));
  let main = null;
  if (addressed.length) {
    main = [...addressed].sort((a, b) => Number(b.areaSqFt) - Number(a.areaSqFt))[0];
  } else if (containing.length) {
    const houses = containing.filter((item) => !OUTBUILDING.has(item.buildingType));
    const pool = houses.length ? houses : containing;
    main = [...pool].sort((a, b) => Number(b.areaSqFt) - Number(a.areaSqFt))[0];
  } else {
    const eligible = list
      .filter((item) => !differentAddress(item, address) && !OUTBUILDING.has(item.buildingType))
      .sort((a, b) => Number(a.distanceM) - Number(b.distanceM));
    const nearest = eligible[0];
    const second = eligible[1];
    const separated = !second || Number(second.distanceM) - Number(nearest.distanceM) >= 8;
    if (nearest && Number(nearest.distanceM) <= 18 && separated) main = nearest;
  }
  if (!main) return { ok: false, code: "no_footprint", footprints: [] };

  let anchor = main;
  const footprints = [main];
  if (OUTBUILDING.has(main.buildingType)) {
    const house = list
      .filter((item) => item.id !== main.id && !OUTBUILDING.has(item.buildingType) && !differentAddress(item, address))
      .map((item) => ({ item, distance: distanceMeters(main.centroid, item.centroid) }))
      .filter((row) => row.distance <= 28)
      .sort((a, b) => a.distance - b.distance)[0];
    if (house) {
      footprints.unshift(house.item);
      anchor = house.item;
    }
  }

  for (const item of list) {
    if (footprints.some((chosen) => chosen.id === item.id)) continue;
    if (!OUTBUILDING.has(item.buildingType) || differentAddress(item, address)) continue;
    const fromAnchor = distanceMeters(anchor.centroid, item.centroid);
    if (fromAnchor > 28) continue;
    const belongsToNeighbor = list.some(
      (other) =>
        other.id !== anchor.id &&
        other.id !== item.id &&
        !OUTBUILDING.has(other.buildingType) &&
        distanceMeters(other.centroid, item.centroid) + 2 < fromAnchor,
    );
    if (belongsToNeighbor) continue;
    footprints.push(item);
  }
  return { ok: true, code: "ok", footprints };
}

/** Reconstruct every permitted building on a site. Returns no buildings when the property has no footprint. */
export function reconstructProperty(site = {}, candidates = []) {
  const selected = selectPropertyFootprints(candidates, {
    lat: Number(site.lat),
    lng: Number(site.lng),
    address: site.address || site.query || "",
  });
  if (!selected.ok) {
    return {
      ok: false,
      code: "no_footprint",
      message: "Esta propiedad no tiene una huella confiable. Ingresa ancho y fondo, o traza la casa a mano.",
      buildings: [],
      placementObstacles: [],
    };
  }
  const buildings = [];
  for (const footprint of selected.footprints) {
    const points = footprintToPlanPoints(site, footprint.ring);
    const kind = footprint.buildingType || "house";
    const source = permittedSource(footprint.geometrySource) || "openstreetmap";
    const heightFt = Number(footprint.heightFt);
    const result = reconstructHouse({
      points,
      source,
      verified: false,
      buildingType: kind,
      stories: footprint.stories || 1,
      roofType: footprint.roofType || "gable",
      name: footprint.name || (kind === "garage" ? "Garaje" : kind === "shed" ? "Cobertizo" : "Casa"),
      osmId: footprint.id,
      id: buildingIdForFootprint({ ...footprint, geometrySource: source }),
      wallHeightIn: heightFt >= 6 && heightFt <= 40 ? heightFt * 12 : undefined,
      footprintAttribution: footprint.footprintAttribution,
      footprintLicense: footprint.footprintLicense,
    });
    if (result.ok) buildings.push(result.building);
  }
  const chosen = new Set(selected.footprints.map((item) => item.id));
  const placementObstacles = [];
  for (const item of Array.isArray(candidates) ? candidates : []) {
    if (!item || chosen.has(item.id) || !Array.isArray(item.ring) || item.ring.length < 3) continue;
    const points = footprintToPlanPoints(site, item.ring);
    if (points.length >= 3) placementObstacles.push(points);
    if (placementObstacles.length >= 48) break;
  }
  if (!buildings.length) {
    return {
      ok: false,
      code: "no_footprint",
      message: "La huella no se pudo colocar. Ingresa las medidas o traza a mano.",
      buildings: [],
      placementObstacles,
    };
  }
  return { ok: true, code: "ok", message: "", buildings, placementObstacles };
}

function shiftWall(building, wallIndex, deltaIn) {
  const delta = Number(deltaIn);
  if (!Number.isFinite(delta) || Math.abs(delta) < 0.5 || Math.abs(delta) > 240) return building;
  const wall = buildingWalls(building)[wallIndex];
  if (!wall) return building;
  const before = ringArea(building.points);
  const points = building.points.map((point) => ({ x: point.x, y: point.y }));
  const dx = wall.nx * delta;
  const dy = wall.ny * delta;
  let moved = 0;
  for (const point of points) {
    const onStart = Math.hypot(point.x - wall.x1, point.y - wall.y1) < 0.75;
    const onEnd = Math.hypot(point.x - wall.x2, point.y - wall.y2) < 0.75;
    if (!onStart && !onEnd) continue;
    point.x += dx;
    point.y += dy;
    moved += 1;
  }
  if (moved < 2) return building;
  const after = ringArea(points);
  if (Math.sign(after) !== Math.sign(before) || Math.abs(after) < Math.abs(before) * 0.35) return building;
  return { ...building, points };
}

/** Change one wall, roof slope, door, window, or garage. Other parts keep their ids. */
export function editHousePart(building, partId, patch = {}) {
  if (!building || !partId || !patch || typeof patch !== "object") return null;
  const part = (building.parts || houseParts(building)).find((item) => item.id === partId);
  if (!part) return null;

  if (part.part === "wall") {
    const wallHeights = { ...(building.wallHeights || {}) };
    const heightVerifiedWalls = { ...(building.heightVerifiedWalls || {}) };
    if (patch.heightIn != null) {
      wallHeights[part.wallIndex] = Number(patch.heightIn);
      heightVerifiedWalls[part.wallIndex] = true;
    }
    const shifted = shiftWall({ ...building, wallHeights, heightVerifiedWalls }, part.wallIndex, patch.offsetIn);
    return normalizeBuilding(shifted);
  }

  if ((part.part === "roof" || part.part === "ridge") && patch.pitch != null) {
    return normalizeBuilding({
      ...building,
      roofPitch: Number(patch.pitch),
      roofVerified: building.footprintVerified === true,
    });
  }

  if ((part.part === "eave" || part.part === "fascia" || part.part === "soffit") && patch.overhangIn != null) {
    return normalizeBuilding({ ...building, roofOverhangIn: Number(patch.overhangIn) });
  }

  if (part.part === "trim" && (patch.color != null || patch.widthIn != null || patch.soffitColor != null)) {
    return normalizeBuilding({
      ...building,
      trim: {
        ...(building.trim || {}),
        ...(patch.color != null ? { color: patch.color } : {}),
        ...(patch.widthIn != null ? { widthIn: Number(patch.widthIn) } : {}),
        ...(patch.soffitColor != null ? { soffitColor: patch.soffitColor } : {}),
      },
    });
  }

  if ((part.part === "door" || part.part === "window" || part.part === "garage") && part.openingId) {
    const openingPatch = {};
    if (patch.widthIn != null) openingPatch.widthIn = Number(patch.widthIn);
    if (patch.heightIn != null) openingPatch.heightIn = Number(patch.heightIn);
    if (!Object.keys(openingPatch).length) return null;
    const current = (building.openings || []).find((opening) => opening.id === part.openingId);
    return normalizeBuilding(updateOpening(building, part.openingId, { ...openingPatch, verified: current?.verified === true }));
  }

  return null;
}

/** Resolve a clicked part id back to the building and the part record. */
export function selectHousePart(building, partId) {
  const part = (building?.parts || []).find((item) => item.id === partId);
  if (!part) return { ok: false, buildingId: building?.id || "", partId: partId || "", part: null };
  return {
    ok: true,
    buildingId: building.id,
    partId: part.id,
    part,
    openingId: part.openingId || "",
  };
}
