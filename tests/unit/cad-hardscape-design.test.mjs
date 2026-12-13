import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeTakeoffs, createEmptyGeometry } from "../../src/lib/cad-geometry.js";
import {
  applySizeToShape,
  resizeRectByHandle,
  syncHardscapeAfterRectEdit,
} from "../../src/lib/cad-edit.js";
import { CAD_PRODUCTS } from "../../src/lib/cad-product-library.js";
import {
  createBorderedPatio,
  createConnectedWalkway,
  createFirePitRing,
  fieldProductOptions,
  hardscapeMembers,
  hardscapeOuterRect,
  soldierBorderLf,
} from "../../src/lib/cad-hardscape-design.js";

function placePack(pack) {
  const geometry = createEmptyGeometry();
  geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...pack.hardscape);
  geometry.layers.find((layer) => layer.id === "layer-dims").shapes.push(...(pack.dimensions || []));
  return geometry;
}

describe("cad-hardscape-design", () => {
  it("builds a Unilock patio with soldier border", () => {
    const pack = createBorderedPatio({
      widthIn: 192,
      heightIn: 192,
      borderIn: 8,
    });
    assert.equal(pack.hardscape.length, 5);
    assert.equal(pack.hardscape[0].pattern, "herringbone");
    assert.ok(pack.hardscape[0].productId.includes("unilock"));
    assert.equal(pack.hardscape[1].pattern, "soldier");
    assert.ok(pack.hardscapeGroupId);
    assert.equal(pack.hardscape[0].hardscapeRole, "field");
    assert.equal(pack.hardscape[0].hardscapeGroupId, pack.hardscapeGroupId);
    assert.equal(pack.dimensions[0].ownerId, pack.hardscapeGroupId);
    const geometry = placePack(pack);
    const area = computeTakeoffs(geometry)
      .filter((line) => line.unit === "sq_ft" && !line.assembly)
      .reduce((sum, line) => sum + line.qty, 0);
    assert.ok(Math.abs(area - 256) < 0.01);
  });

  it("field options mix more than one brand", () => {
    const brands = new Set(fieldProductOptions(CAD_PRODUCTS).map((item) => item.brand).filter(Boolean));
    assert.ok(brands.size >= 3);
  });

  it("builds a fire pit with a band", () => {
    const pack = createFirePitRing();
    assert.equal(pack.hardscape[0].type, "circle");
    assert.equal(pack.features[0].symbol, "fire");
  });

  it("24x24 bordered patio keeps area and soldier lf after exact resize to 20x24", () => {
    const pack = createBorderedPatio({
      x: 48,
      y: 48,
      widthIn: 288,
      heightIn: 288,
      borderIn: 8,
    });
    let geometry = placePack(pack);
    const beforeArea = computeTakeoffs(geometry)
      .filter((line) => line.unit === "sq_ft" && !line.assembly)
      .reduce((sum, line) => sum + line.qty, 0);
    assert.ok(Math.abs(beforeArea - 576) < 0.05);

    const field = pack.hardscape.find((shape) => shape.hardscapeRole === "field");
    geometry = applySizeToShape(geometry, field.id, 240, 288);

    const members = hardscapeMembers(geometry, pack.hardscapeGroupId);
    const outer = hardscapeOuterRect(members);
    assert.equal(outer.width, 240);
    assert.equal(outer.height, 288);
    assert.equal(outer.borderIn, 8);

    const regenerated = members.find((shape) => shape.hardscapeRole === "border-n");
    assert.equal(regenerated.width, 240);
    assert.equal(regenerated.height, 8);
    assert.equal(regenerated.y, outer.y);

    const fieldNext = members.find((shape) => shape.hardscapeRole === "field");
    assert.equal(fieldNext.width, 240 - 16);
    assert.equal(fieldNext.height, 288 - 16);
    assert.equal(fieldNext.pattern, "herringbone");

    const area = computeTakeoffs(geometry)
      .filter((line) => line.unit === "sq_ft" && !line.assembly)
      .reduce((sum, line) => sum + line.qty, 0);
    assert.ok(Math.abs(area - 480) < 0.05, `expected ~480 sq ft, got ${area}`);

    const lf = soldierBorderLf(outer);
    assert.ok(Math.abs(lf - (2 * (240 + 288)) / 12) < 0.01);

    const widthDim = geometry.layers
      .flatMap((layer) => layer.shapes)
      .find((shape) => shape.id === `dimw-${pack.hardscapeGroupId}`);
    assert.equal(widthDim.x2 - widthDim.x1, 240);
    assert.equal(widthDim.ownerId, pack.hardscapeGroupId);
  });

  it("corner-resizing the field regenerates soldier strips and hatch bounds", () => {
    const pack = createBorderedPatio({
      x: 60,
      y: 60,
      widthIn: 288,
      heightIn: 288,
      borderIn: 8,
    });
    const geometry = placePack(pack);
    const field = pack.hardscape.find((shape) => shape.hardscapeRole === "field");
    const edited = resizeRectByHandle(field, "se", {
      x: field.x + 200,
      y: field.y + 200,
    });
    const next = syncHardscapeAfterRectEdit(geometry, field.id, edited);
    const members = hardscapeMembers(next, pack.hardscapeGroupId);
    const outer = hardscapeOuterRect(members);
    assert.equal(outer.width, 200 + 16);
    assert.equal(outer.height, 200 + 16);

    const east = members.find((shape) => shape.hardscapeRole === "border-e");
    assert.equal(east.x + east.width, outer.x + outer.width);
    assert.equal(east.pattern, "soldier");
    // Hatch is derived from rect x/y/width/height at render — updated boxes mean fresh joints.
    assert.equal(east.width, 8);
    assert.equal(members.find((shape) => shape.hardscapeRole === "field").width, 200);
  });

  it("keeps a connected walkway seated on the patio south edge after patio resize", () => {
    const patio = createBorderedPatio({
      x: 48,
      y: 48,
      widthIn: 288,
      heightIn: 288,
      borderIn: 8,
    });
    let geometry = placePack(patio);
    const field = patio.hardscape.find((shape) => shape.hardscapeRole === "field");
    const walk = createConnectedWalkway(field, { lengthIn: 120, widthIn: 48, geometry });
    geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...walk.hardscape);
    geometry.layers.find((layer) => layer.id === "layer-dims").shapes.push(...walk.dimensions);

    const beforeOuter = hardscapeOuterRect(hardscapeMembers(geometry, patio.hardscapeGroupId));
    const walkBefore = hardscapeOuterRect(hardscapeMembers(geometry, walk.hardscapeGroupId));
    assert.equal(walkBefore.y, beforeOuter.y + beforeOuter.height);
    assert.equal(walk.hardscape[0].attachedToGroupId, patio.hardscapeGroupId);

    geometry = applySizeToShape(geometry, field.id, 360, 240);
    const afterOuter = hardscapeOuterRect(hardscapeMembers(geometry, patio.hardscapeGroupId));
    const walkAfter = hardscapeOuterRect(hardscapeMembers(geometry, walk.hardscapeGroupId));
    assert.equal(afterOuter.width, 360);
    assert.equal(afterOuter.height, 240);
    assert.equal(walkAfter.y, afterOuter.y + afterOuter.height);
    assert.equal(walkAfter.width, walkBefore.width);
    assert.equal(walkAfter.height, walkBefore.height);
    const centered = afterOuter.x + (afterOuter.width - walkAfter.width) / 2;
    assert.ok(Math.abs(walkAfter.x - centered) < 0.01);

    const area = computeTakeoffs(geometry)
      .filter((line) => line.unit === "sq_ft" && !line.assembly)
      .reduce((sum, line) => sum + line.qty, 0);
    const expected = (360 * 240 + walkAfter.width * walkAfter.height) / 144;
    assert.ok(Math.abs(area - expected) < 0.08, `takeoff ${area} vs ${expected}`);
  });
});
