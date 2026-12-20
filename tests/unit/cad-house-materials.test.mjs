import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createEmptyGeometry, normalizeGeometry, computeTakeoffs } from "../../src/lib/cad-geometry.js";
import { addOpening as addOpeningRaw, createBuilding, listBuildings, buildingWalls, buildingRoofModel } from "../../src/lib/cad-building.js";
import {
  OPENING_STYLES,
  PAINT_COLORS,
  ROOF_MATERIALS,
  SIDING_TYPES,
  colorFromWord,
  normalizeFinish,
  normalizeTrim,
  patternImage,
  pitchFactor,
  sidingType,
} from "../../src/lib/cad-house-materials.js";
import { houseMaterialTakeoffLines, openingCounts, roofTakeoff, sidingTakeoff } from "../../src/lib/cad-house-takeoff.js";
import { buildingElevation } from "../../src/lib/cad-house-elevation.js";
import { buildExtrusionMeshes } from "../../src/lib/cad-geometry-3d.js";
import { parseCadIntent } from "../../src/lib/cad-assist-intent.js";
import { applyCadActions } from "../../src/lib/cad-assist-apply.js";
import { buildEstimateServicesFromTakeoffs, assertNoGeometryInItems } from "../../src/lib/cad-takeoff-to-estimate.js";
import { latLngToPlan, planToLatLng, footprintToPlanPoints, parseOverpassBuildings } from "../../src/lib/cad-footprint.js";
import { fetchFootprints } from "../../src/lib/cad-site-osm.js";

const addOpening = (b, input) => addOpeningRaw(b, input).building;
const house = (extra = {}) => createBuilding({ x: 0, y: 0, widthIn: 480, heightIn: 360, ...extra });
const withHouse = (building) => {
  const geometry = createEmptyGeometry();
  geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(building);
  return geometry;
};

