import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  applyGeographicClip,
  assessFoundation,
  assignClipMaterial,
  buildingSightPoints,
  chainShaderHook,
  clipPrismContains,
  CORRIDOR_RAY_BUDGET,
  corridorViewPoses,
  DESIGN_CLEARANCE_CAP_M,
  designCameraPose,
  discardGeographicFragment,
  footprintClipPrism,
  foundationSamplePlan,
  ISO_CACHE_SUFFIX,
  planToEnuMeters,
  planVertexToEnu,
  restoreClipMaterials,
  restoreShaderHooks,
  roofOnlyForNeighbors,
  selectCorridorPose,
  shellDistance,
  sightRayBlocked,
  siteCenterPlan,
  writeClipPlanes,
} from "../../src/lib/cad-plan-to-enu.js";

const poseSpan = (pose) => Math.hypot(
  pose.position.x - pose.target.x,
  pose.position.y - pose.target.y,
  pose.position.z - pose.target.z,
);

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

  test("planVertexToEnu uses the same west-up-north axes for a raised point", () => {
    const site = { x: 0, y: 0, widthIn: 200, heightIn: 100 };
    const raised = planVertexToEnu(site, 200, 150, 36);
    assert.ok(Math.abs(raised.x - -2.54) < 1e-9);
    assert.ok(Math.abs(raised.z - -2.54) < 1e-9);
    assert.ok(Math.abs(raised.y - 36 * 0.0254) < 1e-9);
  });

  test("top-down is near vertical and an elevation is near horizontal", () => {
    const site = { x: 0, y: 0, widthIn: 200, heightIn: 100 };
    const centerPlan = { x: 100, y: 50 };
    const frontPlan = { x: 0, y: 1 };
    const top = designCameraPose({ site, centerPlan, frontPlan, view: "top", radius: 30, targetUpM: 2 });
    const front = designCameraPose({ site, centerPlan, frontPlan, view: "front", radius: 30, targetUpM: 2 });
    assert.ok(top.polar < 0.05);
    assert.ok(Math.abs(front.polar - (Math.PI / 2 - 0.05)) < 0.1);
    assert.ok(front.position.z < front.target.z);
    assert.ok(Math.abs(front.position.x - front.target.x) < 1e-6);
  });
});

