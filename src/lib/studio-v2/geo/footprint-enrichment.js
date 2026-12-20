/**
 * Combine compatible footprint evidence without letting one source overwrite another.
 * Geometry stays with the winning source. Conflicting values are recorded, not applied.
 */

import { distanceMeters } from "../../cad-footprint.js";

const MATCH_CENTROID_M = 8;
const HEIGHT_CONFLICT_RATIO = 0.2;

function ringCentroid(ring = []) {
  if (!ring.length) return null;
  return {
    lat: ring.reduce((sum, point) => sum + Number(point.lat), 0) / ring.length,
    lng: ring.reduce((sum, point) => sum + Number(point.lng), 0) / ring.length,
  };
}

function finite(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function footprintsMatch(a, b) {
  if (!a?.ring?.length || !b?.ring?.length) return false;
  const ca = a.centroid || ringCentroid(a.ring);
  const cb = b.centroid || ringCentroid(b.ring);
  if (!ca || !cb) return false;
  if (distanceMeters(ca, cb) > MATCH_CENTROID_M) return false;
  const areaA = finite(a.areaSqFt) || 0;
  const areaB = finite(b.areaSqFt) || 0;
  if (areaA > 0 && areaB > 0) {
    const ratio = areaA / areaB;
    if (ratio < 0.5 || ratio > 2) return false;
  }
  return true;
}

function attributeValue(candidate, field) {
  if (field === "heightFt") return finite(candidate.heightFt) ?? finite(candidate.heightFromSource);
  if (field === "stories") return candidate.storiesFromSource ? finite(candidate.stories) : finite(candidate.sourceAttributes?.levels);
  if (field === "roofType") return candidate.roofType || candidate.sourceAttributes?.roofShape || "";
  if (field === "occupancyClass") return candidate.occupancyClass || candidate.sourceAttributes?.occupancyClass || "";
  if (field === "primaryOccupancy") return candidate.primaryOccupancy || candidate.sourceAttributes?.primaryOccupancy || "";
  if (field === "building") return candidate.sourceAttributes?.building || candidate.tags?.building || "";
  if (field === "groundZM") return finite(candidate.groundZM);
  return candidate[field] ?? "";
}

function valuesConflict(field, left, right) {
  if (left == null || left === "" || right == null || right === "") return false;
  if (field === "heightFt" || field === "groundZM") {
    const a = Number(left);
    const b = Number(right);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) return false;
    return Math.abs(a - b) / Math.abs(a) > HEIGHT_CONFLICT_RATIO;
  }
  return String(left).trim().toLowerCase() !== String(right).trim().toLowerCase();
}

const ENRICH_FIELDS = ["heightFt", "stories", "roofType", "occupancyClass", "primaryOccupancy", "building", "groundZM"];

/**
 * Enrich one winning footprint with compatible attributes from other sources.
 * Missing winner fields may be filled. Conflicting fields stay with the winner and are reported.
 */
export function enrichFootprint(winner, others = []) {
  const matches = others.filter((item) => item !== winner && footprintsMatch(winner, item));
  const enrichment = [];
  const next = {
    ...winner,
    sourceAttributes: { ...(winner.sourceAttributes || {}) },
    enrichmentSources: [],
  };

  for (const match of matches) {
    next.enrichmentSources.push({
      id: match.id || "",
      geometrySource: match.geometrySource || "",
      attribution: match.footprintAttribution || "",
      license: match.footprintLicense || "",
    });
  }

  for (const field of ENRICH_FIELDS) {
    const winnerValue = attributeValue(winner, field);
    const observations = matches
      .map((item) => ({
        source: item.geometrySource || "",
        value: attributeValue(item, field),
        attribution: item.footprintAttribution || "",
      }))
      .filter((item) => item.value != null && item.value !== "");

    const conflict = observations.some((item) => valuesConflict(field, winnerValue, item.value))
      || observations.some((item, index) => observations.slice(index + 1).some((other) => valuesConflict(field, item.value, other.value)));

    let applied = false;
    let appliedValue = winnerValue;
    if ((winnerValue == null || winnerValue === "") && observations.length && !conflict) {
      applied = true;
      appliedValue = observations[0].value;
      if (field === "heightFt") {
        next.heightFt = Number(appliedValue);
        next.heightFromSource = next.heightFromSource ?? appliedValue;
        next.sourceAttributes.height = next.sourceAttributes.height || String(appliedValue);
      } else if (field === "stories") {
        next.stories = Number(appliedValue);
        next.storiesFromSource = true;
        next.sourceAttributes.levels = next.sourceAttributes.levels ?? appliedValue;
      } else if (field === "roofType") {
        next.roofType = String(appliedValue);
        next.sourceAttributes.roofShape = next.sourceAttributes.roofShape || String(appliedValue);
      } else if (field === "occupancyClass") {
        next.occupancyClass = String(appliedValue);
        next.sourceAttributes.occupancyClass = String(appliedValue);
      } else if (field === "primaryOccupancy") {
        next.primaryOccupancy = String(appliedValue);
        next.sourceAttributes.primaryOccupancy = String(appliedValue);
      } else if (field === "building") {
        next.sourceAttributes.building = String(appliedValue);
      } else if (field === "groundZM") {
        next.groundZM = Number(appliedValue);
      }
    }

    if (observations.length || (winnerValue != null && winnerValue !== "")) {
      enrichment.push({
        field,
        winner: { source: winner.geometrySource || "", value: winnerValue === "" ? null : winnerValue },
        others: observations,
        conflict,
        applied,
        value: applied ? appliedValue : winnerValue === "" ? null : winnerValue,
      });
    }
  }

  next.enrichment = enrichment;
  next.enrichmentConflicts = enrichment.filter((item) => item.conflict);
  return next;
}

export function neighborRecords(candidates = [], propertyIds = new Set(), { maxDistanceM = 55 } = {}) {
  return candidates
    .filter((item) => !propertyIds.has(item.id) && Number(item.distanceM) <= maxDistanceM)
    .sort((a, b) => Number(a.distanceM) - Number(b.distanceM))
    .map((item) => ({
      id: item.id || "",
      distanceM: Math.round(Number(item.distanceM) * 10) / 10,
      contains: Boolean(item.contains),
      areaSqFt: Math.round(Number(item.areaSqFt) || 0),
      geometrySource: item.geometrySource || "",
      buildingClassHint: item.sourceAttributes?.building || item.primaryOccupancy || item.buildingType || "",
    }));
}
