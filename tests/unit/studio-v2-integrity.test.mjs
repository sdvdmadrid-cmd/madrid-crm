import assert from "node:assert/strict";
import test from "node:test";
import { normalizeGeometry, computeTakeoffs } from "../../src/lib/cad-geometry.js";
import { applyCommand, pushHistory } from "../../src/lib/studio-v2/document/commands.js";
import { migrateV1Drawing, serializeForRevision } from "../../src/lib/studio-v2/document/migrate-v1.js";
import { createBuilding, createEmptyDocument, createHardscape, createStructure, PROVENANCE } from "../../src/lib/studio-v2/document/schema.js";
import { computeTakeoff, polygonAreaM2 } from "../../src/lib/studio-v2/document/takeoff.js";
import { computeWallConstruction, WALL_CONSTRUCTION } from "../../src/lib/studio-v2/document/wall-construction.js";
import { generateRetainingWallUnits } from "../../src/lib/studio-v2/engine/HardscapeLayout.js";
import { getQualityProfile } from "../../src/lib/studio-v2/engine/QualityProfile.js";
import { CUYD_PER_CUM } from "../../src/lib/studio-v2/document/schema.js";

const patioPts = [
  { x: -2.8, z: 5.05 },
  { x: 3.4, z: 5.05 },
  { x: 3.4, z: 9.25 },
  { x: -2.8, z: 9.25 },
];

function sampleDoc() {
  let doc = createEmptyDocument({
    buildings: [
      createBuilding({
        id: "house-1",
        name: "Casa estimada",
        widthM: 12.2,
        depthM: 7.9,
        provenance: PROVENANCE.ESTIMATED,
        isMassingOnly: true,
      }),
    ],
  });
  doc = applyCommand(doc, {
    type: "ADD_HARDSCAPE",
    hardscape: createHardscape({
      id: "patio-1",
      kind: "patio",
      materialId: "paver-running-bond",
      points: patioPts,
    }),
  });
  doc = applyCommand(doc, {
    type: "ADD_STRUCTURE",
    structure: createStructure({
      id: "wall-1",
      kind: "retaining_wall",
      heightM: 0.52,
      thicknessM: 0.34,
      points: [
        { x: -2.6, z: 9.95 },
        { x: 3.6, z: 9.95 },
        { x: 3.6, z: 12.65 },
      ],
    }),
  });
  return doc;
}

test("takeoff quantities come from document geometry, not visual quality", () => {
  const doc = sampleDoc();
  const takeoff = computeTakeoff(doc);
  const areaSqFt = polygonAreaM2(patioPts) * 10.7639104167;
  assert.ok(Math.abs(takeoff.totals.hardscapeSqFt - Number(areaSqFt.toFixed(1))) < 0.05);
  const wall = takeoff.landscapeLines.find((line) => line.layer === "structure" && line.unit === "ln_ft");
  assert.ok(wall);
  assert.equal(wall.qty, 29.2);
  assert.ok(Math.abs(wall.qty - 8.9 * 3.280839895) < 0.05);

  const interactive = getQualityProfile("interactive");
  const presentation = getQualityProfile("presentation");
  assert.notEqual(interactive.grassBudget, presentation.grassBudget);
  assert.equal(doc.quality, undefined);
  assert.deepEqual(computeTakeoff(doc), takeoff);
});

test("save payload round-trips ProjectDocument v2 through migrate and normalizeGeometry", () => {
  const doc = sampleDoc();
  const before = computeTakeoff(doc);
  const geometry = serializeForRevision(doc);
  const normalized = normalizeGeometry(geometry);
  assert.equal(normalized.meta.studioV2.version, 2);
  assert.equal(normalized.meta.studioV2.hardscapes[0].points.length, 4);
  assert.equal(normalized.meta.studioV2.structures[0].points.length, 3);
  assert.equal(normalized.meta.studioV2.buildings[0].provenance, PROVENANCE.ESTIMATED);
  assert.equal(normalized.meta.studioV2.terrain.provenance, PROVENANCE.ESTIMATED);
  assert.equal(normalized.meta.studioV2.parcelBoundary, null);

  const reopened = migrateV1Drawing({ geometry: normalized });
  assert.equal(reopened.openedFromV1, false);
  assert.deepEqual(reopened.doc.hardscapes[0].points, doc.hardscapes[0].points);
  assert.deepEqual(reopened.doc.structures[0].points, doc.structures[0].points);
  assert.deepEqual(computeTakeoff(reopened.doc), before);
});

