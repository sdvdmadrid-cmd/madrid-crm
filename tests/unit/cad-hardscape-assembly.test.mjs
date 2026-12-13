import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applySizeToShape,
} from "../../src/lib/cad-edit.js";
import {
  computeTakeoffs,
  createEmptyGeometry,
  normalizeGeometry,
} from "../../src/lib/cad-geometry.js";
import {
  SAND_TONS_PER_CY,
  assemblyProfileForGroup,
  assemblyProfileOf,
  computeAssemblyTakeoffs,
  findAssemblyLine,
  normalizeAssemblyProfile,
  withAssemblyProfile,
  withGroupAssemblyProfile,
} from "../../src/lib/cad-hardscape-assembly.js";
import {
  createBorderedPatio,
  createBackyardPatio,
  createHouseFromCorners,
  HARDSCAPE_ROLES,
  upgradeWallHugGroupToBordered,
} from "../../src/lib/cad-hardscape-design.js";
import { cubicYardsFromArea } from "../../src/lib/cad-product-library.js";

function placePack(pack) {
  const geometry = createEmptyGeometry();
  geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...pack.hardscape);
  geometry.layers.find((layer) => layer.id === "layer-dims").shapes.push(...(pack.dimensions || []));
  return geometry;
}

describe("cad-hardscape-assembly", () => {
  it("normalizes assembly profile defaults and clamps", () => {
    const profile = normalizeAssemblyProfile({});
    assert.equal(profile.excavationDepthIn, 9);
    assert.equal(profile.baseDepthIn, 6);
    assert.equal(profile.sandDepthIn, 1);
    assert.equal(profile.fieldWastePct, 10);
    assert.equal(profile.borderWastePct, 5);
    assert.equal(profile.edgeRestraint, true);
    assert.equal(profile.sandUnit, "tons");
    assert.equal(normalizeAssemblyProfile({ excavationDepthIn: -3 }).excavationDepthIn, 9);
    assert.equal(normalizeAssemblyProfile({ fieldWastePct: 999 }).fieldWastePct, 100);
  });

  it("persists assembly settings through normalizeGeometry", () => {
    const geometry = withAssemblyProfile(createEmptyGeometry(), {
      excavationDepthIn: 10,
      baseDepthIn: 8,
      sandDepthIn: 1.5,
      fieldWastePct: 12,
      sandUnit: "cy",
      edgeRestraint: false,
    });
    const next = normalizeGeometry(geometry);
    assert.equal(next.meta.assembly.excavationDepthIn, 10);
    assert.equal(next.meta.assembly.baseDepthIn, 8);
    assert.equal(next.meta.assembly.sandDepthIn, 1.5);
    assert.equal(next.meta.assembly.fieldWastePct, 12);
    assert.equal(next.meta.assembly.sandUnit, "cy");
    assert.equal(next.meta.assembly.edgeRestraint, false);
    assert.deepEqual(assemblyProfileOf(next), next.meta.assembly);
  });

  it("24x24 ft patio yields expected cy / sq_ft / lf within tolerance", () => {
    const pack = createBorderedPatio({
      x: 0,
      y: 0,
      widthIn: 288,
      heightIn: 288,
      borderIn: 8,
    });
    const geometry = withAssemblyProfile(placePack(pack), {
      excavationDepthIn: 9,
      baseDepthIn: 6,
      sandDepthIn: 1,
      fieldWastePct: 10,
      borderWastePct: 5,
      cutsWastePct: 0,
      edgeRestraint: true,
      sandUnit: "tons",
    });

    const lines = computeAssemblyTakeoffs(geometry);
    const outerSqFt = 576;
    const fieldSqFt = ((288 - 16) * (288 - 16)) / 144;
    const borderLf = (2 * (288 + 288)) / 12;

    const excav = findAssemblyLine(lines, { layer: "excavation", unit: "cy" });
    const base = findAssemblyLine(lines, { layer: "base", unit: "cy" });
    const sand = findAssemblyLine(lines, { layer: "bedding", unit: "tons" });
    const field = findAssemblyLine(lines, { layer: "field", unit: "sq_ft" });
    const border = findAssemblyLine(lines, { layer: "border", unit: "lf" });
    const edge = findAssemblyLine(lines, { layer: "edge_restraint", unit: "lf" });

    assert.ok(Math.abs(excav.qty - cubicYardsFromArea(outerSqFt, 9)) < 0.02);
    assert.ok(Math.abs(base.qty - cubicYardsFromArea(outerSqFt, 6)) < 0.02);
    assert.ok(Math.abs(sand.qty - cubicYardsFromArea(outerSqFt, 1) * SAND_TONS_PER_CY) < 0.02);
    assert.ok(Math.abs(field.qty - fieldSqFt * 1.1) < 0.05);
    assert.ok(Math.abs(border.qty - borderLf * 1.05) < 0.05);
    assert.ok(Math.abs(edge.qty - borderLf) < 0.05);

    // Expected absolute values for contractor check
    assert.ok(Math.abs(excav.qty - 16) < 0.05); // 576*9/324 = 16
    assert.ok(Math.abs(base.qty - (576 * 6) / 324) < 0.05); // 10.666...
    assert.ok(Math.abs(fieldSqFt - ((272 * 272) / 144)) < 0.05); // ~513.78
  });

  it("waste factor changes assembly field and border quantities", () => {
    const pack = createBorderedPatio({ widthIn: 288, heightIn: 288, borderIn: 8 });
    let geometry = withAssemblyProfile(placePack(pack), {
      fieldWastePct: 0,
      borderWastePct: 0,
      cutsWastePct: 0,
    });
    const baseLines = computeAssemblyTakeoffs(geometry);
    const field0 = findAssemblyLine(baseLines, { layer: "field", unit: "sq_ft" }).qty;
    const border0 = findAssemblyLine(baseLines, { layer: "border", unit: "lf" }).qty;

    geometry = withAssemblyProfile(geometry, { fieldWastePct: 20, borderWastePct: 10, cutsWastePct: 5 });
    const nextLines = computeAssemblyTakeoffs(geometry);
    const field1 = findAssemblyLine(nextLines, { layer: "field", unit: "sq_ft" }).qty;
    const border1 = findAssemblyLine(nextLines, { layer: "border", unit: "lf" }).qty;

    assert.ok(Math.abs(field1 - field0 * 1.2 * 1.05) < 0.05);
    assert.ok(Math.abs(border1 - border0 * 1.1) < 0.05);
  });

  it("resize updates assembly quantities", () => {
    const pack = createBorderedPatio({
      x: 48,
      y: 48,
      widthIn: 288,
      heightIn: 288,
      borderIn: 8,
    });
    let geometry = withAssemblyProfile(placePack(pack), {
      excavationDepthIn: 9,
      baseDepthIn: 6,
      sandDepthIn: 1,
      fieldWastePct: 10,
      borderWastePct: 5,
    });
    const before = findAssemblyLine(computeAssemblyTakeoffs(geometry), {
      layer: "excavation",
      unit: "cy",
    }).qty;
    assert.ok(Math.abs(before - 16) < 0.05);

    const field = pack.hardscape.find((shape) => shape.hardscapeRole === "field");
    geometry = applySizeToShape(geometry, field.id, 240, 288); // 20x24 ft outer

    const afterLines = computeAssemblyTakeoffs(geometry);
    const excav = findAssemblyLine(afterLines, { layer: "excavation", unit: "cy" });
    const fieldLine = findAssemblyLine(afterLines, { layer: "field", unit: "sq_ft" });
    const border = findAssemblyLine(afterLines, { layer: "border", unit: "lf" });

    const outerSqFt = (240 * 288) / 144; // 480
    const fieldSqFt = ((240 - 16) * (288 - 16)) / 144;
    const borderLf = (2 * (240 + 288)) / 12;

    assert.ok(Math.abs(excav.qty - cubicYardsFromArea(outerSqFt, 9)) < 0.05);
    assert.ok(Math.abs(fieldLine.qty - fieldSqFt * 1.1) < 0.05);
    assert.ok(Math.abs(border.qty - borderLf * 1.05) < 0.05);
    assert.ok(excav.qty < before);
  });

  it("computeTakeoffs includes assembly lines without writing estimates", () => {
    const pack = createBorderedPatio({ widthIn: 288, heightIn: 288, borderIn: 8 });
    const geometry = placePack(pack);
    const lines = computeTakeoffs(geometry);
    assert.ok(lines.some((line) => line.assembly && line.layer === "base"));
    assert.ok(lines.some((line) => line.assembly && line.layer === "excavation"));
    assert.ok(!JSON.stringify(lines).includes('"points"'));
  });

  it("wall-hug axis-aligned patio becomes bordered soldier strips", () => {
    let geometry = createEmptyGeometry();
    geometry.site = { x: 0, y: 0, widthIn: 2400, heightIn: 1600 };
    const house = createHouseFromCorners([
      { x: 100, y: 100 },
      { x: 580, y: 100 },
      { x: 580, y: 400 },
      { x: 100, y: 400 },
    ]);
    geometry.layers = geometry.layers.map((layer) => {
      if (layer.id === "layer-site") return { ...layer, shapes: [...layer.shapes, ...house.siteShapes] };
      if (layer.id === "layer-walls") return { ...layer, shapes: [...layer.shapes, ...house.walls] };
      if (layer.id === "layer-dims") return { ...layer, shapes: [...layer.shapes, ...(house.dimensions || [])] };
      return layer;
    });
    const pack = createBackyardPatio(geometry, { depthIn: 240, widthIn: 240 });
    assert.ok(pack.hardscapeGroupId);
    assert.equal(pack.bordered, true);
    assert.ok(pack.hardscape.every((shape) => shape.hardscapeGroupId === pack.hardscapeGroupId));
    assert.equal(pack.hardscape.find((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.FIELD)?.type, "rect");
    assert.ok(pack.hardscape.some((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.BORDER_N));
    geometry = placePack({
      hardscape: pack.hardscape,
      dimensions: pack.dimensions,
    });
    geometry.site = { x: 0, y: 0, widthIn: 2400, heightIn: 1600 };
    const lines = computeAssemblyTakeoffs(geometry);
    assert.ok(lines.some((line) => line.assembly && line.layer === "excavation" && line.qty > 0));
    assert.ok(lines.some((line) => line.assembly && line.layer === "border" && line.unit === "lf"));
    assert.ok(lines.some((line) => line.assembly && line.layer === "field" && line.hardscapeGroupId));
    assert.ok(lines.every((line) => !line.points));
  });

  it("per-group assembly override changes only that patio takeoff", () => {
    const a = createBorderedPatio({
      x: 0,
      y: 0,
      widthIn: 288,
      heightIn: 288,
      borderIn: 8,
      hardscapeGroupId: "hg-a",
    });
    const b = createBorderedPatio({
      x: 400,
      y: 0,
      widthIn: 288,
      heightIn: 288,
      borderIn: 8,
      hardscapeGroupId: "hg-b",
    });
    let geometry = placePack({
      hardscape: [...a.hardscape, ...b.hardscape],
      dimensions: [...(a.dimensions || []), ...(b.dimensions || [])],
    });
    geometry = withAssemblyProfile(geometry, { fieldWastePct: 0, borderWastePct: 0, cutsWastePct: 0 });
    geometry = withGroupAssemblyProfile(geometry, "hg-a", { fieldWastePct: 20 });
    assert.equal(assemblyProfileForGroup(geometry, "hg-a").fieldWastePct, 20);
    assert.equal(assemblyProfileForGroup(geometry, "hg-b").fieldWastePct, 0);
    const next = normalizeGeometry(geometry);
    assert.equal(next.meta.assembliesByGroupId["hg-a"].fieldWastePct, 20);

    const lines = computeAssemblyTakeoffs(next);
    const fieldA = lines.find((line) => line.layer === "field" && line.unit === "sq_ft" && line.hardscapeGroupId === "hg-a");
    const fieldB = lines.find((line) => line.layer === "field" && line.unit === "sq_ft" && line.hardscapeGroupId === "hg-b");
    assert.ok(fieldA && fieldB);
    assert.ok(Math.abs(fieldA.qty - fieldB.qty * 1.2) < 0.05);
  });

  it("upgradeWallHugGroupToBordered regenerates soldier strips", () => {
    const legacyField = {
      id: "field-legacy",
      type: "poly",
      layerId: "layer-hardscape",
      points: [
        { x: 0, y: 0 },
        { x: 240, y: 0 },
        { x: 240, y: 180 },
        { x: 0, y: 180 },
      ],
      closed: true,
      hardscapeGroupId: "hg-legacy",
      hardscapeRole: HARDSCAPE_ROLES.FIELD,
      productId: "cad-unilock-beacon-hill-alpine-grey",
      pattern: "herringbone",
      borderIn: 8,
    };
    const legacyBorder = {
      id: "border-legacy",
      type: "line",
      layerId: "layer-hardscape",
      x1: 0,
      y1: 0,
      x2: 240,
      y2: 0,
      hardscapeGroupId: "hg-legacy",
      hardscapeRole: "border",
      productId: "cad-unilock-copthorne-burnt-clay",
    };
    let geometry = placePack({ hardscape: [legacyField, legacyBorder], dimensions: [] });
    geometry = upgradeWallHugGroupToBordered(geometry, "hg-legacy", { borderIn: 8 });
    assert.ok(geometry);
    const members = geometry.layers
      .find((layer) => layer.id === "layer-hardscape")
      .shapes.filter((shape) => shape.hardscapeGroupId === "hg-legacy");
    assert.equal(members.length, 5);
    assert.ok(members.some((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.BORDER_N));
    assert.equal(members.find((shape) => shape.hardscapeRole === HARDSCAPE_ROLES.FIELD)?.type, "rect");
  });
});
