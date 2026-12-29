import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeTakeoffs,
  createEmptyGeometry,
  normalizeGeometry,
  polygonArea,
} from "../../src/lib/cad-geometry.js";
import {
  computeSetbackPolygon,
  createDrainagePath,
  createPropertyLine,
  createPropertyRect,
  hardscapeOutsideSetback,
  normalizeConstraintShape,
  offsetInward,
  propertyAreaSqIn,
  propertyPerimeterIn,
  setbackDistancesIn,
} from "../../src/lib/cad-site-constraints.js";

describe("cad-site-constraints", () => {
  it("computes property area and perimeter for a 50×40 ft lot", () => {
    const lot = createPropertyRect({ x: 0, y: 0, width: 600, height: 480 });
    assert.equal(propertyAreaSqIn(lot), 600 * 480);
    assert.equal(propertyPerimeterIn(lot), 2 * (600 + 480));
    assert.equal(Math.round(propertyAreaSqIn(lot) / 144), 2000);
  });

  it("offsets a square inward by a uniform setback", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 120 },
      { x: 0, y: 120 },
    ];
    const inset = offsetInward(square, [24, 24, 24, 24]);
    assert.equal(inset.length, 4);
    const width = Math.max(...inset.map((p) => p.x)) - Math.min(...inset.map((p) => p.x));
    const height = Math.max(...inset.map((p) => p.y)) - Math.min(...inset.map((p) => p.y));
    assert.ok(Math.abs(width - 72) < 1.5, `width ${width}`);
    assert.ok(Math.abs(height - 72) < 1.5, `height ${height}`);
    assert.ok(polygonArea(inset) < polygonArea(square));
  });

  it("builds setback polygon from property setbacks in feet", () => {
    const property = createPropertyRect({
      x: 0,
      y: 0,
      width: 600,
      height: 480,
      setbacks: { mode: "uniform", uniformFt: 5 },
    });
    const setback = computeSetbackPolygon(property);
    assert.equal(setback.length, 4);
    const width = Math.max(...setback.map((p) => p.x)) - Math.min(...setback.map((p) => p.x));
    assert.ok(Math.abs(width - 480) < 2, `setback width ${width}`);
  });

  it("supports front/side/rear setback distances", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 240, y: 0 },
      { x: 240, y: 240 },
      { x: 0, y: 240 },
    ];
    const distances = setbackDistancesIn(points, {
      mode: "sides",
      frontFt: 10,
      sideFt: 5,
      rearFt: 15,
    });
    assert.equal(distances.length, 4);
    assert.ok(distances.includes(120));
    assert.ok(distances.includes(60));
    assert.ok(distances.includes(180));
    const inset = offsetInward(points, distances);
    assert.equal(inset.length, 4);
    assert.ok(polygonArea(inset) > 0);
    assert.ok(polygonArea(inset) < polygonArea(points));
  });

  it("warns when hardscape sits outside the setback envelope", () => {
    const geometry = createEmptyGeometry();
    const property = createPropertyRect({
      x: 0,
      y: 0,
      width: 600,
      height: 480,
      setbacks: { mode: "uniform", uniformFt: 10 },
    });
    geometry.layers = geometry.layers.map((layer) => {
      if (layer.id === "layer-constraints") {
        return { ...layer, shapes: [property] };
      }
      if (layer.id === "layer-hardscape") {
        return {
          ...layer,
          shapes: [
            {
              id: "patio-out",
              type: "rect",
              layerId: "layer-hardscape",
              x: 6,
              y: 6,
              width: 120,
              height: 120,
              label: "Patio",
            },
          ],
        };
      }
      return layer;
    });
    const warnings = hardscapeOutsideSetback(geometry);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].shapeId, "patio-out");
  });

  it("does not warn when hardscape is inside the setback", () => {
    const geometry = createEmptyGeometry();
    const property = createPropertyRect({
      x: 0,
      y: 0,
      width: 600,
      height: 480,
      setbacks: { mode: "uniform", uniformFt: 5 },
    });
    geometry.layers = geometry.layers.map((layer) => {
      if (layer.id === "layer-constraints") {
        return { ...layer, shapes: [property] };
      }
      if (layer.id === "layer-hardscape") {
        return {
          ...layer,
          shapes: [
            {
              id: "patio-in",
              type: "rect",
              layerId: "layer-hardscape",
              x: 120,
              y: 120,
              width: 144,
              height: 144,
              label: "Patio",
            },
          ],
        };
      }
      return layer;
    });
    assert.equal(hardscapeOutsideSetback(geometry).length, 0);
  });

  it("takeoff: property contributes LF perimeter; drainage contributes LF", () => {
    const geometry = createEmptyGeometry();
    const property = createPropertyLine({
      points: [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
        { x: 120, y: 120 },
        { x: 0, y: 120 },
      ],
    });
    const drain = createDrainagePath({
      points: [
        { x: 10, y: 10 },
        { x: 10, y: 130 },
      ],
      gradePercent: 2,
    });
    geometry.layers = geometry.layers.map((layer) =>
      layer.id === "layer-constraints"
        ? { ...layer, shapes: [property, drain] }
        : layer,
    );
    const takeoffs = computeTakeoffs(geometry);
    const propLine = takeoffs.find((line) => /propiedad/i.test(line.label));
    const drainLine = takeoffs.find((line) => /drenaje/i.test(line.label));
    assert.equal(propLine?.unit, "lf");
    assert.equal(propLine?.qty, 40);
    assert.equal(drainLine?.unit, "lf");
    assert.equal(drainLine?.qty, 10);
  });

  it("normalizeGeometry persists property setbacks and drainage grade", () => {
    const property = createPropertyRect({
      x: 12,
      y: 12,
      width: 360,
      height: 300,
      setbacks: { mode: "sides", frontFt: 8, sideFt: 4, rearFt: 12 },
    });
    const drain = createDrainagePath({
      points: [
        { x: 40, y: 40 },
        { x: 200, y: 180 },
      ],
      gradePercent: 2.5,
    });
    const raw = createEmptyGeometry();
    raw.layers = raw.layers.map((layer) =>
      layer.id === "layer-constraints" ? { ...layer, shapes: [property, drain] } : layer,
    );
    const next = normalizeGeometry(raw);
    const shapes = next.layers.find((layer) => layer.id === "layer-constraints").shapes;
    const savedProp = shapes.find((shape) => shape.siteRole === "property");
    const savedDrain = shapes.find((shape) => shape.type === "drainage");
    assert.equal(savedProp.setbacks.mode, "sides");
    assert.equal(savedProp.setbacks.frontFt, 8);
    assert.equal(savedProp.setbacks.rearFt, 12);
    assert.equal(savedDrain.gradePercent, 2.5);
    assert.equal(savedDrain.points.length, 2);
    assert.ok(next.layers.some((layer) => layer.id === "layer-constraints"));
  });

  it("normalizeConstraintShape upgrades legacy property rects", () => {
    const normalized = normalizeConstraintShape({
      id: "legacy",
      type: "rect",
      siteRole: "property",
      x: 0,
      y: 0,
      width: 120,
      height: 96,
      setbacks: { uniformFt: 6 },
    });
    assert.equal(normalized.type, "poly");
    assert.equal(normalized.points.length, 4);
    assert.equal(normalized.setbacks.uniformFt, 6);
  });
});
