import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { facadePlacement, planToSiteUv, pointsBounds } from "../../src/lib/cad-photo-3d.js";

describe("cad-photo-3d", () => {
  test("maps plan inches onto site photo UVs", () => {
    const site = { x: 100, y: 200, widthIn: 1000, heightIn: 500 };
    assert.deepEqual(planToSiteUv(site, 100, 200), { u: 0, v: 0 });
    assert.deepEqual(planToSiteUv(site, 600, 450), { u: 0.5, v: 0.5 });
    assert.deepEqual(planToSiteUv(site, 1100, 700), { u: 1, v: 1 });
  });

  test("picks the north-facing wall as the front facade", () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 80 },
      { x: 0, y: 80 },
    ];
    const front = facadePlacement(pts, "front", 108);
    assert.ok(front);
    assert.ok(front.widthIn > 100);
    assert.equal(front.heightIn, 108);
    // Front should sit near y=0 (north edge in +y-down plan).
    assert.ok(front.cy < 20);
  });

  test("bounds of footprint", () => {
    const box = pointsBounds([
      { x: 10, y: 20 },
      { x: 40, y: 20 },
      { x: 40, y: 50 },
    ]);
    assert.equal(box.widthIn, 30);
    assert.equal(box.heightIn, 30);
  });
});
