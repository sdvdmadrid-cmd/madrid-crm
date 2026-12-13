import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createEmptyGeometry } from "../../src/lib/cad-geometry.js";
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
});
