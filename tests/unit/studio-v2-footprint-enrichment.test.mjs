import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { enrichFootprint, footprintsMatch, neighborRecords } from "../../src/lib/studio-v2/geo/footprint-enrichment.js";
import { collectStudioFootprints } from "../../src/lib/studio-v2/geo/studio-footprints.js";
import { collectFootprints, quadkeyFromLatLng, resetFootprintSourceCache } from "../../src/lib/cad-footprint-sources.js";
import { overpassQuery } from "../../src/lib/cad-site-osm.js";

const lat = 42.0138;
const lng = -88.1747;

function squareAround(centerLat, centerLng, halfM) {
  const dLat = halfM / 111320;
  const dLng = halfM / (111320 * Math.cos((centerLat * Math.PI) / 180));
  return [
    { lat: centerLat - dLat, lng: centerLng - dLng },
    { lat: centerLat - dLat, lng: centerLng + dLng },
    { lat: centerLat + dLat, lng: centerLng + dLng },
    { lat: centerLat + dLat, lng: centerLng - dLng },
  ];
}

test("V1 Overpass query keeps the original 3 second timeout", () => {
  assert.match(overpassQuery(lat, lng), /\[timeout:3\]/);
  assert.match(overpassQuery(lat, lng, 60, 12), /\[timeout:12\]/);
});

test("compatible missing height is filled and conflicting height is not overwritten", () => {
  const winner = {
    id: "way/1",
    ring: squareAround(lat, lng, 8),
    areaSqFt: 2200,
    geometrySource: "openstreetmap",
    heightFt: undefined,
    sourceAttributes: { building: "house", geometrySource: "openstreetmap" },
  };
  const county = {
    id: "cook-1",
    ring: squareAround(lat, lng, 8.2),
    areaSqFt: 2250,
    geometrySource: "county",
    heightFt: 16.4,
    footprintAttribution: "Cook County Building Footprints 2022",
  };
  const filled = enrichFootprint(winner, [county]);
  assert.equal(filled.heightFt, 16.4);
  assert.equal(filled.enrichment.find((item) => item.field === "heightFt").applied, true);
  assert.equal(filled.geometrySource, "openstreetmap");

  const conflicted = enrichFootprint({ ...winner, heightFt: 14 }, [{ ...county, heightFt: 28 }]);
  assert.equal(conflicted.heightFt, 14);
  assert.equal(conflicted.enrichment.find((item) => item.field === "heightFt").conflict, true);
  assert.equal(conflicted.enrichment.find((item) => item.field === "heightFt").applied, false);
});

test("neighbor records keep distant buildings as context", () => {
  const neighbors = neighborRecords(
    [
      { id: "primary", distanceM: 0, areaSqFt: 1400, geometrySource: "usa-structures" },
      { id: "far", distanceM: 47, areaSqFt: 7214, geometrySource: "usa-structures", primaryOccupancy: "Commercial" },
    ],
    new Set(["primary"]),
  );
  assert.equal(neighbors.length, 1);
  assert.equal(neighbors[0].id, "far");
  assert.equal(neighbors[0].distanceM, 47);
});

