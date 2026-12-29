import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeConcreteTradeEstimate,
  computeDrywallTradeEstimate,
  computeTradeEstimate,
  cubicYardsFromSlab,
  listTradeEstimateTemplates,
  rebarLinearFeet,
} from "../../src/lib/trade-estimate-templates-core.js";
import {
  TRADE_ESTIMATE_TEMPLATE_KEYS,
  resolveTradeProfessionKey,
  tradeHasEstimateTemplate,
} from "../../src/lib/trade-profession.js";

describe("trade estimate templates", () => {
  it("resolves signup aliases to template trades", () => {
    assert.equal(resolveTradeProfessionKey("construction"), "concrete");
    assert.equal(resolveTradeProfessionKey("general_contractor"), "general");
    assert.equal(resolveTradeProfessionKey("other"), "general");
    assert.equal(resolveTradeProfessionKey("tree_service"), "tree_care");
  });

  it("exposes a calculator for every platform template trade", () => {
    const listed = listTradeEstimateTemplates().map((t) => t.key).sort();
    const expected = [...TRADE_ESTIMATE_TEMPLATE_KEYS].sort();
    assert.deepEqual(listed, expected);
    assert.equal(expected.length, 14);
    for (const key of expected) {
      assert.equal(tradeHasEstimateTemplate(key), true);
      const result = computeTradeEstimate(key, {});
      assert.equal(result.tradeKey, key);
      assert.ok(result.services.length >= 1);
      assert.ok(result.laborHours > 0);
      assert.ok(result.subtotal > 0);
    }
  });

  it("calculates cubic yards for a slab", () => {
    const cy = cubicYardsFromSlab({ lengthFt: 27, widthFt: 27, depthIn: 4 });
    assert.ok(cy > 8 && cy < 10);
  });

  it("computes concrete materials including rebar and mesh", () => {
    const result = computeConcreteTradeEstimate({
      lengthFt: 20,
      widthFt: 10,
      depthIn: 4,
      includeWireMesh: true,
    });
    assert.equal(result.tradeKey, "concrete");
    assert.ok(result.services.some((s) => s.id === "concrete-ready-mix"));
    assert.ok(result.services.some((s) => s.id === "rebar-grid"));
    assert.ok(result.services.some((s) => s.id === "wire-mesh"));
    assert.ok(result.laborHours > 0);
    assert.ok(result.subtotal > 0);
  });

  it("computes drywall sheet and consumable quantities", () => {
    const result = computeDrywallTradeEstimate({
      wallSqFt: 320,
      ceilingSqFt: 80,
    });
    assert.equal(result.tradeKey, "drywall");
    assert.ok(result.inputs.sheets >= 1);
    assert.ok(result.services.some((s) => s.id === "drywall-sheets"));
    assert.ok(result.services.some((s) => s.id === "joint-compound"));
  });

  it("roofing template uses shingle materials not concrete", () => {
    const roofing = computeTradeEstimate("roofing", { roofSqFt: 2000 });
    assert.ok(roofing.services.some((s) => s.id === "shingles"));
    assert.ok(!roofing.services.some((s) => s.id === "concrete-ready-mix"));
    assert.ok(!roofing.services.some((s) => s.id === "drywall-sheets"));
  });

  it("rebar LF increases with smaller spacing", () => {
    const wide = rebarLinearFeet({ lengthFt: 20, widthFt: 20, spacingIn: 18 });
    const tight = rebarLinearFeet({ lengthFt: 20, widthFt: 20, spacingIn: 12 });
    assert.ok(tight > wide);
  });
});