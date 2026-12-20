import test from "node:test";
import assert from "node:assert/strict";
import { createBuilding, createEmptyDocument, createLight, createStructure } from "../../src/lib/studio-v2/document/schema.js";
import { applyCommand } from "../../src/lib/studio-v2/document/commands.js";
import { computeTakeoff } from "../../src/lib/studio-v2/document/takeoff.js";
import { resolvePlantElevation } from "../../src/lib/studio-v2/engine/PlantingBuilder.js";

test("createBuilding preserves backward-compatible defaults for new architectural fields", () => {
  const b = createBuilding({ widthM: 12, depthM: 8 });
  assert.equal(b.wings.length, 0);
  assert.equal(b.wainscot.enabled, false);
  assert.equal(b.chimney.enabled, false);
  assert.equal(b.coachLights, false);
  assert.equal(b.frieze, true);
  assert.equal(b.porch.roofStyle, "gable");
  assert.equal(b.porch.columnStyle, "craftsman");
});

test("resolvePlantElevation seats plants flush on top of mulch beds and 0 on turf", () => {
  const beds = [
    {
      depthM: 0.09,
      points: [
        { x: 0, z: 0 },
        { x: 4, z: 0 },
        { x: 4, z: 4 },
        { x: 0, z: 4 },
      ],
    },
  ];
  assert.equal(resolvePlantElevation(10, 10, beds), 0);
  assert.ok(Math.abs(resolvePlantElevation(2, 2, beds) - 0.11) < 1e-6);
  assert.ok(Math.abs(resolvePlantElevation(2, 2, beds, -0.02) - 0.09) < 1e-6);
});

test("ADD_STRUCTURE / DELETE_STRUCTURE / ADD_LIGHT commands are immutable and emit additive takeoff lines", () => {
  const empty = createEmptyDocument();
  const baseTakeoff = computeTakeoff(empty);
  assert.equal(baseTakeoff.landscapeLines.length, 0);

  const wall = createStructure({
    kind: "retaining_wall",
    name: "Muro patio",
    points: [
      { x: 0, z: 0 },
      { x: 3.048, z: 0 }, // exactly 10 ft
    ],
  });
  let doc = applyCommand(empty, { type: "ADD_STRUCTURE", structure: wall });
  assert.equal(empty.structures.length, 0);
  assert.equal(doc.structures.length, 1);

  doc = applyCommand(doc, { type: "ADD_STRUCTURE", structure: createStructure({ kind: "firepit", x: 1, z: 1 }) });
  doc = applyCommand(doc, { type: "ADD_LIGHT", light: createLight({ x: 0, z: 2 }) });

  const takeoff = computeTakeoff(doc);
  const wallLine = takeoff.landscapeLines.find((l) => l.unit === "ln_ft");
  assert.ok(wallLine && Math.abs(wallLine.qty - 10) < 0.2);
  assert.ok(takeoff.landscapeLines.some((l) => l.layer === "structure" && l.unit === "ea"));
  assert.ok(takeoff.landscapeLines.some((l) => l.layer === "light" && l.qty === 1));

  const removed = applyCommand(doc, { type: "DELETE_STRUCTURE", id: wall.id });
  assert.equal(removed.structures.length, 1);
});
