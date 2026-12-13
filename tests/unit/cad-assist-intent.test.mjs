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
    assert.ok(parseCadIntent("haz zoom").actions.some((action) => action.type === "zoom_in"));
    assert.ok(parseCadIntent("aleja el plano").actions.some((action) => action.type === "zoom_out"));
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
