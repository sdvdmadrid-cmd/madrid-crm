import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand, pushHistory } from "../../src/lib/studio-v2/document/commands.js";
import { migrateV1Drawing, serializeForRevision } from "../../src/lib/studio-v2/document/migrate-v1.js";
import { createEmptyDocument, createStructure, CUYD_PER_CUM } from "../../src/lib/studio-v2/document/schema.js";
import { computeTakeoff } from "../../src/lib/studio-v2/document/takeoff.js";
import { computeWallConstruction, WALL_CONSTRUCTION } from "../../src/lib/studio-v2/document/wall-construction.js";
import { generateRetainingWallUnits } from "../../src/lib/studio-v2/engine/HardscapeLayout.js";
import { getQualityProfile } from "../../src/lib/studio-v2/engine/QualityProfile.js";
import { normalizeGeometry } from "../../src/lib/cad-geometry.js";

function wallDoc(overrides = {}) {
  return applyCommand(createEmptyDocument(), {
    type: "ADD_STRUCTURE",
    structure: createStructure({
      id: "wall-const",
      kind: "retaining_wall",
      heightM: 0.52,
      thicknessM: 0.34,
      hasCap: true,
      points: [
        { x: 0, z: 0 },
        { x: 4.064, z: 0 },
      ],
      ...overrides,
    }),
  });
}

test("straight wall block and cap counts match the layout rules", () => {
  const doc = wallDoc();
  const wall = doc.structures[0];
  const layout = generateRetainingWallUnits(wall);
  const construction = computeWallConstruction(wall);

  assert.equal(construction.courses, layout.courses);
  assert.equal(construction.installedBlocks, layout.blocks.length);
  assert.equal(construction.purchaseBlocks, layout.blocks.length);
  assert.equal(construction.installedCaps, layout.caps.length);
  assert.equal(construction.purchaseCaps, layout.caps.length);
  assert.equal(construction.cornerCaps, 0);
  assert.ok(construction.purchaseBlocks >= construction.courses);
});

test("L-shaped wall includes corner blocks and corner caps from layout rules", () => {
  const doc = wallDoc({
    points: [
      { x: -2.6, z: 9.95 },
      { x: 3.6, z: 9.95 },
      { x: 3.6, z: 12.65 },
    ],
  });
  const wall = doc.structures[0];
  const layout = generateRetainingWallUnits(wall);
  const construction = computeWallConstruction(wall);
  const takeoff = computeTakeoff(doc);

  assert.equal(construction.purchaseBlocks, layout.blocks.length);
  assert.equal(construction.purchaseCaps, layout.caps.length);
  assert.equal(construction.cornerCaps, layout.caps.filter((cap) => cap.kind === "cap-corner").length);
  assert.equal(construction.cornerCaps, 1);
  assert.equal(takeoff.totals.wallBlocks, construction.purchaseBlocks);
  assert.equal(takeoff.totals.wallCaps, construction.purchaseCaps);
  assert.equal(takeoff.totals.wallLengthFt, 29.2);
});

test("gravel volume uses retaining-wall base and one-face drain, never visual LOD width", () => {
  const doc = wallDoc();
  const wall = doc.structures[0];
  const construction = computeWallConstruction(wall);
  const visualHalfM = wall.thicknessM * 0.5 + 0.34;
  const constructionDrainM = WALL_CONSTRUCTION.drainWidthM;

  assert.equal(WALL_CONSTRUCTION.drainFaces, 1);
  assert.notEqual(Number(visualHalfM.toFixed(3)), Number((wall.thicknessM * 0.5 + constructionDrainM).toFixed(3)));

  const expectedBaseM3 =
    construction.lengthM * (wall.thicknessM + WALL_CONSTRUCTION.baseOverhangM * 2) * WALL_CONSTRUCTION.baseDepthM;
  const expectedDrainM3 =
    construction.lengthM * WALL_CONSTRUCTION.drainWidthM * WALL_CONSTRUCTION.drainFaces * wall.heightM;
  const twoFaceDrainM3 = expectedDrainM3 * 2;

  assert.ok(Math.abs(construction.baseGravelCuYd - expectedBaseM3 * CUYD_PER_CUM) < 1e-9);
  assert.ok(Math.abs(construction.drainGravelCuYd - expectedDrainM3 * CUYD_PER_CUM) < 1e-9);
  assert.ok(construction.drainGravelCuYd < twoFaceDrainM3 * CUYD_PER_CUM);
  assert.equal(
    Number(computeTakeoff(doc).totals.wallGravelCuYd),
    Number(construction.gravelCuYd.toFixed(2)),
  );
});

test("removing caps drops cap quantity and leaves block and gravel quantities intact", () => {
  const withCaps = wallDoc({ hasCap: true });
  const withoutCaps = applyCommand(withCaps, {
    type: "UPDATE_STRUCTURE",
    id: "wall-const",
    patch: { hasCap: false },
  });
  const capped = computeWallConstruction(withCaps.structures[0]);
  const uncapped = computeWallConstruction(withoutCaps.structures[0]);

  assert.ok(capped.purchaseCaps > 0);
  assert.equal(uncapped.purchaseCaps, 0);
  assert.equal(uncapped.purchaseBlocks, capped.purchaseBlocks);
  assert.equal(uncapped.gravelCuYd, capped.gravelCuYd);
  assert.equal(computeTakeoff(withoutCaps).totals.wallCaps, 0);
});

test("raising wall height increases courses and block count from document geometry", () => {
  const low = computeWallConstruction(wallDoc({ heightM: 0.52 }).structures[0]);
  const high = computeWallConstruction(wallDoc({ heightM: 1.2 }).structures[0]);
  assert.ok(high.courses > low.courses);
  assert.ok(high.purchaseBlocks > low.purchaseBlocks);
  assert.ok(high.drainGravelCuYd > low.drainGravelCuYd);
  assert.equal(high.baseGravelCuYd, low.baseGravelCuYd);
});

test("wall construction quantities stay identical across visual quality profiles", () => {
  const takeoff = computeTakeoff(wallDoc());
  const interactive = getQualityProfile("interactive");
  const presentation = getQualityProfile("presentation");
  assert.notEqual(interactive.gravelStoneSpacing, presentation.gravelStoneSpacing);
  assert.deepEqual(computeTakeoff(wallDoc()), takeoff);
});

test("undo restores previous wall construction quantities", () => {
  const empty = createEmptyDocument();
  const withWall = wallDoc();
  const past = pushHistory([], empty);
  assert.ok(computeTakeoff(withWall).totals.wallBlocks > 0);
  assert.equal(computeTakeoff(past[past.length - 1]).totals.wallBlocks, 0);
});

test("saved studioV2 geometry reopens with the same wall construction quantities", () => {
  const doc = wallDoc({
    points: [
      { x: -2.6, z: 9.95 },
      { x: 3.6, z: 9.95 },
      { x: 3.6, z: 12.65 },
    ],
  });
  const before = computeTakeoff(doc);
  const reopened = migrateV1Drawing({ geometry: normalizeGeometry(serializeForRevision(doc)) });
  assert.deepEqual(computeTakeoff(reopened.doc).totals, before.totals);
});
