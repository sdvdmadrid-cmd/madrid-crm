/**
 * USGS 3DEP terrain grid. Public domain. Samples stay estimated, never survey-verified.
 * Identify/getSamples must send JSON geometry with wkid 4326.
 */

import { emptyTerrain } from "./terrain-sample.js";

export const USGS_3DEP_SAMPLES = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples";
export const USGS_3DEP_ATTRIBUTION = "USGS 3D Elevation Program (3DEP)";
export const USGS_3DEP_LICENSE = "Public Domain";

const GRID_HALF_M = 80;
const GRID_SIZE = 33;

function enuToLatLng(x, z, originLat, originLng) {
  const lat = originLat + Number(z) / 111319.49079327358;
  const lng = originLng - Number(x) / (111319.49079327358 * Math.cos((originLat * Math.PI) / 180));
  return { lat, lng };
}

function parseSampleValue(value) {
  if (value == null || value === "" || /nodata/i.test(String(value))) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function buildSamplePoints(lat, lng, { halfM = GRID_HALF_M, size = GRID_SIZE } = {}) {
  const cols = size;
  const rows = size;
  const cellM = (halfM * 2) / (size - 1);
  const originX = -halfM;
  const originZ = -halfM;
  const points = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = originX + col * cellM;
      const z = originZ + row * cellM;
      const ll = enuToLatLng(x, z, lat, lng);
      points.push({ x, z, lat: ll.lat, lng: ll.lng });
    }
  }
  return { cols, rows, cellM, originX, originZ, points };
}

async function fetchSamples(points, fetchImpl) {
  const body = new URLSearchParams({
    f: "json",
    geometry: JSON.stringify({
      points: points.map((point) => [point.lng, point.lat]),
      spatialReference: { wkid: 4326 },
    }),
    geometryType: "esriGeometryMultipoint",
    returnFirstValueOnly: "true",
  });
  const response = await fetchImpl(USGS_3DEP_SAMPLES, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(20000),
  });
  if (!response?.ok) throw new Error("unavailable");
  const payload = await response.json();
  if (payload?.error) throw new Error("unavailable");
  return Array.isArray(payload?.samples) ? payload.samples : [];
}

export async function fetchUsgsTerrainGrid(lat, lng, { fetchImpl = fetch, halfM = GRID_HALF_M, size = GRID_SIZE } = {}) {
  const originLat = Number(lat);
  const originLng = Number(lng);
  if (!Number.isFinite(originLat) || !Number.isFinite(originLng)) {
    return emptyTerrain({ reason: "Faltan coordenadas para consultar USGS 3DEP." });
  }

  try {
    const layout = buildSamplePoints(originLat, originLng, { halfM, size });
    let samples = [];
    try {
      samples = await fetchSamples(layout.points, fetchImpl);
    } catch {
      samples = await fetchSamples(layout.points, fetchImpl);
    }
    const byId = new Map(samples.map((sample) => [Number(sample.locationId), parseSampleValue(sample.value)]));
    const absolute = layout.points.map((_, index) => (byId.has(index) ? byId.get(index) : parseSampleValue(samples[index]?.value)));
    const valid = absolute.filter((value) => value != null);
    if (!valid.length) {
      return emptyTerrain({ reason: "USGS 3DEP no devolvió elevación para este sitio." });
    }

    const centerIndex = Math.floor(layout.points.length / 2);
    const originElevationM = absolute[centerIndex] ?? valid[0];
    const filled = absolute.map((value, index) => {
      if (value != null) return value;
      let best = null;
      let bestDist = Infinity;
      for (let other = 0; other < absolute.length; other += 1) {
        if (absolute[other] == null) continue;
        const dist = Math.abs(other - index);
        if (dist < bestDist) {
          best = absolute[other];
          bestDist = dist;
        }
      }
      return best ?? originElevationM;
    });
    const heights = filled.map((value) => value - originElevationM);
    const coverage = valid.length === absolute.length ? "complete" : "partial";
    const resolutionM = Number(samples[0]?.resolution) || 1;

    return {
      elevationSource: "usgs-3dep",
      elevationLabel: coverage === "complete"
        ? `USGS 3DEP · ${resolutionM} m · NAVD88`
        : `USGS 3DEP parcial · ${resolutionM} m · NAVD88`,
      turfMaterialId: "turf-grass",
      provenance: "estimado",
      status: "available",
      coverage,
      verticalDatum: "NAVD88",
      units: "m",
      originElevationM,
      resolutionM,
      attribution: USGS_3DEP_ATTRIBUTION,
      license: USGS_3DEP_LICENSE,
      reason: coverage === "partial" ? "Algunas celdas USGS no tenían elevación. Esas celdas quedan en el origen local." : "",
      grid: {
        originX: layout.originX,
        originZ: layout.originZ,
        cols: layout.cols,
        rows: layout.rows,
        cellM: layout.cellM,
        halfM,
        heights,
      },
    };
  } catch {
    return emptyTerrain({ reason: "USGS 3DEP no respondió. El terreno permanece plano estimado." });
  }
}
