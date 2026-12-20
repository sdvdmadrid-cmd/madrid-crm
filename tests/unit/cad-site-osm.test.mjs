import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchFootprints, nominatimFootprint } from "../../src/lib/cad-site-osm.js";

const ring = [
  [-88.1748, 42.0135],
  [-88.1746, 42.0135],
  [-88.1746, 42.0137],
  [-88.1748, 42.0137],
  [-88.1748, 42.0135],
];

function nominatimResponse(body) {
  return async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function reverseBody({ category, type, geometry }) {
  return {
    osm_type: "way",
    osm_id: 801821839,
    category,
    type,
    geojson: geometry,
  };
}

describe("Nominatim footprint fallback", () => {
  it("does not turn a non-building polygon into a building", async () => {
    const place = await nominatimFootprint(42.0136, -88.1747, {
      fetchImpl: nominatimResponse(reverseBody({
        category: "place",
        type: "house",
        geometry: { type: "Polygon", coordinates: [ring] },
      })),
    });
    const highway = await nominatimFootprint(42.0136, -88.1747, {
      fetchImpl: nominatimResponse(reverseBody({
        category: "highway",
        type: "tertiary",
        geometry: { type: "Polygon", coordinates: [ring] },
      })),
    });
    assert.equal(place, null);
    assert.equal(highway, null);
  });

  it("accepts a polygon Nominatim identifies as a building", async () => {
    const list = await nominatimFootprint(42.0136, -88.1747, {
      fetchImpl: nominatimResponse(reverseBody({
        category: "building",
        type: "house",
        geometry: { type: "Polygon", coordinates: [ring] },
      })),
    });
    assert.equal(list.length, 1);
    assert.equal(list[0].id, "way/801821839");
    assert.equal(list[0].buildingType, "house");
    assert.equal(list[0].tags.building, "house");
  });

  it("keeps an unidentified building tag only when the category is building", async () => {
    const list = await nominatimFootprint(42.0136, -88.1747, {
      fetchImpl: nominatimResponse(reverseBody({
        category: "building",
        type: "",
        geometry: { type: "Polygon", coordinates: [ring] },
      })),
    });
    assert.equal(list[0].tags.building, "yes");
  });

  it("stays unavailable when Overpass fails and Nominatim returns a non-building", async () => {
    const result = await fetchFootprints(42.0136, -88.1747, {
      endpoints: ["https://overpass.example/interpreter"],
      fetchImpl: async (url) => {
        if (String(url).includes("nominatim")) {
          return new Response(JSON.stringify(reverseBody({
            category: "place",
            type: "house",
            geometry: { type: "Polygon", coordinates: [ring] },
          })), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response("busy", { status: 502 });
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, "unavailable");
  });

  it("rejects an HTML Overpass page and keeps the failed attempt", async () => {
    const result = await fetchFootprints(42.0136, -88.1747, {
      endpoints: ["https://overpass.example/interpreter"],
      fetchImpl: async (url) => {
        if (String(url).includes("nominatim")) {
          return new Response(JSON.stringify(reverseBody({
            category: "place",
            type: "house",
            geometry: { type: "Polygon", coordinates: [ring] },
          })), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response("<html>busy</html>", { status: 200, headers: { "content-type": "text/html" } });
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.tried[0].status, "html");
  });

  it("lets Studio prefer a non-empty Overpass answer over a fast empty mirror", async () => {
    const building = {
      elements: [{
        type: "way",
        id: 1,
        tags: { building: "house" },
        geometry: ring.map(([lon, lat]) => ({ lat, lon })),
      }],
    };
    const result = await fetchFootprints(42.0136, -88.1747, {
      preferNonEmpty: true,
      endpoints: ["https://empty.example/interpreter", "https://full.example/interpreter"],
      fetchImpl: async (url) => {
        if (String(url).includes("empty.example")) {
          return new Response(JSON.stringify({ elements: [] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify(building), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.candidates.length, 1);
    assert.equal(result.endpoint, "full.example");
  });
});
