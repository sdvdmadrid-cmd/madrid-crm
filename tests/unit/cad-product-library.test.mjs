import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeTakeoffs, createEmptyGeometry } from "../../src/lib/cad-geometry.js";
import {
  CAD_PRODUCTS,
  cubicYardsFromArea,
  getCadProduct,
  mapCatalogServiceToCadProduct,
  productTakeoffLines,
} from "../../src/lib/cad-product-library.js";

describe("cad-product-library", () => {
  it("ships a contractor materials library", () => {
    assert.ok(CAD_PRODUCTS.length >= 90);
    assert.ok(CAD_PRODUCTS.some((item) => item.category === "brick"));
    assert.ok(CAD_PRODUCTS.some((item) => item.category === "trees"));
    assert.ok(getCadProduct("cad-brick-modular-clay"));
  });

  it("includes Unilock, Trex, and wood deck colors", () => {
    assert.ok(getCadProduct("cad-unilock-beacon-hill-alpine-grey"));
    assert.ok(getCadProduct("cad-trex-enhance-beach-dune"));
    assert.ok(getCadProduct("cad-deck-cedar-unstained"));
    assert.ok(CAD_PRODUCTS.some((item) => item.brand === "Unilock"));
    assert.ok(CAD_PRODUCTS.some((item) => item.brand === "Belden Brick"));
  });

  it("takeoffs deck boards as linear feet", () => {
    const lines = productTakeoffLines(
      {
        id: "d1",
        productId: "cad-trex-enhance-beach-dune",
        type: "rect",
      },
      { areaSqIn: 144 * 144, unitSystem: "imperial" },
    );
    const boards = lines.find((line) => line.unit === "lf");
    assert.equal(lines.find((line) => line.unit === "sq_ft")?.qty, 144);
    assert.ok(boards?.qty > 300);
  });

  it("counts modular brick with waste", () => {
    const lines = productTakeoffLines(
      {
        id: "s1",
        productId: "cad-brick-modular-clay",
        type: "rect",
      },
      { areaSqIn: 144 * 144, unitSystem: "imperial" },
    );
    const pcs = lines.find((line) => line.unit === "ea");
    assert.equal(lines.find((line) => line.unit === "sq_ft")?.qty, 144);
    assert.equal(pcs?.qty, Number((144 * 6.75 * 1.1).toFixed(4)));
  });

  it("converts mulch depth to cubic yards", () => {
    assert.equal(Number(cubicYardsFromArea(108, 3).toFixed(4)), 1);
  });

  it("maps tenant catalog plants into CAD", () => {
    const mapped = mapCatalogServiceToCadProduct({
      id: "abc",
      name: "Japanese maple tree",
      unit: "each",
      category: "landscaping",
    });
    assert.equal(mapped.kind, "point");
    assert.equal(mapped.category, "trees");
    assert.equal(mapped.source, "tenant");
  });

  it("stamped trees take off as each", () => {
    const geometry = createEmptyGeometry();
    const plants = geometry.layers.find((layer) => layer.id === "layer-plants");
    plants.shapes.push({
      id: "t1",
      type: "block",
      productId: "cad-tree-maple-2",
      productName: "Maple 2 in caliper",
      productKind: "point",
      x: 80,
      y: 80,
      r: 48,
    });
    const takeoffs = computeTakeoffs(geometry);
    assert.equal(takeoffs[0].unit, "ea");
    assert.equal(takeoffs[0].qty, 1);
  });
});
