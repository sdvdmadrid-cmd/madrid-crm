/**
 * Site-local terrain sampling. Heights are meters relative to the site origin elevation.
 * Missing coverage returns 0 so the scene stays on the flat fallback plane.
 */

export function emptyTerrain({ reason = "Terreno no disponible" } = {}) {
  return {
    elevationSource: "flat-estimated",
    elevationLabel: "Terreno estimado plano · sin LiDAR",
    turfMaterialId: "turf-grass",
    provenance: "no-disponible",
    status: "unavailable",
    coverage: "unavailable",
    verticalDatum: "",
    units: "m",
    originElevationM: null,
    resolutionM: null,
    attribution: "",
    license: "",
    reason,
    grid: null,
  };
}

export function sampleTerrainHeight(terrain, x, z) {
  const grid = terrain?.grid;
  if (!grid || !Array.isArray(grid.heights) || grid.cols < 2 || grid.rows < 2) return 0;
  const cell = Number(grid.cellM) || 1;
  const originX = Number(grid.originX) || 0;
  const originZ = Number(grid.originZ) || 0;
  const fx = (Number(x) - originX) / cell;
  const fz = (Number(z) - originZ) / cell;
  if (fx < 0 || fz < 0 || fx > grid.cols - 1 || fz > grid.rows - 1) return 0;
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = Math.min(grid.cols - 1, x0 + 1);
  const z1 = Math.min(grid.rows - 1, z0 + 1);
  const tx = fx - x0;
  const tz = fz - z0;
  const h00 = Number(grid.heights[z0 * grid.cols + x0]);
  const h10 = Number(grid.heights[z0 * grid.cols + x1]);
  const h01 = Number(grid.heights[z1 * grid.cols + x0]);
  const h11 = Number(grid.heights[z1 * grid.cols + x1]);
  if (![h00, h10, h01, h11].every(Number.isFinite)) return 0;
  const a = h00 + (h10 - h00) * tx;
  const b = h01 + (h11 - h01) * tx;
  return a + (b - a) * tz;
}

export function terrainMeshSegments(quality = "interactive") {
  return quality === "presentation" ? 32 : 16;
}
