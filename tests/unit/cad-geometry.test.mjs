import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertGeometrySize,
  computeTakeoffs,
  createEmptyGeometry,
  createPatioTemplate,
  formatLength,
  hitTest,
  offsetClosed,
  polygonArea,
  snapToGrid,
  snapWorld,
} from "../../src/lib/cad-geometry.js";

describe("cad-geometry", () => {
  it("snaps to a 6 inch grid", () => {
    assert.equal(snapToGrid(14), 12);
    assert.equal(snapToGrid(16), 18);
  });

  it("computes a closed rectangle area", () => {
    const area = polygonArea([
      { x: 0, y: 0 },
      { x: 144, y: 0 },
      { x: 144, y: 144 },
      { x: 0, y: 144 },
    ]);
    assert.equal(area, 20736);
  });

  it("takeoff for patio template is 144 sq ft", () => {
    const geometry = createEmptyGeometry({ templateKey: "patio_12x12" });
    const takeoffs = computeTakeoffs(geometry);
    const area = takeoffs.find((line) => line.unit === "sq_ft");
    assert.equal(area?.qty, 144);
    assert.ok(takeoffs.some((line) => line.unit === "ea" && line.qty > 100));
    assert.equal(createPatioTemplate().width, 144);
  });

  it("formats imperial length", () => {
    assert.equal(formatLength(150), "12 ft 6 in");
  });

  it("snaps to patio endpoints before the grid", () => {
    const geometry = createEmptyGeometry({ templateKey: "patio_12x12" });
    const snapped = snapWorld({ x: 50, y: 49 }, geometry, { unitSystem: "imperial" });
    assert.equal(snapped.kind, "end");
    assert.equal(snapped.x, 48);
    assert.equal(snapped.y, 48);
  });

  it("offsets a square outward", () => {
    const out = offsetClosed(
      [
        { x: 0, y: 0 },
        { x: 12, y: 0 },
        { x: 12, y: 12 },
        { x: 0, y: 12 },
      ],
      1,
    );
    assert.equal(out.length, 4);
    const width = Math.max(...out.map((p) => p.x)) - Math.min(...out.map((p) => p.x));
    assert.ok(width > 12);
  });

  it("snaps to crossing wall intersections", () => {
    const geometry = {
      unitSystem: "imperial",
      layers: [
        {
          id: "layer-walls",
          visible: true,
          shapes: [
            { id: "a", type: "line", x1: 0, y1: 0, x2: 24, y2: 24 },
            { id: "b", type: "line", x1: 0, y1: 24, x2: 24, y2: 0 },
          ],
        },
      ],
    };
    const snapped = snapWorld({ x: 13, y: 11 }, geometry, { unitSystem: "imperial" });
    assert.equal(snapped.kind, "int");
    assert.equal(Math.round(snapped.x), 12);
    assert.equal(Math.round(snapped.y), 12);
  });

  it("hit-tests the patio template", () => {
    const geometry = createEmptyGeometry({ templateKey: "patio_12x12" });
    const hit = hitTest(geometry, { x: 80, y: 80 });
    assert.equal(hit?.type, "rect");
  });

  it("rejects oversized geometry", () => {
    const huge = createEmptyGeometry();
    huge.layers[0].shapes = Array.from({ length: 50_000 }, (_, index) => ({
      id: `s${index}`,
      type: "rect",
      x: 0,
      y: 0,
      width: 12,
      height: 12,
    }));
    assert.throws(() => assertGeometrySize(huge), /too large/i);
  });
});
