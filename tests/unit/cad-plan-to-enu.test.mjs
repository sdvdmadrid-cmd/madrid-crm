import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { planToEnuMeters, siteCenterPlan } from "../../src/lib/cad-plan-to-enu.js";

describe("cad-plan-to-enu", () => {
  test("site center and ENU axes (X west, Z north)", () => {
    const site = { x: 0, y: 0, widthIn: 200, heightIn: 100 };
    assert.deepEqual(siteCenterPlan(site), { x: 100, y: 50 });
    // 100 inches east of center → −2.54 m west-component (i.e. negative west = east)
    const east = planToEnuMeters(site, 200, 50, 0);
    assert.ok(Math.abs(east.x - -2.54) < 1e-9);
    assert.ok(Math.abs(east.z) < 1e-9);
    // 100 inches south of center → −2.54 m north-component
    const south = planToEnuMeters(site, 100, 150, 1);
    assert.ok(Math.abs(south.z - -2.54) < 1e-9);
    assert.equal(south.y, 1);
  });
});
