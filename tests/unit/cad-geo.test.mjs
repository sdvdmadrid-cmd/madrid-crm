import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PX_PER_INCH, computeTakeoffs, createEmptyGeometry, fitWorldToView } from "../../src/lib/cad-geometry.js";
import { SAT_ZOOM, groundSizeInches, metersPerPixel } from "../../src/lib/cad-geo.js";
import { siteLatLngBox } from "../../src/lib/cad-map-sync.js";
import { createBackyardPatio, createHouseFootprint, createHouseFromCorners, createPatioFromWall } from "../../src/lib/cad-hardscape-design.js";
import { parseCadIntent } from "../../src/lib/cad-assist-intent.js";
import { applyCadActions } from "../../src/lib/cad-assist-apply.js";
import { FAKE_ROOF, fakeHouseCorners } from "../../src/lib/cad-fake-earth.js";

describe("cad-geo and building", () => {
  it("builds a lat/lng box around the job", () => {
    const box = siteLatLngBox({ lat: 42.0138, lng: -88.1747, widthIn: 4000, heightIn: 2600 });
    assert.ok(box.north > box.south);
    assert.ok(box.east > box.west);
  });

  it("centers a satellite rectangle in the view", () => {
    const site = { x: 0, y: 0, widthIn: 4000, heightIn: 4000 };
    const view = fitWorldToView(site);
    const unit = PX_PER_INCH;
    const cx = view.pan.x + 2000 * view.zoom * unit;
    const cy = view.pan.y + 2000 * view.zoom * unit;
    assert.ok(Math.abs(cx - 600) < 0.01);
    assert.ok(Math.abs(cy - 400) < 0.01);
    assert.ok(4000 * view.zoom * unit < 1200);
  });

  it("locks satellite scale to latitude and zoom", () => {
    const equator = metersPerPixel(0, SAT_ZOOM);
    const north = metersPerPixel(43.07, SAT_ZOOM);
    assert.ok(equator > north);
    const size = groundSizeInches({ lat: 43.07, zoom: 20, widthPx: 640, heightPx: 640 });
    assert.ok(size.widthIn > 2000);
    assert.equal(size.widthIn, size.heightIn);
  });

  it("places a house footprint with walls and area", () => {
    const pack = createHouseFootprint({ widthIn: 384, heightIn: 288 });
    assert.equal(pack.siteShapes[0].label, "Building");
    assert.equal(pack.walls.length, 4);
    const geometry = createEmptyGeometry();
    const site = geometry.layers.find((layer) => layer.id === "layer-site");
    site.shapes.push(...pack.siteShapes);
    const area = computeTakeoffs(geometry).find((line) => line.unit === "sq_ft");
    assert.equal(area?.qty, 768);
  });

  it("locks a house from four satellite corners", () => {
    const pack = createHouseFromCorners([
      { x: 0, y: 0 },
      { x: 480, y: 0 },
      { x: 480, y: 240 },
      { x: 0, y: 240 },
    ]);
    assert.equal(pack.walls.length, 4);
    assert.equal(Math.round(pack.areaSqIn / 144), 800);
  });

  it("places a backyard patio on the open side of the house", () => {
    const pack = createHouseFromCorners([
      { x: 100, y: 100 },
      { x: 340, y: 100 },
      { x: 340, y: 220 },
      { x: 100, y: 220 },
    ]);
    const geometry = createEmptyGeometry();
    geometry.site = { x: 0, y: 0, widthIn: 800, heightIn: 800 };
    const site = geometry.layers.find((layer) => layer.id === "layer-site");
    const walls = geometry.layers.find((layer) => layer.id === "layer-walls");
    site.shapes.push(...pack.siteShapes);
    walls.shapes.push(...pack.walls);
    const patio = createBackyardPatio(geometry, { depthIn: 120 });
    assert.equal(patio.bordered, true);
    const field = patio.hardscape.find((shape) => shape.hardscapeRole === "field");
    assert.equal(field.type, "rect");
    assert.ok(patio.hardscape.some((shape) => String(shape.hardscapeRole || "").startsWith("border-")));
  });

  it("reads a backyard design from a Spanish prompt", () => {
    const parsed = parseCadIntent("as un patio atras de 20x20");
    assert.equal(parsed.actions[0].type, "patio_back");
    assert.equal(parsed.actions[0].widthFt, 20);
    assert.equal(parsed.actions[0].depthFt, 20);
    const nudge = parseCadIntent("como lo acerco o lo arrimo");
    assert.equal(nudge.actions[0].type, "patio_back");
    const zoom = parseCadIntent("como le ago zoom");
    assert.equal(zoom.actions[0].type, "zoom_in");
    const house = parseCadIntent("dibujame la casa y un patio atras de 20x20", { hasSite: true, hasHouse: false });
    assert.ok(house.actions.some((item) => item.type === "draw_house"));
    assert.ok(house.actions.some((item) => item.type === "patio_back"));
  });

  it("draws a house then a backyard patio from one assist", () => {
    const geometry = createEmptyGeometry();
    geometry.site = { x: 0, y: 0, widthIn: 4000, heightIn: 2600 };
    const applied = applyCadActions(geometry, [
      { type: "draw_house" },
      { type: "patio_back", widthFt: 20, depthFt: 20 },
    ]);
    const labels = applied.geometry.layers.flatMap((layer) => layer.shapes.map((shape) => shape.label));
    const hardscape = applied.geometry.layers.find((layer) => layer.id === "layer-hardscape")?.shapes || [];
    // The assistant now draws a real building (kind "building"); the old "Building" wall set is legacy.
    const buildings = applied.geometry.layers.flatMap((layer) => layer.shapes.filter((shape) => shape.kind === "building"));
    assert.ok(buildings.length === 1 || labels.includes("Building"));
    assert.ok(hardscape.length >= 1);
  });

  it("invents a house roof on a fake aerial", () => {
    const corners = fakeHouseCorners({ widthIn: 1000, heightIn: 1000 });
    assert.equal(corners.length, 4);
    assert.equal(corners[0].x, FAKE_ROOF.x0 * 1000);
    assert.ok(corners[2].x > corners[0].x);
  });

  it("grows a patio off a building wall", () => {
    const pack = createPatioFromWall({
      wall: { x1: 0, y1: 0, x2: 240, y2: 0 },
      depthIn: 144,
      inwardPoint: { x: 120, y: 40 },
    });
    assert.equal(pack.bordered, true);
    const field = pack.hardscape.find((shape) => shape.hardscapeRole === "field");
    assert.equal(field.type, "rect");
    assert.ok(Number(field.y) + Number(field.height) <= 0.01);
    assert.ok(pack.hardscape.some((shape) => shape.hardscapeRole === "border-n" || shape.hardscapeRole === "border-s"));
  });
});
