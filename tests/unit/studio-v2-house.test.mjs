import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand } from "../../src/lib/studio-v2/document/commands.js";
import { createBuilding, createEmptyDocument, createOpening, createStarterOpenings } from "../../src/lib/studio-v2/document/schema.js";
import { layoutWallOpenings } from "../../src/lib/studio-v2/engine/HouseBuilder.js";

test("layoutWallOpenings sorts openings and prevents overlaps", () => {
  const ops = [
    createOpening({ offsetRatio: 0.7, widthM: 1.5, heightM: 1.3 }),
    createOpening({ offsetRatio: 0.3, widthM: 1.5, heightM: 1.3 }),
    createOpening({ offsetRatio: 0.5, widthM: 1.2, heightM: 1.3 }),
  ];
  const placed = layoutWallOpenings(10, 2.8, ops);
  assert.equal(placed.length, 3);
  for (let i = 1; i < placed.length; i++) {
    assert.ok(placed[i].start >= placed[i - 1].end, "openings must not overlap");
  }
});

test("layoutWallOpenings drops openings that cannot fit on a narrow wall", () => {
  const ops = [
    createOpening({ offsetRatio: 0.5, widthM: 4.5, heightM: 2.1, kind: "garage_door" }),
  ];
  const placed = layoutWallOpenings(0.6, 2.8, ops);
  assert.equal(placed.length, 0);
});

test("Building edit commands update dimensions, roof, openings, and materials", () => {
  const b = createBuilding({ id: "h1", widthM: 12, depthM: 8, openings: createStarterOpenings("primary") });
  let doc = createEmptyDocument({ buildings: [b] });
  const initialOps = doc.buildings[0].openings.length;

  doc = applyCommand(doc, { type: "UPDATE_BUILDING", id: "h1", patch: { widthM: 14, stories: 2, roof: { type: "hip", pitch: 9 } } });
  assert.equal(doc.buildings[0].widthM, 14);
  assert.equal(doc.buildings[0].stories, 2);
  assert.equal(doc.buildings[0].roof.type, "hip");
  assert.equal(doc.buildings[0].roof.pitch, 9);

  doc = applyCommand(doc, { type: "ADD_OPENING", buildingId: "h1", opening: { id: "win-new", kind: "window", wallIndex: 1, widthM: 1.4 } });
  assert.equal(doc.buildings[0].openings.length, initialOps + 1);

  doc = applyCommand(doc, { type: "UPDATE_OPENING", buildingId: "h1", openingId: "win-new", patch: { shutters: true } });
  assert.equal(doc.buildings[0].openings.find((o) => o.id === "win-new").shutters, true);

  doc = applyCommand(doc, { type: "DELETE_OPENING", buildingId: "h1", openingId: "win-new" });
  assert.equal(doc.buildings[0].openings.length, initialOps);

  doc = applyCommand(doc, { type: "DELETE_BUILDING", id: "h1" });
  assert.equal(doc.buildings.length, 0);
});
