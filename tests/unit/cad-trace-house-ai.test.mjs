import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  clamp01,
  isPlausibleHouse,
  normalizeVisionRing,
  parseVisionHouseResponse,
  planAreaSqFt,
  shrinkRingPlan,
  visionRingToPlanPoints,
} from "../../src/lib/cad-trace-house-ai.js";

describe("cad-trace-house-ai", () => {
  test("normalizes fraction rings and drops closing duplicate", () => {
    const ring = normalizeVisionRing([
      { u: 0.4, v: 0.4 },
      { u: 0.6, v: 0.4 },
      { u: 0.6, v: 0.55 },
      { u: 0.4, v: 0.55 },
      { u: 0.4, v: 0.4 },
    ]);
    assert.equal(ring.length, 4);
    assert.equal(clamp01(1.5), 1);
  });

  test("maps vision ring to plan inches for a site box", () => {
    const site = { x: 100, y: 200, widthIn: 1000, heightIn: 800 };
    const points = visionRingToPlanPoints(site, [
      { u: 0, v: 0 },
      { u: 1, v: 0 },
      { u: 1, v: 1 },
      { u: 0, v: 1 },
    ]);
    assert.deepEqual(points[0], { x: 100, y: 200 });
    assert.deepEqual(points[2], { x: 1100, y: 1000 });
  });

  test("parses vision JSON into a plausible house candidate", () => {
    const site = { x: 0, y: 0, widthIn: 2400, heightIn: 1600 };
    const candidate = parseVisionHouseResponse(
      {
        house: [
          { u: 0.35, v: 0.35 },
          { u: 0.55, v: 0.35 },
          { u: 0.55, v: 0.5 },
          { u: 0.35, v: 0.5 },
        ],
        buildingType: "house",
        confidence: 0.9,
      },
      site,
    );
    assert.ok(candidate);
    assert.equal(candidate.points.length, 4);
    assert.ok(candidate.areaSqFt > 200);
    assert.ok(isPlausibleHouse(candidate.points, site));
    assert.ok(planAreaSqFt(candidate.points) > 0);
  });

  test("rejects a polygon covering almost the whole photo", () => {
    const site = { x: 0, y: 0, widthIn: 1000, heightIn: 1000 };
    const points = visionRingToPlanPoints(site, [
      { u: 0.01, v: 0.01 },
      { u: 0.99, v: 0.01 },
      { u: 0.99, v: 0.99 },
      { u: 0.01, v: 0.99 },
    ]);
    assert.equal(isPlausibleHouse(points, site), false);
  });

  test("shrinkRingPlan pulls vertices toward the center", () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const shrunk = shrinkRingPlan(pts, 0.1);
    assert.ok(shrunk[0].x > 0 && shrunk[0].y > 0);
    assert.ok(shrunk[2].x < 100 && shrunk[2].y < 100);
  });
});