test("undo history restores the previous document and its quantities", () => {
  const empty = createEmptyDocument();
  const withPatio = applyCommand(empty, {
    type: "ADD_HARDSCAPE",
    hardscape: createHardscape({ id: "patio-undo", points: patioPts, materialId: "paver-running-bond" }),
  });
  const past = pushHistory([], empty);
  const restored = past[past.length - 1];
  assert.equal(computeTakeoff(withPatio).totals.hardscapeSqFt > 0, true);
  assert.equal(computeTakeoff(restored).totals.hardscapeSqFt, 0);
  assert.equal(computeTakeoff(withPatio).totals.hardscapeSqFt, computeTakeoff(sampleDoc()).totals.hardscapeSqFt);
});

test("invalid polygons contribute zero quantity instead of NaN", () => {
  const doc = applyCommand(createEmptyDocument(), {
    type: "ADD_HARDSCAPE",
    hardscape: createHardscape({
      id: "bad-patio",
      points: [
        { x: 0, z: 0 },
        { x: 1, z: 0 },
      ],
    }),
  });
  const takeoff = computeTakeoff(doc);
  assert.equal(Number.isFinite(takeoff.totals.hardscapeSqFt), true);
  assert.equal(takeoff.totals.hardscapeSqFt, 0);
});

test("wall construction quantities come from document layout rules, not visual gravel meshes", () => {
  const doc = sampleDoc();
  const wall = doc.structures[0];
  const layout = generateRetainingWallUnits(wall);
  const construction = computeWallConstruction(wall);
  const takeoff = computeTakeoff(doc);

  assert.equal(construction.installedBlocks, layout.blocks.length);
  assert.equal(construction.purchaseBlocks, layout.blocks.length);
  assert.equal(construction.installedCaps, layout.caps.length);
  assert.equal(construction.purchaseCaps, layout.caps.length);
  assert.ok(construction.purchaseBlocks > 0);
  assert.ok(construction.purchaseCaps > 0);

  const visualHalfM = wall.thicknessM * 0.5 + 0.34;
  const constructionHalfM = wall.thicknessM * 0.5 + WALL_CONSTRUCTION.drainWidthM;
  assert.notEqual(Number(visualHalfM.toFixed(3)), Number(constructionHalfM.toFixed(3)));

  const expectedBaseM3 =
    construction.lengthM * (wall.thicknessM + WALL_CONSTRUCTION.baseOverhangM * 2) * WALL_CONSTRUCTION.baseDepthM;
  const expectedDrainM3 =
    construction.lengthM * WALL_CONSTRUCTION.drainWidthM * WALL_CONSTRUCTION.drainFaces * wall.heightM;
  assert.ok(Math.abs(construction.baseGravelCuYd - expectedBaseM3 * CUYD_PER_CUM) < 1e-9);
  assert.ok(Math.abs(construction.drainGravelCuYd - expectedDrainM3 * CUYD_PER_CUM) < 1e-9);

  const blocks = takeoff.landscapeLines.find((line) => line.layer === "wall-block");
  const caps = takeoff.landscapeLines.find((line) => line.layer === "wall-cap");
  const gravel = takeoff.landscapeLines.find((line) => line.layer === "wall-gravel");
  assert.equal(blocks.qty, construction.purchaseBlocks);
  assert.equal(caps.qty, construction.purchaseCaps);
  assert.equal(gravel.qty, Number(construction.gravelCuYd.toFixed(2)));
  assert.equal(blocks.meta.provenance, "calculado");
  assert.equal(takeoff.totals.wallBlocks, construction.purchaseBlocks);
  assert.equal(takeoff.totals.wallCaps, construction.purchaseCaps);

  const interactive = getQualityProfile("interactive");
  const presentation = getQualityProfile("presentation");
  assert.notEqual(interactive.gravelStoneSpacing, presentation.gravelStoneSpacing);
  assert.deepEqual(computeTakeoff(doc).landscapeLines.filter((line) => String(line.layer).startsWith("wall-")), takeoff.landscapeLines.filter((line) => String(line.layer).startsWith("wall-")));
});

test("fences keep linear footage and do not emit retaining-wall construction quantities", () => {
  const doc = applyCommand(createEmptyDocument(), {
    type: "ADD_STRUCTURE",
    structure: createStructure({
      id: "fence-1",
      kind: "fence",
      points: [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
      ],
    }),
  });
  const takeoff = computeTakeoff(doc);
  assert.equal(takeoff.landscapeLines.some((line) => line.unit === "ln_ft"), true);
  assert.equal(takeoff.landscapeLines.some((line) => String(line.layer).startsWith("wall-")), false);
  assert.equal(takeoff.totals.wallBlocks, 0);
});

test("legacy CAD takeoff extraction still ignores studioV2-only drawings", () => {
  const geometry = normalizeGeometry(serializeForRevision(sampleDoc()));
  const legacy = computeTakeoffs(geometry);
  assert.equal(Array.isArray(legacy), true);
  assert.equal(legacy.length, 0, "V1 computeTakeoffs still reads v1 layers only");
});
