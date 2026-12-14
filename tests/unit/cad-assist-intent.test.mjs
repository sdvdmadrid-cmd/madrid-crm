import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyCadActions } from "../../src/lib/cad-assist-apply.js";
import { parseCadIntent } from "../../src/lib/cad-assist-intent.js";
import { createEmptyGeometry } from "../../src/lib/cad-geometry.js";
import { computeAssemblyTakeoffs } from "../../src/lib/cad-hardscape-assembly.js";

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

  it("patio_free action draws a bordered patio with assembly qtys", () => {
    const geometry = createEmptyGeometry();
    const applied = applyCadActions(geometry, [{ type: "patio_free", widthFt: 24, depthFt: 24 }]);
    assert.ok(applied.changed);
    const hardscape = applied.geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes;
    assert.ok(hardscape.some((shape) => shape.hardscapeRole === "field"));
    const assembly = computeAssemblyTakeoffs(applied.geometry);
    assert.ok(assembly.some((line) => line.layer === "excavation"));
  });
});
