import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeTakeoffs, createEmptyGeometry, formatArea, normalizeGeometry, scaleBarSpec } from "../../src/lib/cad-geometry.js";
import {
  applySizeToShape,
  arcFromThreePoints,
  measureShape,
  parseLengthToInches,
  persistableGeometry,
  resizeRectByHandle,
  rotateShape,
  setShapeSize,
  translateShapeById,
  withSyncedDimensions,
} from "../../src/lib/cad-edit.js";
import { geometryToDxf } from "../../src/lib/cad-dxf.js";
import { buildCadPlanPdf } from "../../src/lib/cad-plan-pdf.js";
import {
  createBorderedPatio,
  createConnectedWalkway,
  hardscapeMembers,
  hardscapeOuterRect,
} from "../../src/lib/cad-hardscape-design.js";

function pdfPlainText(buffer) {
  const raw = Buffer.from(buffer).toString("latin1");
  const parts = [];
  for (const match of raw.matchAll(/<([0-9A-Fa-f]+)>/g)) {
    const hex = match[1];
    if (hex.length < 2 || hex.length % 2) continue;
    let text = "";
    for (let i = 0; i < hex.length; i += 2) {
      text += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    }
    parts.push(text);
  }
  return parts.join("");
}

function patio24() {
  const geometry = createEmptyGeometry();
  geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push({
    id: "patio-24",
    type: "rect",
    layerId: "layer-hardscape",
    x: 48,
    y: 48,
    width: 288,
    height: 288,
    label: "Patio",
  });
  return geometry;
}