test("Studio enrichment does not change V1 first-match footprint selection", async () => {
  resetFootprintSourceCache();
  const osm = {
    id: "way/1007",
    ring: squareAround(lat, lng, 8),
    contains: true,
    distanceM: 0,
    buildingType: "house",
    areaSqFt: 2200,
    address: "1007 S Park Blvd",
    tags: { building: "house" },
  };
  const v1 = await collectFootprints(lat, lng, {
    address: "1007 S Park Blvd, Streamwood IL",
    loadOsm: async () => ({ ok: true, endpoint: "overpass.test", candidates: [osm] }),
    fetchImpl: async () => {
      throw new Error("V1 must stop after the OpenStreetMap match");
    },
  });
  assert.equal(v1.geometrySource, "openstreetmap");
  assert.equal(v1.candidates[0].id, "way/1007");

  const studio = await collectStudioFootprints(lat, lng, {
    address: "1007 S Park Blvd, Streamwood IL",
    loadOsm: async () => ({ ok: true, endpoint: "overpass.test", candidates: [osm] }),
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes("usa-structures") || href.includes("USA_Structures")) {
        if (href.includes("returnIdsOnly=true")) {
          return new Response(JSON.stringify({ objectIds: [9] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify({
          features: [{
            attributes: { UUID: "usa-9", OCC_CLS: "Residential", PRIM_OCC: "Single Family Dwelling", HEIGHT: 18, SQFEET: 2210 },
            geometry: { rings: [[...squareAround(lat, lng, 8).map((p) => [p.lng, p.lat]), [squareAround(lat, lng, 8)[0].lng, squareAround(lat, lng, 8)[0].lat]]] },
          }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (href.includes("dataset-links") || href.includes("microsoft") || href.includes("bfppub")) {
        return new Response("Location,QuadKey,Url,Size\n", { status: 200 });
      }
      if (href.includes("cookcounty")) {
        if (href.includes("returnIdsOnly=true")) {
          return new Response(JSON.stringify({ objectIds: [3] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        if (!href.includes("returnIdsOnly=true")) {
          assert.match(href, /Ground_Z/);
          assert.match(href, /Max_Point/);
        }
        return new Response(JSON.stringify({
          features: [{
            attributes: { OBJECTID: 3, GlobalID: "{cook}", Area_SQFT: 2210, Height: 18.2, Ground_Z: 795.1, Max_Point: 813.3, Year: "2022" },
            geometry: { rings: [[...squareAround(lat, lng, 8).map((p) => [p.lng, p.lat]), [squareAround(lat, lng, 8)[0].lng, squareAround(lat, lng, 8)[0].lat]]] },
          }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error(`unexpected ${href}`);
    },
  });
  assert.equal(studio.geometrySource, "openstreetmap");
  assert.equal(studio.candidates[0].id, "way/1007");
  assert.equal(studio.candidates[0].sourceAttributes.building, "house");
  assert.ok(studio.attempts.some((item) => item.source === "usa-structures"));
  assert.ok(studio.attempts.some((item) => item.source === "county"));
  assert.equal(studio.candidates[0].heightFt, 18);
});

test("Studio Microsoft streaming keeps nearby coverage from a large tile", async () => {
  resetFootprintSourceCache();
  const key = quadkeyFromLatLng(lat, lng);
  const feature = {
    type: "Feature",
    properties: { height: 6.2, confidence: 0.99 },
    geometry: {
      type: "Polygon",
      coordinates: [[
        [lng - 0.00008, lat - 0.00006],
        [lng + 0.00008, lat - 0.00006],
        [lng + 0.00008, lat + 0.00006],
        [lng - 0.00008, lat + 0.00006],
        [lng - 0.00008, lat - 0.00006],
      ]],
    },
  };
  const far = {
    ...feature,
    properties: { id: "ms-far", latitude: lat + 0.02, longitude: lng, height: 6.2 },
    geometry: {
      type: "Polygon",
      coordinates: [[
        [lng - 0.00008, lat + 0.01994],
        [lng + 0.00008, lat + 0.01994],
        [lng + 0.00008, lat + 0.02006],
        [lng - 0.00008, lat + 0.02006],
        [lng - 0.00008, lat + 0.01994],
      ]],
    },
  };
  const gz = gzipSync(`${JSON.stringify(feature)}\n${JSON.stringify(far)}\n`);
  const studio = await collectStudioFootprints(lat, lng, {
    loadOsm: async () => ({ ok: false, code: "unavailable", tried: [{ endpoint: "https://overpass.example/interpreter", status: "html" }] }),
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes("USA_Structures") || href.includes("usa-structures")) {
        if (href.includes("returnIdsOnly=true")) {
          return new Response(JSON.stringify({ objectIds: [] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify({ features: [] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (href.includes("dataset-links")) {
        return new Response(`Location,QuadKey,Url,Size\nUS,${key},https://bfppub.blob.core.windows.net/tile.csv.gz,18.4MB\n`, { status: 200 });
      }
      if (href.includes("tile.csv.gz")) {
        return new Response(gz, { status: 200, headers: { "content-type": "application/gzip" } });
      }
      if (href.includes("cookcounty")) {
        if (href.includes("returnIdsOnly=true")) {
          return new Response(JSON.stringify({ objectIds: [] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify({ features: [] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error(`unexpected ${href}`);
    },
  });
  assert.equal(studio.geometrySource, "microsoft");
  assert.ok(studio.candidates[0].id);
  assert.equal(studio.candidates.some((item) => item.geometrySource === "microsoft"), true);
  assert.equal(studio.attempts.find((item) => item.source === "openstreetmap").detail.includes("html"), true);
  assert.equal(studio.attempts.find((item) => item.source === "microsoft").detail.includes("streamed_large_tile"), true);
});

test("footprintsMatch rejects distant rings", () => {
  assert.equal(
    footprintsMatch(
      { ring: squareAround(lat, lng, 8), areaSqFt: 2000 },
      { ring: squareAround(lat + 0.001, lng, 8), areaSqFt: 2000 },
    ),
    false,
  );
});
