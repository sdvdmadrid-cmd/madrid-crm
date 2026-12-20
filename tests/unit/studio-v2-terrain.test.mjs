import assert from "node:assert/strict";
import test from "node:test";
import { computeTakeoff } from "../../src/lib/studio-v2/document/takeoff.js";
import { createEmptyDocument, createHardscape, PROVENANCE } from "../../src/lib/studio-v2/document/schema.js";
import { fetchUsgsTerrainGrid, buildSamplePoints } from "../../src/lib/studio-v2/geo/terrain-3dep.js";
import { emptyTerrain, sampleTerrainHeight, terrainMeshSegments } from "../../src/lib/studio-v2/geo/terrain-sample.js";

test("terrain sampler interpolates a local grid and falls back to zero", () => {
  const terrain = {
    grid: {
      originX: -10,
      originZ: -10,
      cols: 2,
      rows: 2,
      cellM: 20,
      heights: [0, 2, 4, 6],
    },
  };
  assert.equal(sampleTerrainHeight(terrain, -10, -10), 0);
  assert.equal(sampleTerrainHeight(terrain, 10, 10), 6);
  assert.equal(sampleTerrainHeight(terrain, 0, 0), 3);
  assert.equal(sampleTerrainHeight(emptyTerrain(), 0, 0), 0);
  assert.equal(terrainMeshSegments("interactive"), 16);
  assert.equal(terrainMeshSegments("presentation"), 32);
});

test("USGS sample points use a local ENU lattice around the site", () => {
  const layout = buildSamplePoints(42.0136141, -88.1747022, { halfM: 10, size: 3 });
  assert.equal(layout.points.length, 9);
  assert.equal(layout.cols, 3);
  const center = layout.points[4];
  assert.ok(Math.abs(center.lat - 42.0136141) < 1e-9);
  assert.ok(Math.abs(center.lng - -88.1747022) < 1e-9);
});

test("USGS terrain stays unavailable when the service returns no samples", async () => {
  const terrain = await fetchUsgsTerrainGrid(42.01, -88.17, {
    fetchImpl: async () => new Response(JSON.stringify({ samples: [] }), { status: 200, headers: { "content-type": "application/json" } }),
  });
  assert.equal(terrain.status, "unavailable");
  assert.equal(terrain.grid, null);
  assert.equal(terrain.elevationSource, "flat-estimated");
});

test("USGS terrain grid stores NAVD88 origin and relative heights", async () => {
  const terrain = await fetchUsgsTerrainGrid(42.01, -88.17, {
    size: 3,
    halfM: 10,
    fetchImpl: async (_url, options) => {
      const body = String(options.body);
      assert.match(body, /4326/);
      const samples = Array.from({ length: 9 }, (_, locationId) => ({
        locationId,
        value: String(240 + locationId),
        resolution: 1,
      }));
      return new Response(JSON.stringify({ samples }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(terrain.status, "available");
  assert.equal(terrain.elevationSource, "usgs-3dep");
  assert.equal(terrain.verticalDatum, "NAVD88");
  assert.equal(terrain.license, "Public Domain");
  assert.equal(terrain.provenance, "estimado");
  assert.equal(terrain.originElevationM, 244);
  assert.equal(terrain.grid.heights[4], 0);
  assert.equal(terrain.coverage, "complete");
});

test("terrain on the document does not change Studio takeoff quantities", () => {
  const patio = createHardscape({
    kind: "patio",
    name: "Patio",
    points: [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 3 },
      { x: 0, z: 3 },
    ],
  });
  const flat = createEmptyDocument();
  flat.hardscapes = [patio];
  const raised = createEmptyDocument({
    terrain: {
      elevationSource: "usgs-3dep",
      status: "available",
      provenance: PROVENANCE.ESTIMATED,
      originElevationM: 242.4,
      grid: { originX: -10, originZ: -10, cols: 2, rows: 2, cellM: 20, heights: [0, 1, 1, 2] },
    },
  });
  raised.hardscapes = [patio];
  assert.deepEqual(computeTakeoff(flat), computeTakeoff(raised));
});
