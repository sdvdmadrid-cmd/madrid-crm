import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { buildStructureMesh } from "../../src/lib/studio-v2/engine/HardscapeBuilder.js";
import { countGravelTriangles } from "../../src/lib/studio-v2/engine/GravelField.js";
import { GrassField } from "../../src/lib/studio-v2/engine/GrassField.js";
import { getQualityProfile, normalizeQuality, resolveRenderQuality } from "../../src/lib/studio-v2/engine/QualityProfile.js";

const matLib = {
  getTextureInfo: () => ({ repeatM: 1.8 }),
  getMaterial: () => new THREE.MeshStandardMaterial({ color: "#ffffff" }),
};

test("quality profiles keep presentation richer than interactive without exploding budgets", () => {
  assert.equal(normalizeQuality("high"), "presentation");
  assert.equal(normalizeQuality("auto"), "auto");
  assert.equal(resolveRenderQuality("auto", "presentation"), "presentation");
  const interactive = getQualityProfile("interactive");
  const presentation = getQualityProfile("presentation");
  assert.ok(presentation.grassBudget > interactive.grassBudget);
  assert.ok(presentation.grassBudget <= 12000);
  assert.ok(interactive.grassBudget <= 8000);
  assert.ok(presentation.pixelRatioCap <= 1.25);
  assert.equal(presentation.aoHalfRes, true);
});

test("retaining-wall gravel stays a readable bed with a bounded triangle cost", () => {
  const wall = buildStructureMesh(
    {
      id: "wall-gravel",
      kind: "retaining_wall",
      heightM: 0.52,
      thicknessM: 0.34,
      points: [
        { x: 0, z: 0 },
        { x: 8, z: 0 },
      ],
    },
    matLib,
    { quality: "presentation" },
  );
  let pebbles = 0;
  let toes = 0;
  wall.traverse((child) => {
    if (child.userData?.role === "gravel-pebbles") pebbles += child.count || 0;
    if (child.userData?.role === "gravel-toe") toes++;
  });
  assert.ok(toes >= 1, "gravel bed should remain visible");
  assert.ok(pebbles > 20, "near river-rock units should remain readable");
  assert.ok(pebbles < 900, "gravel should not return to a dense pebble field");
  assert.ok(countGravelTriangles(wall) < 80000, "gravel should stay far below the old million-triangle collar");
});

test("grass field respects the quality budget and stays camera-local", () => {
  const group = new THREE.Group();
  const grass = new GrassField(group);
  grass.setQuality("interactive");
  grass.setCoverage({
    exclusions: [],
    edgeBlockers: [],
    hardscapeBlockers: [],
    wallEdges: [],
    center: { x: 0, z: 0 },
  });
  grass.setFocus(0, 0);
  assert.ok(grass.count > 200, "interactive lawn should still show near tufts");
  assert.ok(grass.count <= 7200, "interactive lawn should stay inside its tuft budget");
  grass.setQuality("presentation");
  assert.ok(grass.count <= 12000, "presentation lawn should stay inside its tuft budget");
  grass.dispose();
});
