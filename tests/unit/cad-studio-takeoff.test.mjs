import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { computeTakeoffs, createEmptyGeometry, normalizeGeometry } from "../../src/lib/cad-geometry.js";
import {
  assertTakeoffRowHasNoGeometry,
  hasStudioV2Document,
  resolvePersistedTakeoffs,
  takeoffInsertPayload,
} from "../../src/lib/cad-studio-takeoff.js";
import { applyCommand } from "../../src/lib/studio-v2/document/commands.js";
import { serializeForRevision } from "../../src/lib/studio-v2/document/migrate-v1.js";
import {
  createBuilding,
  createEmptyDocument,
  createHardscape,
  createStructure,
  PROVENANCE,
} from "../../src/lib/studio-v2/document/schema.js";
import { computeTakeoff } from "../../src/lib/studio-v2/document/takeoff.js";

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

function quantityKey(line) {
  return `${line.label}|${Number(line.qty)}|${line.unit}`;
}

function documentQuantityRows(doc) {
  const takeoff = computeTakeoff(doc);
  return [...(takeoff.buildingLines || []), ...(takeoff.landscapeLines || [])].map((line) => ({
    label: line.label,
    qty: Number(line.qty),
    unit: line.unit,
  }));
}

test("V1 drawings keep the existing computeTakeoffs result", () => {
  const geometry = createEmptyGeometry({ templateKey: "patio_12x12" });
  const resolved = resolvePersistedTakeoffs(geometry);
  assert.equal(hasStudioV2Document(geometry), false);
  assert.equal(resolved.source, "v1");
  assert.deepEqual(resolved.rows, computeTakeoffs(geometry));
  const area = resolved.rows.find((line) => line.unit === "sq_ft");
  assert.equal(area?.qty, 144);
});

test("studioV2 drawings use computeTakeoff as the exclusive quantity source", () => {
  const doc = sampleDoc();
  const geometry = normalizeGeometry(serializeForRevision(doc));
  const resolved = resolvePersistedTakeoffs(geometry);
  const expected = documentQuantityRows(doc);

  assert.equal(resolved.source, "studio-v2");
  assert.deepEqual(
    resolved.rows.map(quantityKey),
    expected.map(quantityKey),
  );
  assert.equal(computeTakeoffs(geometry).length, 0);
  assert.equal(resolved.rows.find((line) => line.unit === "ln_ft" && line.qty === 29.2)?.qty, 29.2);
  assert.equal(resolved.rows.find((line) => /bloques/.test(line.label))?.qty, 67);
  assert.equal(resolved.rows.find((line) => /tapas/.test(line.label))?.qty, 22);
  assert.equal(resolved.rows.find((line) => /grava/.test(line.label))?.qty, 2.99);
});

test("mixed V1 shapes and studioV2 never combine both quantity sources", () => {
  const doc = sampleDoc();
  const mixed = serializeForRevision(doc, createEmptyGeometry({ templateKey: "patio_12x12" }));
  const geometry = normalizeGeometry(mixed);
  const v1 = computeTakeoffs(geometry);
  const resolved = resolvePersistedTakeoffs(geometry);

  assert.ok(v1.some((line) => line.unit === "sq_ft" && line.qty === 144));
  assert.equal(resolved.source, "studio-v2");
  assert.equal(
    resolved.rows.some((line) => line.qty === 144 && line.unit === "sq_ft"),
    false,
  );
  assert.deepEqual(
    resolved.rows.map(quantityKey),
    documentQuantityRows(doc).map(quantityKey),
  );
});

test("persisted studio rows contain only label, qty, and unit", () => {
  const geometry = normalizeGeometry(serializeForRevision(sampleDoc()));
  const resolved = resolvePersistedTakeoffs(geometry);
  for (const row of resolved.rows) {
    assert.deepEqual(Object.keys(row).sort(), ["label", "qty", "unit"]);
    assertTakeoffRowHasNoGeometry(row);
    const payload = takeoffInsertPayload(row, {
      source: "studio-v2",
      tenantId: "tenant-a",
      drawingId: "drawing-a",
      revisionId: "revision-a",
    });
    assert.equal(payload.label, row.label);
    assert.equal(payload.qty, row.qty);
    assert.equal(payload.unit, row.unit);
    assert.equal(payload.waste_pct, 0);
    assert.deepEqual(payload.source_shape_ids, []);
    assert.equal("meta" in payload, false);
    assert.equal("points" in payload, false);
    assert.equal("geometry" in payload, false);
  }
});

test("repeated resolution of the same studio document is stable and not doubled", () => {
  const geometry = normalizeGeometry(serializeForRevision(sampleDoc()));
  const first = resolvePersistedTakeoffs(geometry);
  const second = resolvePersistedTakeoffs(geometry);
  assert.equal(first.rows.length, second.rows.length);
  assert.deepEqual(first.rows, second.rows);
  assert.equal(new Set(first.rows.map(quantityKey)).size, first.rows.length);
});

test("updated studio geometry replaces quantities instead of keeping stale lines", () => {
  const original = sampleDoc();
  const updated = applyCommand(original, {
    type: "UPDATE_STRUCTURE",
    id: "wall-1",
    patch: {
      points: [
        { x: 0, z: 0 },
        { x: 4.064, z: 0 },
      ],
    },
  });
  const before = resolvePersistedTakeoffs(normalizeGeometry(serializeForRevision(original)));
  const after = resolvePersistedTakeoffs(normalizeGeometry(serializeForRevision(updated)));
  assert.equal(before.rows.find((line) => /bloques/.test(line.label))?.qty, 67);
  assert.notEqual(after.rows.find((line) => /bloques/.test(line.label))?.qty, 67);
  assert.deepEqual(
    after.rows.map(quantityKey),
    documentQuantityRows(updated).map(quantityKey),
  );
});

test("V1 insert payload still stores waste and source shape ids", () => {
  const geometry = createEmptyGeometry({ templateKey: "patio_12x12" });
  const line = computeTakeoffs(geometry).find((row) => row.unit === "sq_ft");
  const payload = takeoffInsertPayload(line, {
    source: "v1",
    tenantId: "tenant-a",
    drawingId: "drawing-a",
    revisionId: "revision-a",
  });
  assert.equal(payload.qty, 144);
  assert.equal(payload.waste_pct, Number(line.wastePct || 0));
  assert.deepEqual(payload.source_shape_ids, line.sourceShapeIds);
});

test("save path scopes takeoff writes by tenant and current revision", () => {
  const source = readFileSync(path.join(process.cwd(), "src/lib/cad-drawings-server.js"), "utf8");
  assert.match(source, /resolvePersistedTakeoffs\(geometry\)/);
  assert.match(source, /\.from\("cad_takeoffs"\)[\s\S]*\.delete\(\)[\s\S]*\.eq\("tenant_id", tenantId\)[\s\S]*\.eq\("drawing_id", drawingId\)[\s\S]*\.eq\("revision_id", revision\.id\)/);
  assert.match(source, /takeoffInsertPayload/);
  assert.doesNotMatch(source, /computeTakeoffs\(geometry\)/);
  const geometrySource = readFileSync(path.join(process.cwd(), "src/lib/cad-geometry.js"), "utf8");
  assert.match(geometrySource, /export function computeTakeoffs\(geometry = \{\}\)/);
  const estimateSource = readFileSync(path.join(process.cwd(), "src/lib/cad-takeoff-to-estimate.js"), "utf8");
  assert.match(estimateSource, /computeTakeoffs/);
});