describe("cad phase 1 edits", () => {
  it("parses feet and inches into model inches", () => {
    assert.equal(parseLengthToInches("24 ft"), 288);
    assert.equal(parseLengthToInches("24'"), 288);
    assert.equal(parseLengthToInches("12 ft 6 in"), 150);
    assert.equal(parseLengthToInches("6 in"), 6);
  });

  it("a 24 ft by 24 ft patio is 576 sq ft and stays 576 after save normalize", () => {
    const geometry = withSyncedDimensions(patio24(), "patio-24");
    const area = computeTakeoffs(geometry).find((line) => line.unit === "sq_ft");
    assert.equal(area.qty, 576);
    assert.equal(formatArea(288 * 288), "576.0 sq ft");
    const reopened = persistableGeometry(geometry);
    const again = computeTakeoffs(reopened).find((line) => line.unit === "sq_ft");
    assert.equal(again.qty, 576);
    assert.equal(reopened.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === "patio-24").width, 288);
    const widthDim = reopened.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === "dimw-patio-24");
    assert.equal(widthDim.x2 - widthDim.x1, 288);
  });

  it("resizing the patio recalculates area and owned dimensions", () => {
    const geometry = withSyncedDimensions(patio24(), "patio-24");
    const patio = geometry.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === "patio-24");
    const resized = resizeRectByHandle(patio, "se", { x: patio.x + 240, y: patio.y + 288 });
    let next = {
      ...geometry,
      layers: geometry.layers.map((layer) => ({
        ...layer,
        shapes: layer.shapes.map((shape) => (shape.id === patio.id ? resized : shape)),
      })),
    };
    next = withSyncedDimensions(next, patio.id);
    const area = computeTakeoffs(next).find((line) => line.unit === "sq_ft");
    assert.equal(area.qty, 480);
    const widthDim = next.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === "dimw-patio-24");
    assert.equal(widthDim.x2 - widthDim.x1, 240);
  });

  it("scales an irregular patio to an exact box", () => {
    const shape = {
      id: "poly",
      type: "poly",
      closed: true,
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 80, y: 40 },
        { x: 0, y: 60 },
      ],
    };
    const sized = setShapeSize(shape, 288, 288);
    const box = measureShape(sized);
    assert.equal(Math.round(box.widthIn), 288);
    assert.equal(Math.round(box.heightIn), 288);
    assert.ok(box.areaSqFt > 0);
    assert.ok(box.areaSqFt < 576);
  });

  it("moves a patio without changing area", () => {
    const moved = translateShapeById(patio24(), "patio-24", 24, -12);
    const patio = moved.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === "patio-24");
    assert.equal(patio.x, 72);
    assert.equal(patio.y, 36);
    assert.equal(measureShape(patio).areaSqFt, 576);
  });

  it("rotates a rectangle without changing its area", () => {
    const patio = patio24().layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === "patio-24");
    const turned = rotateShape(patio, 90);
    assert.equal(measureShape(turned).areaSqFt, 576);
    assert.equal(turned.rotation, 90);
  });

  it("builds a quarter-circle arc through three points", () => {
    const arc = arcFromThreePoints({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 7.071, y: 7.071 });
    assert.ok(arc);
    assert.ok(Math.abs(arc.r - 10) < 0.05);
    assert.ok(Math.abs(Math.abs(arc.sweep) - Math.PI / 2) < 0.08);
    const lengthFt = measureShape({ type: "arc", ...arc }).lengthFt;
    assert.ok(Math.abs(lengthFt - (10 * Math.PI) / 2 / 12) < 0.05);
  });

  it("connects a walkway to the patio edge", () => {
    const patio = patio24().layers.flatMap((layer) => layer.shapes)[0];
    const pack = createConnectedWalkway(patio, { lengthIn: 120, widthIn: 48 });
    const top = Math.min(...pack.hardscape.map((shape) => shape.y));
    assert.equal(top, patio.y + patio.height);
  });

  it("phase 2: bordered 24x24 applySize regenerates borders and owned dims", () => {
    const pack = createBorderedPatio({ x: 48, y: 48, widthIn: 288, heightIn: 288, borderIn: 8 });
    const geometry = createEmptyGeometry();
    geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...pack.hardscape);
    geometry.layers.find((layer) => layer.id === "layer-dims").shapes.push(...pack.dimensions);
    const field = pack.hardscape.find((shape) => shape.hardscapeRole === "field");
    const next = applySizeToShape(geometry, field.id, 216, 288);
    const outer = hardscapeOuterRect(hardscapeMembers(next, pack.hardscapeGroupId));
    assert.equal(outer.width, 216);
    assert.equal(outer.height, 288);
    const area = computeTakeoffs(next)
      .filter((line) => line.unit === "sq_ft" && !line.assembly)
      .reduce((sum, line) => sum + line.qty, 0);
    assert.ok(Math.abs(area - 432) < 0.05);
    const dim = next.layers.flatMap((layer) => layer.shapes).find((shape) => shape.id === `dimw-${pack.hardscapeGroupId}`);
    assert.equal(dim.x2 - dim.x1, 216);
  });

  it("writes a minimal DXF and a dimensioned PDF", async () => {
    const geometry = withSyncedDimensions(patio24(), "patio-24");
    geometry.layers.find((layer) => layer.id === "layer-dims").shapes.push({
      id: "note-1",
      type: "note",
      x: 60,
      y: 40,
      text: "Entrada",
    });
    const dxf = geometryToDxf(geometry);
    assert.match(dxf, /LWPOLYLINE/);
    assert.match(dxf, /EOF/);
    assert.match(dxf, /Entrada/);
    const pdf = await buildCadPlanPdf({ geometry, title: "Patio 24" });
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    const body = pdfPlainText(pdf);
    assert.match(body, /576\.0 sq ft/);
    assert.match(body, /24 ft x 24 ft/);
    assert.match(body, /Entrada/);
  });

  it("keeps a reference image through normalize and drops blob urls", () => {
    const kept = normalizeGeometry({
      reference: {
        name: "plano.png",
        imageUrl: "data:image/png;base64,aaaa",
        widthIn: 480,
        heightIn: 360,
      },
    });
    assert.equal(kept.reference.name, "plano.png");
    assert.equal(kept.reference.widthIn, 480);
    const dropped = normalizeGeometry({
      reference: { name: "blob", imageUrl: "blob:http://local/1", widthIn: 100, heightIn: 100 },
    });
    assert.equal(dropped.reference, null);
  });

  it("scale bar length matches zoom", () => {
    const bar = scaleBarSpec({ zoom: 1, unitSystem: "imperial", targetPx: 120 });
    assert.equal(bar.label, "2 ft");
    assert.equal(bar.widthPx, 96);
  });
});
