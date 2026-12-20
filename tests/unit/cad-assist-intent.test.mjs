import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyCadActions } from "../../src/lib/cad-assist-apply.js";
import { parseCadIntent } from "../../src/lib/cad-assist-intent.js";
import { quoteDesign } from "../../src/lib/cad-design-quote.js";
import { createEmptyGeometry } from "../../src/lib/cad-geometry.js";
import { computeAssemblyTakeoffs } from "../../src/lib/cad-hardscape-assembly.js";
import { listAllShapes } from "../../src/lib/cad-hardscape-design.js";
import { listBuildings, pointsBox } from "../../src/lib/cad-building.js";

describe("cad-assist-intent", () => {
  it("parses Spanish patio 24x24 as patio_free when no house", () => {
    const intent = parseCadIntent("haz un patio 24x24", { hasHouse: false, hasSite: false });
    assert.ok(intent.actions.some((action) => action.type === "patio_free"));
    assert.equal(intent.actions.find((action) => action.type === "patio_free").widthFt, 24);
  });

  it("parses zoom and house Spanish commands", () => {
    assert.ok(parseCadIntent("dibuja la casa").actions.some((action) => action.type === "draw_house"));
    assert.ok(parseCadIntent("piratea la casa y acerca").actions.some((action) => action.type === "trace_house"));
    assert.ok(parseCadIntent("traza la casa sobre la foto").actions.some((action) => action.type === "trace_house"));
    assert.ok(parseCadIntent("haz zoom").actions.some((action) => action.type === "zoom_in"));
    assert.ok(parseCadIntent("aleja el plano").actions.some((action) => action.type === "zoom_out"));
  });

  it("trace_house emits a client effect", () => {
    const applied = applyCadActions(createEmptyGeometry(), [{ type: "trace_house" }]);
    assert.ok(applied.effects.some((effect) => effect.type === "trace_house"));
  });

  it("house/deck/garden/walk commands build a connected design", async () => {
    const { buildingStats, listBuildings } = await import("../../src/lib/cad-building.js");
    const { listAllShapes } = await import("../../src/lib/cad-hardscape-design.js");
    const { computeTakeoffs } = await import("../../src/lib/cad-geometry.js");
    let geometry = createEmptyGeometry();
    const run = (text) => {
      const intent = parseCadIntent(text, { hasHouse: listBuildings(geometry).length > 0, hasSite: false });
      assert.ok(intent.actions.length, `no actions for: ${text}`);
      const applied = applyCadActions(geometry, intent.actions);
      assert.ok(applied.changed, `not applied: ${text}`);
      geometry = applied.geometry;
      return intent;
    };
    const house = run("dibuja una casa de 40x28 con puerta atrás");
    assert.equal(house.actions[0].type, "draw_house");
    const building = listBuildings(geometry)[0];
    assert.equal(buildingStats(building).areaSqFt, 1120);
    assert.equal(building.openings.length, 1);

    run("agrega un deck de 16x12 pegado a la puerta trasera");
    const deck = listAllShapes(geometry).find((s) => s.kind === "deck");
    assert.ok(deck?.attach?.openingId, "deck attached to the door");

    run("haz un jardín de 20x6 a la derecha");
    assert.ok(listAllShapes(geometry).some((s) => s.kind === "bed" && s.attach));

    run("patio 20x20 y camino a la calle");
    const shapes = listAllShapes(geometry);
    assert.ok(shapes.some((s) => s.attach && s.hardscapeRole === "field"), "patio or walk attached");
    assert.equal(listBuildings(geometry).length, 1);
    const lines = computeTakeoffs(geometry);
    assert.ok(lines.some((l) => /deck/i.test(l.label)));
  });

  it("address plus house loads the photo, traces it, and opens 3D", () => {
    const intent = parseCadIntent("quiero esta casa de la direccion 1007 S Park Blvd, Streamwood IL");
    const types = intent.actions.map((action) => action.type);
    assert.ok(types.includes("load_site"));
    assert.ok(types.includes("trace_house"));
    assert.ok(types.includes("show_3d"));
    assert.equal(types.includes("draw_house"), false);
    assert.match(intent.actions.find((action) => action.type === "load_site").query, /1007 S Park Blvd/i);
  });

  it("brick sidewalk and modern front hardscape price from measured quantities", () => {
    const modern = parseCadIntent("dibuja una casa de 40x28 y haz un hardscape enfrente moderno, dame el precio");
    assert.ok(modern.actions.some((action) => action.type === "draw_house"));
    assert.ok(modern.actions.some((action) => action.type === "front_modern"));
    assert.ok(modern.actions.some((action) => action.type === "quote"));
    assert.equal(modern.actions.some((action) => action.type === "patio_back"), false);

    const brick = parseCadIntent("cambiale el ladrillo al sidewalk y dame medidas y materiales");
    assert.deepEqual(
      brick.actions.find((action) => action.type === "set_surface"),
      { type: "set_surface", target: "walk", material: "brick" },
    );

    let geometry = createEmptyGeometry();
    geometry = applyCadActions(geometry, modern.actions.filter((action) => action.type !== "quote" && action.type !== "show_3d")).geometry;
    const porcelain = listAllShapes(geometry).filter((shape) => shape.designRole === "front-hardscape" && shape.hardscapeRole === "field");
    const walk = listAllShapes(geometry).filter((shape) => shape.designRole === "walk" && shape.hardscapeRole === "field");
    assert.equal(porcelain[0]?.productId, "cad-paver-porcelain-24");
    assert.equal(walk[0]?.productId, "cad-paver-porcelain-24");

    geometry = applyCadActions(geometry, [{ type: "set_surface", target: "walk", material: "brick" }]).geometry;
    const brickWalk = listAllShapes(geometry).find((shape) => shape.designRole === "walk" && shape.hardscapeRole === "field");
    assert.equal(brickWalk.productId, "cad-brick-paver-4x8");
    const landingStill = listAllShapes(geometry).find((shape) => shape.designRole === "front-hardscape" && shape.hardscapeRole === "field");
    assert.equal(landingStill.productId, "cad-paver-porcelain-24");

    const quote = quoteDesign(geometry);
    assert.ok(quote.lines.length >= 3);
    assert.ok(quote.lines.some((line) => /porcel/i.test(line.material) && line.measure.includes("×") && line.qty > 0));
    assert.ok(quote.lines.some((line) => /brick|ladrillo|clay/i.test(line.material)));
    for (const line of quote.lines) {
      assert.equal(line.total, Math.round(line.qty * line.unitPrice * 100) / 100);
    }
    const summed = Math.round(quote.lines.reduce((sum, line) => sum + line.total, 0) * 100) / 100;
    assert.equal(quote.total, summed);
    assert.ok(quote.total > 1000);
  });

  it("patio_free action draws a bordered patio with assembly qtys", () => {
    const geometry = createEmptyGeometry();
    const applied = applyCadActions(geometry, [{ type: "patio_free", widthFt: 24, depthFt: 24 }]);
    assert.ok(applied.changed);
    const hardscape = applied.geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes;
    assert.ok(hardscape.some((shape) => shape.hardscapeRole === "field"));
    const assembly = computeAssemblyTakeoffs(applied.geometry);
    assert.ok(assembly.some((line) => line.layer === "excavation"));
  });

  it("places a garage on a free side and refuses one that would cover a neighbor", () => {
    const geometry = createEmptyGeometry();
    geometry.site = { lat: 42.01, lng: -88.17, x: 0, y: 0, widthIn: 8000, heightIn: 8000, placementObstacles: [] };
    const housed = applyCadActions(geometry, [{ type: "draw_house", widthFt: 40, depthFt: 28, buildingType: "house" }]);
    const house = listBuildings(housed.geometry)[0];
    const box = pointsBox(house.points);
    const band = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
    housed.geometry.site = {
      ...housed.geometry.site,
      placementObstacles: [band(box.x + box.width + 8 * 12, box.y - 100, 40 * 12, box.height + 200)],
    };
    const parked = applyCadActions(housed.geometry, [{ type: "draw_house", widthFt: 20, depthFt: 20, buildingType: "garage" }]);
    const garage = listBuildings(parked.geometry).find((building) => building.buildingType === "garage");
    const gbox = pointsBox(garage.points);
    assert.ok(gbox.y + gbox.height <= box.y);
    const blocked = {
      ...housed.geometry,
      site: {
        ...housed.geometry.site,
        placementObstacles: [
          band(box.x - 800, box.y - 800, box.width + 1600, 760),
          band(box.x - 800, box.y - 40, 760, box.height + 80),
          band(box.x + box.width + 20, box.y - 40, 760, box.height + 80),
          band(box.x - 800, box.y + box.height + 20, box.width + 1600, 760),
        ],
      },
    };
    const before = listBuildings(blocked).length;
    const refused = applyCadActions(blocked, [{ type: "draw_house", widthFt: 20, depthFt: 20, buildingType: "garage" }]);
    assert.equal(refused.changed, false);
    assert.ok(refused.notes.includes("no_room"));
    assert.equal(listBuildings(refused.geometry).length, before);
  });
});