describe("house materials catalog", () => {
  it("ships the required variety", () => {
    assert.ok(SIDING_TYPES.length >= 9);
    assert.ok(PAINT_COLORS.length >= 10);
    assert.ok(ROOF_MATERIALS.length >= 5);
    const ids = Object.keys(OPENING_STYLES);
    for (const id of ["entry-panel", "entry-glass", "entry-double", "french", "sliding", "garage-single", "garage-double", "garage-16x7", "single-hung", "double-hung", "casement", "picture", "bay", "arched"]) {
      assert.ok(ids.includes(id), id);
    }
  });

  it("normalizes unknown values safely", () => {
    assert.equal(sidingType("nope").id, SIDING_TYPES[0].id);
    assert.match(normalizeFinish({ type: "nope", color: "zzz" }).color, /^#[0-9a-f]{6}$/i);
    assert.ok(pitchFactor(12) > pitchFactor(4));
    assert.equal(colorFromWord("azul").startsWith("#"), true);
    const trim = normalizeTrim({ color: "#112233", widthIn: 5, fasciaIn: 9, soffitColor: "#abcdef" });
    assert.equal(trim.color, "#112233");
    assert.equal(trim.widthIn, 5);
    assert.equal(normalizeTrim({ widthIn: 99 }).widthIn, 12);
    for (const id of ["brick", "stone", "vinyl-lap", "asphalt-shingle"]) {
      const image = patternImage(id, "#a4452f", 32);
      assert.equal(image.data.length, 32 * 32 * 4);
      assert.ok(image.tileW > 16 && image.tileH > 16);
    }
  });

  it("persists siding, roof and opening looks through normalize/save/reopen", () => {
    let b = house({ siding: { type: "board-batten", color: "#4f7396" }, roofMaterial: "metal", roofColor: "#2b2b2d", roofPitch: 8, roofOverhangIn: 18 });
    b = addOpening(b, { kind: "door", style: "french", wall: 0, color: "#a52a2a" });
    b = addOpening(b, { kind: "window", style: "bay", wall: 1 });
    const geometry = normalizeGeometry(JSON.parse(JSON.stringify(withHouse(b))));
    const [saved] = listBuildings(geometry);
    assert.equal(saved.siding.type, "board-batten");
    assert.equal(saved.siding.color, "#4f7396");
    assert.equal(saved.roofMaterial, "metal");
    assert.equal(saved.roofPitch, 8);
    assert.equal(saved.openings.find((o) => o.style === "french")?.color, "#a52a2a");
    assert.ok(saved.openings.some((o) => o.style === "bay"));
  });
});

describe("house takeoff", () => {
  it("computes siding with openings subtracted and waste added", () => {
    const plain = house();
    const opened = addOpening(plain, { kind: "window", style: "picture", wall: 0 });
    const a = sidingTakeoff(plain).reduce((s, g) => s + g.withWasteSqFt, 0);
    const b = sidingTakeoff(opened).reduce((s, g) => s + g.withWasteSqFt, 0);
    assert.ok(a > 0 && b > 0 && b < a);
    assert.ok(sidingTakeoff(plain).every((g) => g.withWasteSqFt >= g.netSqFt));
  });

  it("computes roofing squares that grow with pitch", () => {
    const low = roofTakeoff(house({ roofType: "gable", roofPitch: 4 }));
    const steep = roofTakeoff(house({ roofType: "gable", roofPitch: 12 }));
    assert.ok(low.squares > 0);
    assert.ok(steep.squares > low.squares);
  });

  it("counts openings by type", () => {
    let b = house();
    b = addOpening(b, { kind: "window", style: "casement", wall: 0 });
    b = addOpening(b, { kind: "window", style: "casement", wall: 1 });
    b = addOpening(b, { kind: "door", style: "entry-panel", wall: 2 });
    const counts = openingCounts(b);
    assert.equal(counts.find((c) => /casement|batiente/i.test(c.label + c.style))?.count ?? counts.filter((c) => c.kind === "window").reduce((s, c) => s + c.count, 0), 2);
    assert.equal(counts.filter((c) => c.kind === "door").reduce((s, c) => s + c.count, 0), 1);
  });

  it("is info-only by default and reaches the estimate only when opted in, without geometry", () => {
    let b = addOpening(house(), { kind: "window", style: "picture", wall: 0 });
    const infoOnly = houseMaterialTakeoffLines(b);
    assert.ok(infoOnly.length >= 3);
    assert.ok(infoOnly.every((line) => line.info === true && !line.service));
    assert.equal(buildEstimateServicesFromTakeoffs(withHouse(b)).some((item) => /siding|techo/i.test(item.name)), false);

    b = { ...b, estimateHouse: true };
    const services = buildEstimateServicesFromTakeoffs(withHouse(b));
    assert.ok(services.some((item) => /siding/i.test(item.name)));
    assert.ok(services.some((item) => /techo/i.test(item.name)));
    assertNoGeometryInItems(services);
    for (const item of services) assert.equal("points" in item, false);
  });

  it("shows house lines in the geometry takeoffs", () => {
    const lines = computeTakeoffs(withHouse(house()));
    assert.ok(lines.some((line) => line.houseKind === "siding"));
  });
});

describe("house render models", () => {
  it("builds an elevation with roof, walls and openings", () => {
    let b = addOpening(house({ roofType: "gable" }), { kind: "door", style: "entry-panel", wall: 0 });
    b = addOpening(b, { kind: "window", style: "double-hung", wall: 0 });
    const elevation = buildingElevation(b, 0);
    assert.ok(elevation);
    assert.ok(elevation.openings.length >= 2);
  });

  it("builds roof geometry and 3D meshes per wall", () => {
    const b = addOpening(house({ roofType: "hip", roofPitch: 6 }), { kind: "window", style: "arched", wall: 0 });
    assert.ok(buildingRoofModel(b, 1));
    const meshes = buildExtrusionMeshes(withHouse(b));
    assert.ok(meshes.length >= buildingWalls(b).length);
  });
});

describe("AI assist for house finishes", () => {
  it("parses and applies the sample sentence", () => {
    const { actions } = parseCadIntent("casa con siding azul, techo negro, puerta roja, 6 ventanas", {});
    const style = actions.find((a) => a.type === "style_house");
    assert.ok(style);
    assert.equal(style.windowCount, 6);
    const result = applyCadActions(createEmptyGeometry(), actions, {});
    const [b] = listBuildings(result.geometry);
    assert.ok(b);
    assert.equal(b.openings.filter((o) => o.kind === "window").length, 6);
    assert.ok(b.openings.some((o) => o.kind === "door" && o.color));
    assert.notEqual(b.roofColor, undefined);
  });
});

describe("site footprint math", () => {
  const site = { lat: 42.0138, lng: -88.1747, zoom: 19, x: 0, y: 0, widthIn: 4000, heightIn: 4000 };

  it("round-trips lat/lng through the plan", () => {
    const p = latLngToPlan(site, 42.0139, -88.1746);
    const back = planToLatLng(site, p);
    assert.ok(Math.abs(back.lat - 42.0139) < 1e-7);
    assert.ok(Math.abs(back.lng + 88.1746) < 1e-7);
    const center = latLngToPlan(site, site.lat, site.lng);
    assert.ok(Math.abs(center.x - 2000) < 1e-6 && Math.abs(center.y - 2000) < 1e-6);
  });

  it("scales a ~20 m x 12 m footprint to feet and keeps it rectangular", () => {
    const dLat = 12 / 111320;
    const dLng = 20 / (111320 * Math.cos((site.lat * Math.PI) / 180));
    const ring = [
      { lat: site.lat, lng: site.lng },
      { lat: site.lat, lng: site.lng + dLng },
      { lat: site.lat + dLat, lng: site.lng + dLng },
      { lat: site.lat + dLat, lng: site.lng },
    ];
    const pts = footprintToPlanPoints(site, ring);
    assert.equal(pts.length, 4);
    const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
    const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
    assert.ok(Math.abs(w / 39.3701 - 20) < 0.2, `w=${w}`);
    assert.ok(Math.abs(h / 39.3701 - 12) < 0.2, `h=${h}`);
  });

  it("parses Overpass buildings and ranks the one containing the point first", () => {
    const sq = (lat, lng, d) => [
      { lat, lon: lng },
      { lat, lon: lng + d },
      { lat: lat + d, lon: lng + d },
      { lat: lat + d, lon: lng },
      { lat, lon: lng },
    ];
    const payload = {
      elements: [
        { type: "way", id: 2, tags: { building: "shed" }, geometry: sq(42.0141, -88.1742, 0.00005) },
        { type: "way", id: 1, tags: { building: "house", "building:levels": "2" }, geometry: sq(42.01375, -88.17475, 0.0001) },
      ],
    };
    const list = parseOverpassBuildings(payload, { lat: 42.0138, lng: -88.1747 });
    assert.equal(list[0].id, "way/1");
    assert.equal(list[0].contains, true);
    assert.equal(list[0].stories, 2);
  });

  it("falls back across Overpass mirrors and reports failure honestly", async () => {
    const ok = JSON.stringify({ elements: [] });
    let calls = 0;
    const fetchImpl = async (url) => {
      calls += 1;
      if (String(url).includes("bad")) return new Response("busy", { status: 502 });
      return new Response(ok, { status: 200 });
    };
    const good = await fetchFootprints(42, -88, { endpoints: ["https://bad.example/x", "https://good.example/x"], fetchImpl });
    assert.equal(good.ok, true);
    const none = await fetchFootprints(42, -88, { endpoints: ["https://bad.example/x"], fetchImpl: async () => new Response("x", { status: 502 }) });
    assert.equal(none.ok, false);
    assert.equal(none.code, "unavailable");
    assert.ok(calls >= 2);
  });
});
