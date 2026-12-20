import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand } from "../../src/lib/studio-v2/document/commands.js";
import { createEmptyDocument } from "../../src/lib/studio-v2/document/schema.js";
import { computeTakeoff, polygonAreaM2, polygonPerimeterM } from "../../src/lib/studio-v2/document/takeoff.js";

const rect = (w, d) => [
  { x: 0, z: 0 },
  { x: w, z: 0 },
  { x: w, z: d },
  { x: 0, z: d },
];

test("polygonAreaM2 and polygonPerimeterM compute exact metric values", () => {
  assert.equal(polygonAreaM2(rect(4, 5)), 20);
  assert.equal(polygonPerimeterM(rect(4, 5)), 18);
});

test("Hardscape, planting bed, and plant CRUD + live takeoff quantities", () => {
  let doc = createEmptyDocument();
  doc = applyCommand(doc, {
    type: "ADD_HARDSCAPE",
    hardscape: { id: "patio-1", kind: "patio", points: rect(5, 4), materialId: "paver-herringbone" },
  });
  doc = applyCommand(doc, {
    type: "ADD_BED",
    bed: { id: "bed-1", points: rect(3, 2), materialId: "bark-mulch", depthM: 0.1 },
  });
  doc = applyCommand(doc, {
    type: "ADD_PLANT",
    plant: { id: "p-1", speciesId: "tree-evergreen", name: "Pino", kind: "tree", x: 1, z: 1 },
  });
  doc = applyCommand(doc, {
    type: "ADD_PLANT",
    plant: { id: "p-2", speciesId: "shrub-green", name: "Arbusto verde", kind: "shrub", x: 2, z: 1 },
  });

  // Move vertex on patio from (5,4) to (6,4) -> area changes 20 -> 22 m2
  doc = applyCommand(doc, { type: "SET_HARDSCAPE_VERTEX", id: "patio-1", vertexIndex: 2, x: 6, z: 4 });
  assert.equal(polygonAreaM2(doc.hardscapes[0].points), 22);

  // Update pattern/material
  doc = applyCommand(doc, { type: "UPDATE_HARDSCAPE", id: "patio-1", patch: { materialId: "paver-cobble", patternRotationDeg: 45 } });
  assert.equal(doc.hardscapes[0].materialId, "paver-cobble");
  assert.equal(doc.hardscapes[0].patternRotationDeg, 45);

  // Takeoff rollup (Estimator contract: no geometry polygons included)
  const t = computeTakeoff(doc);
  assert.ok(t.totals.hardscapeSqFt > 235 && t.totals.hardscapeSqFt < 238);
  assert.ok(t.totals.bedSqFt > 64 && t.totals.bedSqFt < 65);
  assert.ok(t.totals.mulchCuYd > 0.75 && t.totals.mulchCuYd < 0.82);
  assert.equal(t.totals.plantCount, 2);
  for (const line of t.landscapeLines) {
    assert.equal(line.points, undefined, "takeoff line must never contain geometry");
    assert.equal(line.info, false);
  }
});