describe("viewing corridor", () => {
  const site = { x: 0, y: 0, widthIn: 4000, heightIn: 3000 };
  const centerPlan = { x: 2000, y: 1500 };
  const frontPlan = { x: 0, y: 1 };
  const args = { site, centerPlan, frontPlan, radius: 30, targetUpM: 2.4, space: "enu" };

  test("five sight points cover the center and the four upper corners", () => {
    const sights = buildingSightPoints({
      center: { x: 1, y: 2, z: 3 },
      halfWestM: 4,
      halfNorthM: 5,
      massMidY: 2,
      massTopY: 6,
    });
    assert.equal(sights.length, 5);
    assert.equal(sights[0].role, "center");
    assert.equal(sights[0].point.y, 2);
    assert.equal(sights.filter((sight) => sight.role === "corner").length, 4);
    for (const sight of sights.slice(1)) {
      assert.equal(sight.point.y, 6);
      assert.equal(Math.abs(sight.point.x - 1), 4);
      assert.equal(Math.abs(sight.point.z - 3), 5);
    }
  });

  test("a named view stays inside 30 rays and does not back away past the cap", () => {
    assert.equal(CORRIDOR_RAY_BUDGET, 30);
    for (const view of ["front", "rear", "left", "right", "aerial", "top"]) {
      const poses = corridorViewPoses({ ...args, view });
      assert.ok(poses.length * 5 <= CORRIDOR_RAY_BUDGET, view);
      const first = poseSpan(poses[0]);
      const last = poseSpan(poses[poses.length - 1]);
      assert.ok(last <= 80.01, view);
      assert.ok(last <= first * 1.5 + 0.05, view);
    }
    const front = corridorViewPoses({ ...args, view: "front" });
    assert.equal(front.length, 6);
    assert.ok(front[1].position.y > front[0].position.y);
    assert.ok(front[1].polar < front[0].polar);
    const wide = corridorViewPoses({ ...args, view: "front", radius: 70 });
    assert.ok(poseSpan(wide[wide.length - 1]) <= 80.01);
    assert.equal(corridorViewPoses({ ...args, view: "aerial" }).length, 2);
    assert.equal(corridorViewPoses({ ...args, view: "top" }).length, 2);
  });

  test("the first clear pose wins, and a blocked tie takes the higher angle", () => {
    const poses = corridorViewPoses({ ...args, view: "front" });
    const clear = selectCorridorPose(poses.map((pose, index) => ({ pose, blocked: index === 0 ? 4 : 0 })));
    assert.equal(clear.index, 1);
    assert.equal(clear.clear, true);
    assert.ok(clear.pose.position.y > poses[0].position.y);
    const stuck = selectCorridorPose(poses.map((pose) => ({ pose, blocked: 3 })));
    const highest = poses.reduce((best, pose, index) => (pose.polar < poses[best].polar - 0.01 ? index : best), 0);
    assert.equal(stuck.index, highest);
    assert.ok(stuck.index < poses.length - 1);
    assert.equal(stuck.clear, false);
    const buried = selectCorridorPose(poses.map((pose, index) => ({
      pose,
      blocked: index < 2 ? 5 : 0,
      under: index < 2,
    })));
    assert.equal(buried.index, 2);
    assert.equal(buried.clear, true);
    const canopy = selectCorridorPose(poses.map((pose) => ({ pose, blocked: 5, under: true })));
    assert.equal(canopy.index, poses.length - 1);
    assert.equal(canopy.clear, false);
  });

  test("the building surface and the ground under the path are not obstructions", () => {
    assert.equal(sightRayBlocked({
      hitDistance: 29.6, buildingDistance: 30, hitY: 105, aimY: 106,
    }), false);
    assert.equal(sightRayBlocked({
      hitDistance: 24, buildingDistance: 30, hitY: 100, aimY: 106,
    }), false);
    assert.equal(sightRayBlocked({
      hitDistance: 4, buildingDistance: 30, hitY: 104, aimY: 106,
    }), true);
    assert.equal(sightRayBlocked({
      hitDistance: 12, buildingDistance: 30, hitY: 100.2, aimY: 106, foundationY: 100, foundationKnown: true,
    }), false);
    assert.equal(sightRayBlocked({ hitDistance: null, buildingDistance: 30 }), false);
  });

  test("camera poses do not take a foundation elevation", () => {
    const low = corridorViewPoses(args);
    const high = corridorViewPoses({ ...args, foundationY: 210.7 });
    assert.equal(JSON.stringify(low), JSON.stringify(high));
    for (const pose of low) assert.equal(pose.target.y, 2.4);
  });
});

