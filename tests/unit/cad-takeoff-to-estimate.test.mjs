import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createEmptyGeometry } from "../../src/lib/cad-geometry.js";
import { withAssemblyProfile } from "../../src/lib/cad-hardscape-assembly.js";
import { createBorderedPatio } from "../../src/lib/cad-hardscape-design.js";
import {
  assertNoGeometryInItems,
  buildEstimateServicesFromTakeoffs,
  mergeCadServicesIntoEstimateItems,
  takeoffLineToServiceItem,
} from "../../src/lib/cad-takeoff-to-estimate.js";

describe("cad-takeoff-to-estimate", () => {
  it("maps assembly qtys to estimate services without geometry", () => {
    const pack = createBorderedPatio({ widthIn: 288, heightIn: 288, borderIn: 8 });
    const geometry = withAssemblyProfile(createEmptyGeometry(), { fieldWastePct: 10 });
    geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...pack.hardscape);

    const services = buildEstimateServicesFromTakeoffs(geometry);
    assert.ok(services.length >= 5);
    assert.ok(services.every((item) => item.source === "cad_takeoff"));
    assert.ok(services.every((item) => item.unitPrice === 0));
    assert.ok(services.some((item) => /Excavación/i.test(item.name) && item.unit === "cy"));
    assert.ok(services.some((item) => item.unit === "sq_ft" || item.unit === "lf"));
    assertNoGeometryInItems(services);
    for (const item of services) {
      assert.equal("points" in item, false);
      assert.equal("layers" in item, false);
      assert.equal("geometry" in item, false);
    }
  });

  it("merges CAD lines and replaces prior cad_takeoff rows", () => {
    const existing = [
      { id: "manual-1", name: "Labor", qty: 1, unitPrice: 100, price: 100 },
      { id: "cad-takeoff-1", name: "Old", qty: 1, unitPrice: 0, price: 0, source: "cad_takeoff" },
    ];
    const incoming = [takeoffLineToServiceItem({ label: "Base", qty: 10, unit: "cy", layer: "base" }, 0)];
    const merged = mergeCadServicesIntoEstimateItems(existing, incoming, { replaceCad: true });
    assert.equal(merged.length, 2);
    assert.equal(merged[0].name, "Labor");
    assert.equal(merged[1].source, "cad_takeoff");
    assert.match(merged[1].name, /Base/);
  });
});
