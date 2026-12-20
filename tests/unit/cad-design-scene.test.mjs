/**
 * Design-scene fixture.
 * One 40 ft × 28 ft gable house (door, window, garage opening) and one 24 ft bordered patio.
 * Rebuild time is the cost of creating that Three.js group and nothing else.
 * The geographic tile layer is not constructed and no network is used.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import * as THREE from "three";
import { createEmptyGeometry } from "../../src/lib/cad-geometry.js";
import { addOpening, createBuilding, normalizeBuilding } from "../../src/lib/cad-building.js";
import { createBorderedPatio } from "../../src/lib/cad-hardscape-design.js";
import {
  buildDesignGroup,
  clearPatternTextureCache,
  designSceneProfile,
  disposeDesignGroup,
  geographicViewKey,
  replaceDesignGroup,
} from "../../src/lib/cad-design-scene.js";

function fixture() {
  const geometry = createEmptyGeometry();
  let building = createBuilding({ id: "casa-design", x: 0, y: 0, widthIn: 40 * 12, heightIn: 28 * 12, roofType: "gable", name: "Casa" });
  building = addOpening(building, { id: "door-1", kind: "door", wall: 0, widthIn: 36, heightIn: 80 }).building;
  building = addOpening(building, { id: "win-1", kind: "window", wall: 1, widthIn: 36, heightIn: 48 }).building;
  building = addOpening(building, { id: "gar-1", kind: "garage", wall: 2, widthIn: 96, heightIn: 84 }).building;
  building = normalizeBuilding({ ...building, geometrySource: "openstreetmap", estimated: true, roofPitch: 6 });
  const patio = createBorderedPatio({ x: 48, y: 400, widthIn: 24 * 12, heightIn: 24 * 12, borderIn: 8 });
  geometry.site = { lat: 30.2672, lng: -97.7431, address: "500 W 6th St, Austin, TX", widthIn: 4000, heightIn: 4000 };
  geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(building);
  geometry.layers.find((layer) => layer.id === "layer-hardscape").shapes.push(...patio.hardscape);
  return { geometry, building, patio };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

describe("design scene", () => {
  it("keeps part ids and does not change the map key when the drawing changes", () => {
    const { geometry, patio } = fixture();
    const before = geographicViewKey(geometry.site);
    const first = buildDesignGroup(THREE, geometry, { space: "plan" });
    const profile = designSceneProfile(first);
    assert.ok(profile.partIds.includes("casa-design:wall:0"));
    assert.ok(profile.partIds.some((id) => id.startsWith("casa-design:roof:")));
    assert.ok(profile.partIds.includes("casa-design:opening:door-1"));
    assert.ok(profile.shapeIds.some((id) => patio.hardscape.some((shape) => shape.id === id)));
    geometry.layers.find((layer) => layer.id === "layer-site").shapes[0].roofPitch = 9;
    const second = buildDesignGroup(THREE, geometry, { space: "plan" });
    assert.deepEqual(designSceneProfile(second).partIds.sort(), profile.partIds.sort());
    assert.equal(geographicViewKey(geometry.site), before);
    disposeDesignGroup(first);
    disposeDesignGroup(second);
  });

  it("disposes geometries and materials when the design group is replaced", () => {
    const { geometry } = fixture();
    const parent = new THREE.Group();
    parent.name = "tiles-stay-outside";
    const tile = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    tile.name = "geographic-tile";
    parent.add(tile);
    const first = buildDesignGroup(THREE, geometry, { space: "plan" });
    const liveGeometry = first.userData.ledger.geometries[0];
    const replaced = replaceDesignGroup(parent, null, first);
    assert.equal(replaced, first);
    assert.equal(parent.children.includes(tile), true);
    const second = buildDesignGroup(THREE, geometry, { space: "enu", site: geometry.site });
    replaceDesignGroup(parent, first, second);
    assert.equal(liveGeometry.userData.designDisposed, true);
    assert.equal(first.userData.ledger.geometries.length, 0);
    assert.equal(first.userData.ledger.materials.length, 0);
    assert.equal(parent.children.includes(first), false);
    assert.equal(parent.children.includes(tile), true);
    assert.equal(tile.geometry.userData.designDisposed, undefined);
    const removed = disposeDesignGroup(second);
    assert.ok(removed.geometries > 0);
    assert.ok(removed.materials > 0);
    assert.equal(second.userData.ledger.geometries.length, 0);
    tile.geometry.dispose();
    tile.material.dispose();
  });

  it("rebuilds the fixture design group within 50 ms", () => {
    const { geometry } = fixture();
    let current = buildDesignGroup(THREE, geometry, { space: "plan" });
    const scene = designSceneProfile(current);
    const samples = [];
    for (let i = 0; i < 11; i += 1) {
      const started = performance.now();
      const next = buildDesignGroup(THREE, geometry, { space: "plan" });
      samples.push(performance.now() - started);
      disposeDesignGroup(current);
      current = next;
    }
    disposeDesignGroup(current);
    const result = {
      hardware: {
        cpu: os.cpus()[0]?.model || "",
        cores: os.cpus().length,
        ramGb: Math.round(os.totalmem() / (1024 ** 3)),
        platform: `${os.platform()} ${os.release()}`,
        arch: os.arch(),
      },
      scene,
      rebuildMs: {
        median: Math.round(median(samples) * 100) / 100,
        max: Math.round(Math.max(...samples) * 100) / 100,
        samples: samples.map((value) => Math.round(value * 100) / 100),
      },
    };
    console.log(`DESIGN_SCENE_PROFILE ${JSON.stringify(result)}`);
    assert.ok(scene.meshes >= 8, `fixture produced ${scene.meshes} meshes`);
    assert.ok(result.rebuildMs.median < 50, `median rebuild ${result.rebuildMs.median} ms`);
  });

  it("rebuilds the architectural fixture within 50 ms and keeps the map key", () => {
    clearPatternTextureCache();
    const { geometry } = fixture();
    const house = geometry.layers.find((layer) => layer.id === "layer-site").shapes[0];
    house.siding = { type: "brick", color: "#a4452f" };
    house.roofMaterial = "asphalt";
    house.roofColor = "#4a4b4f";
    house.trim = { color: "#f4f1ea", widthIn: 4, fasciaIn: 8, soffitColor: "#f7f5f0" };
    const garage = createBuilding({
      id: "garaje-design",
      x: 620,
      y: 40,
      widthIn: 22 * 12,
      heightIn: 22 * 12,
      buildingType: "garage",
      roofType: "gable",
      siding: { type: "vinyl-lap", color: "#d7d2c8" },
      openings: [{ id: "gar-door", kind: "garage", wall: 0, widthIn: 96, heightIn: 84 }],
    });
    geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(garage);
    const mapKey = geographicViewKey(geometry.site);
    const coldStarted = performance.now();
    const cold = buildDesignGroup(THREE, geometry, { space: "plan" });
    const coldMs = performance.now() - coldStarted;
    const scene = designSceneProfile(cold);
    let current = cold;
    const samples = [];
    for (let i = 0; i < 11; i += 1) {
      house.roofPitch = i % 2 === 0 ? 6 : 8;
      const started = performance.now();
      const next = buildDesignGroup(THREE, geometry, { space: "plan" });
      samples.push(performance.now() - started);
      disposeDesignGroup(current);
      current = next;
    }
    disposeDesignGroup(current);
    const result = {
      fixture: "40x28 brick gable, door, window, garage door, trim, plus 22x22 detached garage",
      hardware: {
        cpu: os.cpus()[0]?.model || "",
        cores: os.cpus().length,
        ramGb: Math.round(os.totalmem() / (1024 ** 3)),
        platform: `${os.platform()} ${os.release()}`,
        arch: os.arch(),
      },
      scene,
      coldMs: Math.round(coldMs * 100) / 100,
      rebuildMs: {
        median: Math.round(median(samples) * 100) / 100,
        max: Math.round(Math.max(...samples) * 100) / 100,
        samples: samples.map((value) => Math.round(value * 100) / 100),
      },
    };
    console.log(`ARCH_SCENE_PROFILE ${JSON.stringify(result)}`);
    assert.ok(scene.partIds.includes("casa-design:roof:ridge"));
    assert.ok(scene.partIds.includes("casa-design:roof:fascia:0"));
    assert.ok(scene.partIds.includes("casa-design:roof:soffit:0"));
    assert.ok(scene.partIds.includes("casa-design:roof:eave:0"));
    assert.ok(scene.partIds.includes("garaje-design:roof:ridge"));
    assert.ok(scene.partIds.every((id) => id.startsWith("casa-design:") || id.startsWith("garaje-design:")));
    assert.equal(geographicViewKey(geometry.site), mapKey);
    assert.ok(scene.textures >= 2, `textures ${scene.textures}`);
    assert.ok(scene.triangles > scene.meshes, "triangles are counted");
    assert.ok(result.rebuildMs.median < 50, `median rebuild ${result.rebuildMs.median} ms`);
    assert.ok(result.coldMs < 50, `cold rebuild ${result.coldMs} ms`);
  });

  it("keeps walls, roofs, openings, trim, and a garage on one ENU frame", () => {
    const geometry = createEmptyGeometry();
    geometry.site = { lat: 42.0138, lng: -88.1747, x: 0, y: 0, widthIn: 8000, heightIn: 8000 };
    let house = createBuilding({ id: "casa-enu", x: 4600, y: 5200, widthIn: 40 * 12, heightIn: 28 * 12, roofType: "gable", roofOverhangIn: 12 });
    house = addOpening(house, { id: "door-enu", kind: "door", wall: 0, widthIn: 36, heightIn: 80 }).building;
    house = addOpening(house, { id: "win-enu", kind: "window", wall: 1, widthIn: 36, heightIn: 48 }).building;
    house = normalizeBuilding({ ...house, trim: { color: "#112233", widthIn: 5, fasciaIn: 8, soffitColor: "#f7f5f0" } });
    const garage = createBuilding({
      id: "garaje-enu",
      x: 1200,
      y: 900,
      widthIn: 22 * 12,
      heightIn: 22 * 12,
      buildingType: "garage",
      roofType: "gable",
      openings: [{ id: "gar-door", kind: "garage", wall: 0, widthIn: 96, heightIn: 84 }],
    });
    geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(house, garage);
    const group = buildDesignGroup(THREE, geometry, { space: "enu", site: geometry.site });
    const boundsFor = (buildingId, part) => {
      const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity, n: 0 };
      group.traverse((obj) => {
        if (!obj.isMesh || obj.userData.buildingId !== buildingId || obj.userData.part !== part) return;
        const pos = obj.geometry.getAttribute("position");
        for (let i = 0; i < pos.count; i += 1) {
          box.minX = Math.min(box.minX, pos.getX(i));
          box.maxX = Math.max(box.maxX, pos.getX(i));
          box.minY = Math.min(box.minY, pos.getY(i));
          box.maxY = Math.max(box.maxY, pos.getY(i));
          box.minZ = Math.min(box.minZ, pos.getZ(i));
          box.maxZ = Math.max(box.maxZ, pos.getZ(i));
          box.n += 1;
        }
      });
      return box;
    };
    for (const id of ["casa-enu", "garaje-enu"]) {
      const wall = boundsFor(id, "wall");
      const roof = boundsFor(id, "roof");
      const trim = boundsFor(id, "trim");
      assert.ok(wall.n > 0 && roof.n > 0 && trim.n > 0, id);
      assert.ok(Math.abs((wall.minX + wall.maxX) / 2 - (roof.minX + roof.maxX) / 2) < 0.5, `${id} x`);
      assert.ok(Math.abs((wall.minZ + wall.maxZ) / 2 - (roof.minZ + roof.maxZ) / 2) < 0.5, `${id} z`);
      assert.ok(wall.maxY <= roof.maxY + 0.05, `${id} wall under roof`);
      assert.ok(wall.minZ - roof.minZ > 0.1 && wall.minZ - roof.minZ < 0.6, `${id} south overhang`);
      assert.ok(roof.maxZ - wall.maxZ > 0.1 && roof.maxZ - wall.maxZ < 0.6, `${id} north overhang`);
      const trimCenterX = (trim.minX + trim.maxX) / 2;
      const trimCenterZ = (trim.minZ + trim.maxZ) / 2;
      assert.ok(trimCenterX > wall.minX - 1 && trimCenterX < wall.maxX + 1, `${id} trim x`);
      assert.ok(trimCenterZ > wall.minZ - 1 && trimCenterZ < wall.maxZ + 1, `${id} trim z`);
    }
    group.traverse((obj) => {
      if (!obj.isMesh || !obj.userData.openingId) return;
      const pos = obj.geometry.getAttribute("position");
      let x = 0;
      let z = 0;
      for (let i = 0; i < pos.count; i += 1) {
        x += pos.getX(i);
        z += pos.getZ(i);
      }
      x /= pos.count;
      z /= pos.count;
      const wall = boundsFor(obj.userData.buildingId, "wall");
      assert.ok(x > wall.minX - 1 && x < wall.maxX + 1 && z > wall.minZ - 1 && z < wall.maxZ + 1, obj.userData.partId);
    });
    disposeDesignGroup(group);
  });
});