describe("foundation confidence", () => {
  const center = { x: 0, z: 0 };
  const around = [
    { x: -8, z: 6, y: 100, sector: 0 },
    { x: -8, z: -6, y: 100.1, sector: 0 },
    { x: 6, z: 8, y: 100.3, sector: 1 },
    { x: 8, z: -6, y: 99.8, sector: 2 },
    { x: -6, z: -8, y: 100.2, sector: 3 },
  ];
  const roof = [104, 104.4, 105, 105.2].map((y) => ({ y }));

  test("samples on one side stay low confidence even when they agree", () => {
    const samples = [0, 1, 2, 3].map((index) => ({ x: -8, z: index, y: 100, sector: 0 }));
    const result = assessFoundation({ samples, interior: roof, center });
    assert.equal(result.confidence, "low");
    assert.equal(result.elevation, null);
    assert.equal(result.estimated, true);
  });

  test("agreement with the interior mass is not terrain", () => {
    const result = assessFoundation({
      samples: around,
      interior: [100, 100.2, 99.9, 100.4].map((y) => ({ y })),
      center,
    });
    assert.equal(result.confidence, "low");
    assert.equal(result.reason, "agreement");
    assert.equal(result.elevation, null);
  });

  test("a distributed gentle surface below the house sets one center height", () => {
    const result = assessFoundation({
      samples: [...around, { x: 8, z: 2, y: 114, sector: 2 }],
      interior: roof,
      center,
    });
    assert.equal(result.confidence, "high");
    assert.equal(result.reason, "high");
    assert.ok(result.sectors >= 3);
    assert.ok(result.elevation > 99.7 && result.elevation < 100.8);
    assert.ok(Math.abs(result.elevation - 114) > 10);
  });

  test("a steep surface and an interior below the samples are rejected", () => {
    const steep = assessFoundation({
      samples: [
        { x: -4, z: 0, y: 100, sector: 0 },
        { x: 0, z: 4, y: 101.1, sector: 1 },
        { x: 4, z: 0, y: 102.2, sector: 2 },
        { x: 0, z: -4, y: 101.1, sector: 3 },
      ],
      interior: [110, 111, 112, 113].map((y) => ({ y })),
      center,
    });
    assert.equal(steep.confidence, "low");
    assert.equal(steep.reason, "slope");
    assert.equal(steep.elevation, null);
    const raised = assessFoundation({
      samples: around.map((sample) => ({ ...sample, y: sample.y + 12 })),
      interior: roof,
      center,
    });
    assert.equal(raised.confidence, "low");
    assert.equal(raised.reason, "interior-below");
    assert.equal(raised.elevation, null);
  });

  test("a side several meters above the other sides is an elevated surface", () => {
    const result = assessFoundation({
      samples: [
        { x: -9, z: 4, y: 211, sector: 0 },
        { x: -9, z: -4, y: 211.2, sector: 0 },
        { x: -4, z: 8, y: 207.8, sector: 1 },
        { x: 4, z: 8, y: 207.6, sector: 1 },
        { x: 9, z: 4, y: 209.2, sector: 2 },
        { x: 9, z: -4, y: 208.4, sector: 2 },
        { x: 4, z: -8, y: 207.5, sector: 3 },
        { x: -4, z: -8, y: 207.6, sector: 3 },
        { x: 9, z: -6, y: 216, sector: 2 },
      ],
      interior: [211, 210.8, 211.4, 211.2].map((y) => ({ y })),
      center,
    });
    assert.equal(result.confidence, "high");
    assert.ok(result.sectors >= 3);
    assert.ok(result.elevation > 207.3 && result.elevation < 209.5);
  });

  test("exterior samples occupy several sides of the footprint", () => {
    const ring = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 300 },
      { x: 0, y: 300 },
    ];
    const plan = foundationSamplePlan(ring);
    assert.ok(plan.exterior.length <= 16);
    assert.ok(plan.exterior.length >= 4);
    assert.ok(plan.interior.length <= 9);
    assert.ok(plan.interior.length >= 4);
    const sectors = new Set(plan.exterior.map((sample) => sample.sector));
    assert.ok(sectors.size >= 3);
    const counts = new Map();
    for (const sample of plan.exterior) counts.set(sample.sector, (counts.get(sample.sector) || 0) + 1);
    assert.ok(Math.max(...counts.values()) < plan.exterior.length);
    for (const sample of plan.exterior) {
      const outside = sample.x < -1 || sample.x > 401 || sample.y < -1 || sample.y > 301;
      assert.equal(outside, true);
    }
    for (const sample of plan.interior) {
      assert.ok(sample.x > 0 && sample.x < 400 && sample.y > 0 && sample.y < 300);
    }
  });

  test("a convex footprint clips inside the prism and keeps the ground and the street", () => {
    const ring = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 8 },
      { x: 0, z: 8 },
    ];
    const prism = footprintClipPrism({ rings: [ring], foundationY: 100, marginM: 1, groundClearanceM: 0.15 });
    assert.equal(prism.ok, true);
    assert.equal(prism.reason, "convex");
    assert.equal(prism.planes.length, 5);
    assert.equal(clipPrismContains(prism.planes, { x: 5, y: 110, z: 4 }), true);
    assert.equal(clipPrismContains(prism.planes, { x: 10.4, y: 110, z: 4 }), true);
    assert.equal(clipPrismContains(prism.planes, { x: 14, y: 110, z: 4 }), false);
    assert.equal(clipPrismContains(prism.planes, { x: 5, y: 99, z: 4 }), false);
    assert.equal(clipPrismContains(prism.planes, { x: 5, y: 100.05, z: 4 }), false);
  });

  test("a concave footprint returns no planes and does not fill the notch", () => {
    const concave = [
      { x: 0, z: 0 },
      { x: 6, z: 0 },
      { x: 6, z: 2 },
      { x: 2, z: 2 },
      { x: 2, z: 6 },
      { x: 0, z: 6 },
    ];
    const prism = footprintClipPrism({ rings: [concave], foundationY: 10, marginM: 0.6 });
    assert.equal(prism.ok, false);
    assert.equal(prism.reason, "concave");
    assert.equal(prism.planes, null);
    assert.equal(clipPrismContains(prism.planes, { x: 4, y: 20, z: 4 }), false);
  });

  test("nearby convex buildings share one prism and a distant ring is left alone", () => {
    const house = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 8 },
      { x: 0, z: 8 },
    ];
    const garage = [
      { x: 3, z: 9 },
      { x: 7, z: 9 },
      { x: 7, z: 14 },
      { x: 3, z: 14 },
    ];
    const near = footprintClipPrism({ rings: [house, garage], foundationY: 50, marginM: 0.6 });
    assert.equal(near.ok, true);
    assert.equal(near.reason, "combined");
    assert.equal(clipPrismContains(near.planes, { x: 5, y: 60, z: 4 }), true);
    assert.equal(clipPrismContains(near.planes, { x: 5, y: 60, z: 12 }), true);
    assert.equal(clipPrismContains(near.planes, { x: 30, y: 60, z: 4 }), false);
    const distant = [
      { x: 80, z: 0 },
      { x: 90, z: 0 },
      { x: 90, z: 8 },
      { x: 80, z: 8 },
    ];
    const far = footprintClipPrism({ rings: [house, distant], foundationY: 50, marginM: 0.6 });
    assert.equal(far.reason, "largest");
    assert.equal(clipPrismContains(far.planes, { x: 5, y: 60, z: 4 }), true);
    assert.equal(clipPrismContains(far.planes, { x: 85, y: 60, z: 4 }), false);
  });

  test("raising the foundation moves the same plane objects and leaves the sides", () => {
    const ring = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 4 },
      { x: 0, z: 4 },
    ];
    const low = footprintClipPrism({ rings: [ring], foundationY: 10, marginM: 0.5, groundClearanceM: 0.15 });
    const high = footprintClipPrism({ rings: [ring], foundationY: 18, marginM: 0.5, groundClearanceM: 0.15 });
    const live = [];
    writeClipPlanes(live, low.planes);
    const side = live[0];
    const floor = live[4];
    writeClipPlanes(live, high.planes);
    assert.equal(live[0], side);
    assert.equal(live[4], floor);
    assert.equal(floor.constant, 18.15);
    assert.equal(side.normal.y, 0);
    assert.equal(clipPrismContains(live, { x: 2, y: 12, z: 2 }), false);
    assert.equal(clipPrismContains(live, { x: 2, y: 20, z: 2 }), true);
  });

  test("design materials stay unclipped and a shared tile material restores exactly", () => {
    const house = { clippingPlanes: null, clipIntersection: false, userData: { sceneRole: "design" } };
    const garage = { clippingPlanes: null, clipIntersection: false, userData: { sceneRole: "design" } };
    const original = [{ normal: { x: 1, y: 0, z: 0 }, constant: 0 }];
    const shared = { clippingPlanes: original, clipIntersection: true };
    const unrelated = { clippingPlanes: null, clipIntersection: false };
    const planes = [{ normal: { x: 0, y: -1, z: 0 }, constant: 4 }];
    const store = new Map();
    const applied = applyGeographicClip([
      { material: house, design: true },
      { material: garage, design: true },
      { material: shared },
      { material: shared },
      { material: unrelated },
    ], planes, store);
    assert.equal(applied, 2);
    assert.equal(house.clippingPlanes, null);
    assert.equal(garage.clippingPlanes, null);
    assert.equal(assignClipMaterial(house, planes, true, store), false);
    assert.equal(shared.clippingPlanes, planes);
    assert.equal(shared.clipIntersection, true);
    assert.equal(unrelated.clippingPlanes, planes);
    assert.equal(store.size, 2);
    restoreClipMaterials(store);
    assert.equal(shared.clippingPlanes, original);
    assert.equal(shared.clipIntersection, true);
    assert.equal(unrelated.clippingPlanes, null);
    assert.equal(unrelated.clipIntersection, false);
    assert.equal(store.size, 0);
    applyGeographicClip([{ material: shared }, { material: unrelated }], planes, store);
    assert.equal(shared.clippingPlanes, planes);
    restoreClipMaterials(store);
    assert.equal(shared.clippingPlanes, original);
    assert.equal(unrelated.clippingPlanes, null);
  });

  test("design isolation removes only a fragment that meets every condition", () => {
    const camera = { x: 0, y: 106, z: 20 };
    const surface = { x: 0, y: 106, z: 0 };
    const base = {
      camera,
      surface,
      foundationY: 100,
      shellDistance: 2,
      onSilhouette: true,
      insideNeighbor: false,
    };
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 106, z: 8 } }), true);
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 106, z: -6 } }), false);
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 106, z: 8 }, onSilhouette: false }), false);
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 100, z: 8 } }), false);
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 106, z: 8 }, shellDistance: 9 }), false);
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 106, z: 8 }, shellDistance: 9, capM: 30 }), false);
    assert.equal(DESIGN_CLEARANCE_CAP_M, 8);
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 106, z: 8 }, insideNeighbor: true }), false);
    assert.equal(discardGeographicFragment({ ...base, point: { x: 0, y: 106, z: -2 }, marginM: 5 }), false);
  });

  test("shell distance stays inside the footprint and a neighbor overlap uses roof depth", () => {
    const ring = [
      { x: -4, z: -3 },
      { x: 4, z: -3 },
      { x: 4, z: 3 },
      { x: -4, z: 3 },
    ];
    const shell = footprintClipPrism({ rings: [ring], foundationY: 0, marginM: 0, groundClearanceM: 0 });
    assert.equal(shellDistance(shell.planes, { x: 0, y: 4, z: 0 }), 0);
    assert.ok(shellDistance(shell.planes, { x: 10, y: 4, z: 0 }) > 5);
    assert.equal(roofOnlyForNeighbors({
      designRect: { minX: 0, minY: 0, maxX: 40, maxY: 40 },
      neighbors: [{ distance: 6, rect: { minX: 30, minY: 30, maxX: 70, maxY: 70 } }],
    }), true);
    assert.equal(roofOnlyForNeighbors({
      designRect: { minX: 0, minY: 0, maxX: 40, maxY: 40 },
      neighbors: [{ distance: 12, rect: { minX: 30, minY: 30, maxX: 70, maxY: 70 } }],
      capM: 40,
    }), false);
    assert.equal(roofOnlyForNeighbors({
      designRect: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      neighbors: [{ distance: 3, rect: { minX: 20, minY: 20, maxX: 30, maxY: 30 } }],
    }), false);
  });

  test("shader chaining keeps the previous hook and restores it exactly", () => {
    const order = [];
    const fade = (shader) => {
      order.push("fade");
      shader.fade = true;
    };
    const geographic = {
      userData: {},
      onBeforeCompile: fade,
      customProgramCacheKey() {
        return "fade-program";
      },
    };
    const design = {
      userData: { sceneRole: "design" },
      onBeforeCompile() {},
      customProgramCacheKey() {
        return "design";
      },
    };
    assert.equal(chainShaderHook(design, () => {}), false);
    assert.equal(chainShaderHook(geographic, (shader) => {
      order.push("iso");
      shader.iso = true;
    }), true);
    assert.equal(chainShaderHook(geographic, () => order.push("again")), false);
    const shader = {};
    const fakeRenderer = { id: "r" };
    let seenRenderer = null;
    geographic.onBeforeCompile(shader, fakeRenderer);
    assert.deepEqual(order, ["fade", "iso"]);
    assert.equal(shader.fade, true);
    assert.equal(shader.iso, true);
    const key = geographic.customProgramCacheKey();
    assert.equal(key, `fade-program|${ISO_CACHE_SUFFIX}`);
    assert.equal(geographic.customProgramCacheKey(), key);
    restoreShaderHooks([geographic]);
    assert.equal(geographic.onBeforeCompile, fade);
    assert.equal(geographic.customProgramCacheKey(), "fade-program");
    assert.equal(geographic.userData.fieldbaseIso, undefined);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(chainShaderHook(geographic, (_s, r) => {
        seenRenderer = r;
      }), true);
      assert.equal(geographic.customProgramCacheKey(), `fade-program|${ISO_CACHE_SUFFIX}`);
      geographic.onBeforeCompile({}, fakeRenderer);
      assert.equal(seenRenderer, fakeRenderer);
      restoreShaderHooks([geographic]);
      assert.equal(geographic.onBeforeCompile, fade);
      assert.equal(geographic.customProgramCacheKey(), "fade-program");
    }
    assert.equal(design.userData.fieldbaseIso, undefined);
  });
});
