import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { collectFootprints, countyAdapterForPoint, quadkeyFromLatLng, resetFootprintSourceCache, usaStructuresCovers } from "../../src/lib/cad-footprint-sources.js";

const lat = 42.0138;
const lng = -88.1747;
const address = "1007 S Park Blvd, Streamwood IL";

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

function shift(centerLat, centerLng, northM, eastM) {
  return {
    lat: centerLat + northM / 111320,
    lng: centerLng + eastM / (111320 * Math.cos((centerLat * Math.PI) / 180)),
  };
}

function esriRing(ring) {
  const closed = [...ring, ring[0]];
  return closed.map((point) => [point.lng, point.lat]);
}

function jsonResponse(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function houseCandidate() {
  return {
    id: "way/1007",
    ring: squareAround(lat, lng, 8),
    contains: true,
    distanceM: 0,
    buildingType: "house",
    areaSqFt: 2200,
    address: "1007 S Park Blvd",
  };
}

describe("footprint source order", () => {
  it("keeps OpenStreetMap when it already matches the property", async () => {
    resetFootprintSourceCache();
    const calls = [];
    const result = await collectFootprints(lat, lng, {
      address,
      loadOsm: async () => ({ ok: true, endpoint: "overpass.test", candidates: [houseCandidate()] }),
      fetchImpl: async (url) => {
        calls.push(String(url));
        throw new Error("later source");
      },
    });
    assert.equal(calls.length, 0);
    assert.equal(result.geometrySource, "openstreetmap");
    assert.equal(result.license, "ODbL 1.0");
    assert.equal(result.comparison, undefined);
    assert.deepEqual(result.candidates.map((item) => item.id), ["way/1007"]);
    assert.ok(result.candidates.every((item) => item.geometrySource === "openstreetmap"));
    assert.equal(result.candidates[0].sourceAttributes.geometrySource, "openstreetmap");
    assert.equal(Array.isArray(result.attempts), true);
  });

  it("keeps an unaddressed OpenStreetMap footprint and reports a county area that differs by more than 20 percent", async () => {
    resetFootprintSourceCache();
    const osm = { ...houseCandidate(), id: "way/1475265871", address: "", areaSqFt: 1037 };
    const countyRing = esriRing(squareAround(lat, lng, 9));
    const result = await collectFootprints(lat, lng, {
      address,
      loadOsm: async () => ({ ok: true, endpoint: "overpass.test", candidates: [osm] }),
      fetchImpl: async (url) => {
        const href = String(url);
        assert.equal(href.includes("services2.arcgis.com"), false);
        assert.equal(href.includes("cookcounty"), true);
        if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [371976] });
        return jsonResponse({
          features: [
            {
              attributes: { OBJECTID: 371976, GlobalID: "{cook}", Area_SQFT: 1488, Height: 15.1 },
              geometry: { rings: [countyRing] },
            },
          ],
        });
      },
    });
    assert.equal(result.geometrySource, "openstreetmap");
    assert.deepEqual(result.candidates.map((item) => item.id), ["way/1475265871"]);
    assert.equal(result.candidates[0].areaSqFt, 1037);
    assert.equal(result.comparison.geometrySource, "county");
    assert.equal(result.comparison.label, "Cook County Building Footprints 2022");
    assert.equal(result.comparison.areaSqFt, 1488);
    assert.equal(result.comparison.heightFt, 15.1);
    assert.equal(result.comparison.disagreement, true);
    assert.equal(result.attempts.some((item) => item.source === "usa-structures"), false);
  });

  it("reports a county measurement that agrees within 20 percent without replacing OpenStreetMap", async () => {
    resetFootprintSourceCache();
    const osm = { ...houseCandidate(), id: "way/same-place", address: "", areaSqFt: 1000 };
    const result = await collectFootprints(lat, lng, {
      address,
      loadOsm: async () => ({ ok: true, candidates: [osm] }),
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [1] });
        return jsonResponse({
          features: [
            {
              attributes: { OBJECTID: 1, Area_SQFT: 1100, Height: 12 },
              geometry: { rings: [esriRing(squareAround(lat, lng, 8))] },
            },
          ],
        });
      },
    });
    assert.equal(result.geometrySource, "openstreetmap");
    assert.equal(result.candidates[0].id, "way/same-place");
    assert.equal(result.candidates[0].areaSqFt, 1000);
    assert.equal(result.comparison.areaSqFt, 1100);
    assert.equal(result.comparison.disagreement, false);
  });

  it("uses USA Structures for the main house and a flagged outbuilding, and leaves the neighbor out", async () => {
    resetFootprintSourceCache();
    const calls = [];
    const garageAt = shift(lat, lng, -12, 0);
    const otherAt = shift(lat, lng, 16, 0);
    const neighborAt = shift(lat, lng, 40, 0);
    const features = [
      {
        attributes: { UUID: "house-1007", PROP_ADDR: "1007 SOUTH PARK BOULEVARD", PRIM_OCC: "Single Family Dwelling", OUTBLDG: null, SQFEET: 1356, HEIGHT: null },
        geometry: { rings: [esriRing(squareAround(lat, lng, 8))] },
      },
      {
        attributes: { UUID: "also-1007", PROP_ADDR: "1007 SOUTH PARK BOULEVARD", PRIM_OCC: "Single Family Dwelling", OUTBLDG: null, SQFEET: 593, HEIGHT: null },
        geometry: { rings: [esriRing(squareAround(otherAt.lat, otherAt.lng, 4))] },
      },
      {
        attributes: { UUID: "garage-1007", PROP_ADDR: "1007 SOUTH PARK BOULEVARD", PRIM_OCC: "Garage", OUTBLDG: "Yes", SQFEET: 420, HEIGHT: null },
        geometry: { rings: [esriRing(squareAround(garageAt.lat, garageAt.lng, 3))] },
      },
      {
        attributes: { UUID: "house-1008", PROP_ADDR: "1008 SOUTH PARK BOULEVARD", PRIM_OCC: "Single Family Dwelling", OUTBLDG: null, SQFEET: 1800, HEIGHT: null },
        geometry: { rings: [esriRing(squareAround(neighborAt.lat, neighborAt.lng, 8))] },
      },
    ];
    const result = await collectFootprints(lat, lng, {
      address,
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        calls.push(href);
        assert.equal(/google|photorealistic|3dtiles/i.test(href), false);
        if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [1, 2, 3, 4] });
        return jsonResponse({ features });
      },
    });
    assert.equal(result.geometrySource, "usa-structures");
    assert.equal(result.license, "CC BY 4.0");
    assert.equal(result.attribution.includes("FEMA"), true);
    assert.equal(result.attribution.includes("Cook"), false);
    assert.deepEqual(result.attempts.map((item) => `${item.source}:${item.outcome}`), ["openstreetmap:no_match", "usa-structures:match"]);
    assert.deepEqual(result.candidates.map((item) => item.id).sort(), ["garage-1007", "house-1007"]);
    assert.equal(result.candidates.find((item) => item.id === "garage-1007").buildingType, "garage");
    assert.equal(calls.some((href) => href.includes("dataset-links")), false);
    assert.equal(calls.some((href) => href.includes("cookcounty")), false);
  });

  it("uses a small Microsoft tile only after USA Structures has no valid match", async () => {
    resetFootprintSourceCache();
    const key = quadkeyFromLatLng(lat, lng);
    const ring = esriRing(squareAround(lat, lng, 8));
    const line = JSON.stringify({
      type: "Feature",
      properties: { height: 5 },
      geometry: { type: "Polygon", coordinates: [ring] },
    });
    const calls = [];
    const result = await collectFootprints(lat, lng, {
      address,
      microsoftIndexUrl: "https://tiles.example/index.csv",
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        calls.push(href);
        if (href.includes("USA_Structures")) {
          if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [] });
          return jsonResponse({ features: [] });
        }
        if (href.endsWith("/index.csv")) {
          return new Response(`Location,QuadKey,Url,Size\nUnitedStates,${key},https://bfppub.z5.web.core.windows.net/tile.csv.gz,2KB\n`);
        }
        assert.equal(href, "https://bfppub.blob.core.windows.net/$web/tile.csv.gz");
        return new Response(gzipSync(Buffer.from(`${line}\n`)));
      },
    });
    assert.equal(result.geometrySource, "microsoft");
    assert.equal(result.license, "CDLA-Permissive 2.0");
    assert.equal(result.candidates.length, 1);
    assert.equal(result.candidates[0].contains, true);
    assert.ok(result.candidates[0].heightFt > 16 && result.candidates[0].heightFt < 17);
    assert.equal(calls.some((href) => href.includes("cookcounty")), false);
    assert.equal(calls.some((href) => /google/i.test(href)), false);
  });

  it("skips an oversized Microsoft tile and uses Cook County only inside that county", async () => {
    resetFootprintSourceCache();
    const key = quadkeyFromLatLng(lat, lng);
    const calls = [];
    const result = await collectFootprints(lat, lng, {
      address,
      microsoftIndexUrl: "https://tiles.example/cook-index.csv",
      loadOsm: async () => ({ ok: false, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        calls.push(href);
        assert.equal(href.includes("huge.csv.gz"), false);
        if (href.includes("USA_Structures")) return jsonResponse({ objectIds: [] });
        if (href.endsWith("/cook-index.csv")) {
          return new Response(`Location,QuadKey,Url,Size\nUnitedStates,${key},https://tiles.example/huge.csv.gz,77.3MB\n`);
        }
        if (href.includes("buildingFootprint_2022") && href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [9] });
        if (href.includes("buildingFootprint_2022")) {
          return jsonResponse({
            features: [
              {
                attributes: { GlobalID: "cook-1", Area_SQFT: 1800, Height: 18 },
                geometry: { rings: [esriRing(squareAround(lat, lng, 8))] },
              },
            ],
          });
        }
        throw new Error(href);
      },
    });
    assert.equal(result.geometrySource, "county");
    assert.equal(result.license, "Cook County open data, as-is");
    assert.equal(result.attribution, "Cook County Building Footprints 2022");
    assert.equal(result.attempts.some((item) => item.source === "microsoft" && item.outcome === "unavailable" && item.detail === "tile_over_budget"), true);
    assert.equal(result.attempts.at(-1).outcome, "match");
    assert.equal(result.candidates[0].id, "cook-1");
    assert.equal(result.candidates[0].heightFt, 18);
    assert.equal(countyAdapterForPoint(40.2, -89), null);

    resetFootprintSourceCache();
    const outside = await collectFootprints(40.2, -89, {
      address: "1 Main St",
      microsoftIndexUrl: "https://tiles.example/empty-index.csv",
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        assert.equal(href.includes("cookcounty"), false);
        assert.equal(/google/i.test(href), false);
        if (href.includes("USA_Structures")) return jsonResponse({ objectIds: [] });
        return new Response("Location,QuadKey,Url,Size\n");
      },
    });
    assert.deepEqual(outside.candidates, []);
    assert.equal(outside.geometrySource, "");
    assert.equal(outside.attempts.at(-1).outcome, "no_coverage");
  });
});

