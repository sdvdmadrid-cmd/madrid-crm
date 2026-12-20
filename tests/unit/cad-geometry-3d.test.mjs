import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createEmptyGeometry } from "../../src/lib/cad-geometry.js";
import { addOpening, createBuilding, normalizeBuilding } from "../../src/lib/cad-building.js";
import {
  adjustMeshColor,
  buildExtrusionMeshes,
  materialProps,
  parseMeshColor,
  patternKeyForShape,
  sceneBoundsFromMeshes,
} from "../../src/lib/cad-geometry-3d.js";
import { createBorderedPatio, createHouseFootprint } from "../../src/lib/cad-hardscape-design.js";

describe("cad-geometry-3d", () => {
  it("extrudes patio and walls from the same inch geometry", () => {
    const geometry = createEmptyGeometry();
    const house = createHouseFootprint({ x: 0, y: 0, widthIn: 240, heightIn: 180 });
    const patio = createBorderedPatio({ x: 48, y: 200, widthIn: 288, heightIn: 288, borderIn: 8 });
    geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(...house.siteShapes);
    geometry.layers.find((layer) => layer.id === "layer-walls").shapes.push(...house.walls);
    geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...patio.hardscape);

    const meshes = buildExtrusionMeshes(geometry);
    assert.ok(meshes.length >= 6);
    assert.ok(meshes.some((mesh) => mesh.kind === "prism" && mesh.heightIn >= 4));
    assert.ok(meshes.some((mesh) => mesh.heightIn >= 36)); // walls
    assert.ok(meshes.some((mesh) => mesh.role === "hardscape" && /^#[0-9a-f]{6}$/i.test(mesh.color)));
    assert.ok(meshes.some((mesh) => mesh.role === "border" && mesh.heightIn > 4));
    const bounds = sceneBoundsFromMeshes(meshes);
    assert.ok(bounds.span > 200);
    assert.ok(Number.isFinite(bounds.cx));
  });

  it("parses fill/stroke colors including alpha hex and rgba", () => {
    assert.equal(parseMeshColor("#2dd4bf59"), "#2dd4bf");
    assert.equal(parseMeshColor("rgba(45, 212, 191, 0.35)"), "#2dd4bf");
    assert.equal(parseMeshColor("#abc"), "#aabbcc");
    assert.equal(parseMeshColor("none", "#112233"), "#112233");
  });

  it("gives border lower roughness than field and patterned materials", () => {
    const field = { hardscapeRole: "field", pattern: "herringbone", color: "#8b9098" };
    const border = { hardscapeRole: "border-n", pattern: "soldier", color: "#8c3b2a" };
    const fieldMat = materialProps(field);
    const borderMat = materialProps(border);
    assert.ok(borderMat.roughness < fieldMat.roughness);
    assert.equal(patternKeyForShape(field), "herringbone");
    assert.equal(patternKeyForShape(border), "soldier");
    assert.ok(adjustMeshColor("#808080", { lighten: 0.1 }).startsWith("#"));

    const geometry = createEmptyGeometry();
    const patio = createBorderedPatio({ x: 0, y: 0, widthIn: 192, heightIn: 192, borderIn: 8 });
    geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...patio.hardscape);
    const meshes = buildExtrusionMeshes(geometry);
    const fieldMesh = meshes.find((mesh) => mesh.role === "hardscape");
    const borderMesh = meshes.find((mesh) => mesh.role === "border");
    assert.ok(fieldMesh.pattern);
    assert.equal(borderMesh.pattern, "soldier");
    assert.ok(borderMesh.roughness < fieldMesh.roughness);
  });

  it("emits separate wall, roof, door, window, and garage meshes even when a site photo exists", () => {
    let building = createBuilding({ id: "casa-3d", x: 0, y: 0, widthIn: 480, heightIn: 336, roofType: "gable", name: "Casa" });
    building = addOpening(building, { id: "door-1", kind: "door", wall: 0, widthIn: 36, heightIn: 80 }).building;
    building = addOpening(building, { id: "win-1", kind: "window", wall: 1, widthIn: 36, heightIn: 48 }).building;
    building = addOpening(building, { id: "gar-1", kind: "garage", wall: 2, widthIn: 96, heightIn: 84 }).building;
    building = normalizeBuilding({ ...building, geometrySource: "openstreetmap", photoTextured: true, estimated: true });
    const geometry = createEmptyGeometry();
    geometry.site = { imageUrl: "https://example.invalid/satellite.jpg", widthIn: 4000, heightIn: 4000 };
    geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(building);

    const meshes = buildExtrusionMeshes(geometry);
    const walls = meshes.filter((mesh) => mesh.part === "wall");
    const roofs = meshes.filter((mesh) => mesh.part === "roof");
    const wallIds = [...new Set(walls.map((mesh) => mesh.partId))];
    assert.deepEqual(wallIds, ["casa-3d:wall:0", "casa-3d:wall:1", "casa-3d:wall:2", "casa-3d:wall:3"]);
    assert.ok(walls.every((mesh) => mesh.kind === "prism"));
    for (const partId of wallIds) {
      const tallest = Math.max(...walls.filter((mesh) => mesh.partId === partId).map((mesh) => mesh.heightIn + (mesh.baseIn || 0)));
      assert.ok(tallest >= 36, partId);
    }
    assert.ok(roofs.length >= 2);
    assert.ok(roofs.every((mesh) => mesh.kind === "trimesh" && mesh.photoRole !== "roof-flat" && mesh.heightIn > 3));
    assert.equal(new Set(roofs.map((mesh) => mesh.partId)).size, roofs.length);
    assert.ok(meshes.some((mesh) => mesh.part === "door" && mesh.partId === "casa-3d:opening:door-1"));
    assert.ok(meshes.some((mesh) => mesh.part === "window" && mesh.partId === "casa-3d:opening:win-1"));
    assert.ok(meshes.some((mesh) => mesh.part === "garage" && mesh.partId === "casa-3d:opening:gar-1"));
    assert.ok(meshes.every((mesh) => mesh.photoRole !== "roof-flat"));
  });

  it("keeps wall, roof, and patio ids when the same drawing is meshed twice", () => {
    const geometry = createEmptyGeometry();
    let building = createBuilding({ id: "casa-ids", x: 0, y: 0, widthIn: 480, heightIn: 336, roofType: "gable", name: "Casa" });
    building = normalizeBuilding(building);
    const patio = createBorderedPatio({ x: 40, y: 360, widthIn: 288, heightIn: 288, borderIn: 8 });
    geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(building);
    geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...patio.hardscape);
    const idsOf = (list) => list.map((mesh) => mesh.partId || mesh.shapeId).filter(Boolean).sort();
    const first = idsOf(buildExtrusionMeshes(geometry));
    building.roofPitch = 8;
    const second = idsOf(buildExtrusionMeshes(geometry));
    assert.deepEqual(second, first);
    assert.ok(first.some((id) => id.startsWith("casa-ids:wall:")));
    assert.ok(first.some((id) => id.startsWith("casa-ids:roof:")));
    assert.ok(first.some((id) => patio.hardscape.some((shape) => shape.id === id)));
  });

  it("builds a thick roof, glass, and separate eave, fascia, soffit, and trim meshes", () => {
    const geometry = createEmptyGeometry();
    let building = createBuilding({ id: "arch-3d", x: 0, y: 0, widthIn: 480, heightIn: 336, roofType: "gable", roofOverhangIn: 12, siding: { type: "brick", color: "#a4452f" } });
    building = addOpening(building, { id: "door-1", kind: "door", wall: 0, widthIn: 36, heightIn: 80 }).building;
    building = addOpening(building, { id: "win-1", kind: "window", wall: 1, widthIn: 36, heightIn: 48 }).building;
    building = addOpening(building, { id: "gar-1", kind: "garage", wall: 2, widthIn: 96, heightIn: 84 }).building;
    geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(building);
    const meshes = buildExtrusionMeshes(geometry);
    const slope = meshes.find((mesh) => mesh.partId === "arch-3d:roof:slope-a");
    assert.equal(slope.kind, "trimesh");
    assert.ok(slope.positions.length >= 18 * 4, "roof slope is a volume");
    assert.equal(slope.tileW > slope.pattern.length, true);
    assert.ok(meshes.some((mesh) => mesh.part === "window" && mesh.opacity < 1 && mesh.glass === true));
    assert.ok(meshes.some((mesh) => mesh.part === "door" && mesh.kind === "prism" && mesh.heightIn >= 36));
    assert.ok(meshes.some((mesh) => mesh.part === "garage" && mesh.kind === "prism" && mesh.heightIn >= 36));
    for (const part of ["eave", "fascia", "soffit"]) {
      assert.equal(meshes.filter((mesh) => mesh.part === part).length >= 4, true, part);
    }
    assert.ok(meshes.some((mesh) => mesh.partId === "arch-3d:roof:ridge"));
    assert.ok(meshes.some((mesh) => mesh.partId === "arch-3d:trim:casing:door-1"));
    assert.ok(meshes.some((mesh) => mesh.partId === "arch-3d:trim:corner:0"));
    const wide = buildExtrusionMeshes({
      ...geometry,
      layers: geometry.layers.map((layer) => ({
        ...layer,
        shapes: layer.shapes.map((shape) => (shape.id === "arch-3d" ? { ...shape, roofOverhangIn: 24 } : shape)),
      })),
    });
    const eaveOf = (list) => list.find((mesh) => mesh.partId === "arch-3d:roof:eave:0").positions;
    assert.notDeepEqual(eaveOf(wide), eaveOf(meshes));
    assert.deepEqual(
      wide.filter((mesh) => mesh.part === "wall").map((mesh) => mesh.partId),
      meshes.filter((mesh) => mesh.part === "wall").map((mesh) => mesh.partId),
    );
  });
});