describe("national footprint coverage", () => {
  it("covers every state region the national services publish, and skips places outside them", () => {
    assert.equal(usaStructuresCovers(42.0138, -88.1747), true);
    assert.equal(usaStructuresCovers(30.2672, -97.7431), true);
    assert.equal(usaStructuresCovers(21.3069, -157.8583), true);
    assert.equal(usaStructuresCovers(61.2181, -149.9003), true);
    assert.equal(usaStructuresCovers(18.4655, -66.1057), true);
    assert.equal(usaStructuresCovers(48.8566, 2.3522), false);
    assert.equal(countyAdapterForPoint(30.2672, -97.7431), null);
  });

  it("stops at USA Structures for an urban New York address and leaves the neighbor out", async () => {
    resetFootprintSourceCache();
    const point = { lat: 40.7282, lng: -73.9901 };
    const neighbor = shift(point.lat, point.lng, 40, 0);
    const garage = shift(point.lat, point.lng, -12, 0);
    const calls = [];
    const result = await collectFootprints(point.lat, point.lng, {
      address: "210 E 10th St, New York, NY",
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        calls.push(href);
        if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [1, 2, 3] });
        return jsonResponse({
          features: [
            { attributes: { UUID: "ny-house", PROP_ADDR: "210 E 10TH ST", PRIM_OCC: "Single Family Dwelling", SQFEET: 2400 }, geometry: { rings: [esriRing(squareAround(point.lat, point.lng, 7))] } },
            { attributes: { UUID: "ny-neighbor", PROP_ADDR: "212 E 10TH ST", PRIM_OCC: "Single Family Dwelling", SQFEET: 2200 }, geometry: { rings: [esriRing(squareAround(neighbor.lat, neighbor.lng, 7))] } },
            { attributes: { UUID: "ny-garage", PROP_ADDR: "210 E 10TH ST", PRIM_OCC: "Garage", OUTBLDG: "Yes", SQFEET: 400 }, geometry: { rings: [esriRing(squareAround(garage.lat, garage.lng, 3))] } },
          ],
        });
      },
    });
    assert.deepEqual(result.candidates.map((item) => item.id).sort(), ["ny-garage", "ny-house"]);
    assert.deepEqual(result.attempts.map((item) => item.outcome), ["no_match", "match"]);
    assert.equal(calls.some((href) => href.includes("dataset-links") || href.includes("cookcounty")), false);
  });

  it("uses Microsoft for a rural Montana property after the earlier sources have no building", async () => {
    resetFootprintSourceCache();
    const point = { lat: 46.358, lng: -105.534 };
    const key = quadkeyFromLatLng(point.lat, point.lng);
    const line = JSON.stringify({
      type: "Feature",
      properties: { height: 4 },
      geometry: { type: "Polygon", coordinates: [esriRing(squareAround(point.lat, point.lng, 8))] },
    });
    const result = await collectFootprints(point.lat, point.lng, {
      address: "12 Prairie Rd, Terry, MT",
      microsoftIndexUrl: "https://tiles.example/montana.csv",
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes("USA_Structures")) return jsonResponse({ objectIds: [] });
        if (href.endsWith("/montana.csv")) return new Response(`Location,QuadKey,Url,Size\nUnitedStates,${key},https://tiles.example/montana-tile.csv.gz,4KB\n`);
        return new Response(gzipSync(Buffer.from(`${line}\n`)));
      },
    });
    assert.equal(result.geometrySource, "microsoft");
    assert.equal(result.license, "CDLA-Permissive 2.0");
    assert.deepEqual(result.attempts.map((item) => `${item.source}:${item.outcome}`), ["openstreetmap:no_match", "usa-structures:no_match", "microsoft:match"]);
    assert.equal(result.attribution.includes("Cook"), false);
  });

  it("keeps a house, garage, and shed in Colorado and drops the other house", async () => {
    resetFootprintSourceCache();
    const point = { lat: 38.8339, lng: -104.8214 };
    const garage = shift(point.lat, point.lng, -10, 8);
    const shed = shift(point.lat, point.lng, -8, -10);
    const other = shift(point.lat, point.lng, 45, 0);
    const result = await collectFootprints(point.lat, point.lng, {
      address: "500 Pine St, Colorado Springs, CO",
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [1, 2, 3, 4] });
        return jsonResponse({
          features: [
            { attributes: { UUID: "co-house", PROP_ADDR: "500 PINE ST", PRIM_OCC: "Single Family Dwelling", SQFEET: 2100 }, geometry: { rings: [esriRing(squareAround(point.lat, point.lng, 8))] } },
            { attributes: { UUID: "co-garage", PROP_ADDR: "500 PINE ST", PRIM_OCC: "Garage", SQFEET: 480 }, geometry: { rings: [esriRing(squareAround(garage.lat, garage.lng, 3))] } },
            { attributes: { UUID: "co-shed", PROP_ADDR: "500 PINE ST", PRIM_OCC: "Shed", SQFEET: 200 }, geometry: { rings: [esriRing(squareAround(shed.lat, shed.lng, 3))] } },
            { attributes: { UUID: "co-other", PROP_ADDR: "510 PINE ST", PRIM_OCC: "Single Family Dwelling", SQFEET: 1900 }, geometry: { rings: [esriRing(squareAround(other.lat, other.lng, 8))] } },
          ],
        });
      },
    });
    assert.deepEqual(result.candidates.map((item) => item.buildingType).sort(), ["garage", "house", "shed"]);
    assert.equal(result.candidates.some((item) => item.id === "co-other"), false);
    assert.equal(result.attempts.at(-1).source, "usa-structures");
  });

  it("records no coverage separately from an empty match and from a failed request", async () => {
    resetFootprintSourceCache();
    const dallas = await collectFootprints(32.7767, -96.797, {
      address: "1 Empty Lot, Dallas, TX",
      microsoftIndexUrl: "https://tiles.example/dallas.csv",
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        assert.equal(href.includes("cookcounty"), false);
        if (href.includes("USA_Structures")) return jsonResponse({ objectIds: [] });
        return new Response("Location,QuadKey,Url,Size\n");
      },
    });
    assert.deepEqual(dallas.candidates, []);
    assert.deepEqual(dallas.attempts.map((item) => `${item.source}:${item.outcome}`), ["openstreetmap:no_match", "usa-structures:no_match", "microsoft:no_coverage", "county:no_coverage"]);

    resetFootprintSourceCache();
    const calls = [];
    const recovered = await collectFootprints(43.6591, -70.2568, {
      address: "10 Exchange St, Portland, ME",
      loadOsm: async () => {
        throw new Error("osm down");
      },
      fetchImpl: async (url) => {
        calls.push(String(url));
        const href = String(url);
        if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [1] });
        return jsonResponse({
          features: [
            { attributes: { UUID: "me-house", PROP_ADDR: "10 EXCHANGE ST", PRIM_OCC: "Single Family Dwelling", SQFEET: 1600 }, geometry: { rings: [esriRing(squareAround(43.6591, -70.2568, 8))] } },
          ],
        });
      },
    });
    assert.equal(recovered.geometrySource, "usa-structures");
    assert.deepEqual(recovered.attempts.map((item) => item.outcome), ["unavailable", "match"]);
    assert.equal(calls.some((href) => href.includes("dataset-links")), false);

    resetFootprintSourceCache();
    const parisCalls = [];
    const paris = await collectFootprints(48.8566, 2.3522, {
      address: "10 Rue de Rivoli, Paris",
      microsoftIndexUrl: "https://tiles.example/paris.csv",
      loadOsm: async () => ({ ok: true, candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        parisCalls.push(href);
        assert.equal(href.includes("USA_Structures"), false);
        return new Response("Location,QuadKey,Url,Size\n");
      },
    });
    assert.equal(paris.attempts.find((item) => item.source === "usa-structures").outcome, "no_coverage");
    assert.equal(parisCalls.some((href) => href.includes("USA_Structures")), false);
  });

  it("queries Hawaii with the same USA Structures path", async () => {
    resetFootprintSourceCache();
    const point = { lat: 21.3069, lng: -157.8583 };
    const result = await collectFootprints(point.lat, point.lng, {
      address: "100 King St, Honolulu, HI",
      loadOsm: async () => ({ ok: false, code: "unavailable", candidates: [] }),
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes("returnIdsOnly=true")) return jsonResponse({ objectIds: [4] });
        return jsonResponse({
          features: [
            { attributes: { UUID: "hi-house", PROP_ADDR: "100 KING ST", PRIM_OCC: "Single Family Dwelling", SQFEET: 1500 }, geometry: { rings: [esriRing(squareAround(point.lat, point.lng, 8))] } },
          ],
        });
      },
    });
    assert.equal(result.geometrySource, "usa-structures");
    assert.equal(result.candidates[0].address, "100 KING ST");
    assert.deepEqual(result.attempts.map((item) => `${item.source}:${item.outcome}`), ["openstreetmap:unavailable", "usa-structures:match"]);
  });
});
