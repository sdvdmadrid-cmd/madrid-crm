import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeTakeoffs,
  createEmptyGeometry,
  normalizeGeometry,
  rollupTakeoffs,
} from "../../src/lib/cad-geometry.js";
import {
  addOpening,
  buildingRoofSections,
  buildingStats,
  buildingWalls,
  buildingWallPieces,
  createBuilding,
  houseParts,
  listBuildings,
  normalizeBuilding,
  openingFrame,
  resizeBuildingBox,
  wallBySide,
} from "../../src/lib/cad-building.js";
import {
  attachFrame,
  createAttachedBed,
  createAttachedDeck,
  createAttachedPatio,
  createAttachedWalk,
  createBed,
  createBuildingPack,
  mergePackInto,
  slideAttachment,
  deckStairGeometry,
} from "../../src/lib/cad-outdoor.js";
import { translateShapeById, applySizeToShape } from "../../src/lib/cad-edit.js";
import { listAllShapes } from "../../src/lib/cad-hardscape-design.js";
import { buildEstimateServicesFromTakeoffs } from "../../src/lib/cad-takeoff-to-estimate.js";
import { buildExtrusionMeshes } from "../../src/lib/cad-geometry-3d.js";

function houseGeometry({ widthFt = 40, depthFt = 28 } = {}) {
  let geometry = createEmptyGeometry();
  const pack = createBuildingPack({ x: 120, y: 120, widthIn: widthFt * 12, heightIn: depthFt * 12, name: "Casa" });
  geometry = mergePackInto(geometry, pack);
  return { geometry, building: pack.building };
}

function withBuilding(geometry, building) {
  return {
    ...geometry,
    layers: geometry.layers.map((layer) => ({
      ...layer,
      shapes: layer.shapes.map((shape) => (shape.id === building.id ? building : shape)),
    })),
  };
}

describe("cad-building", () => {
  it("builds an exact 40x28 rectangle with area 1120 sq ft and perimeter 136 lf", () => {
    const { geometry, building } = houseGeometry();
    const stats = buildingStats(building);
    assert.equal(stats.areaSqFt, 1120);
    assert.equal(stats.perimeterLf, 136);
    assert.equal(buildingWalls(building).length, 4);
    const lines = computeTakeoffs(geometry);
    const footprint = lines.find((line) => /huella/.test(line.label));
    assert.equal(footprint.qty, 1120);
    assert.equal(footprint.info, true);
    const perimeter = lines.find((line) => /perímetro/.test(line.label));
    assert.equal(perimeter.qty, 136);
  });

  it("computes the area of an L-shaped footprint", () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 480, y: 0 },
      { x: 480, y: 168 },
      { x: 240, y: 168 },
      { x: 240, y: 336 },
      { x: 0, y: 336 },
    ];
    const l = createBuilding({ points: pts });
    // 40x14 + 20x14 = 560 + 280 = 840 sq ft
    assert.equal(buildingStats(l).areaSqFt, 840);
    assert.equal(buildingWalls(l).length, 6);
    // walls point outward: every wall normal moves away from the centroid
    for (const wall of buildingWalls(l)) {
      const mx = (wall.x1 + wall.x2) / 2;
      const my = (wall.y1 + wall.y2) / 2;
      const probe = { x: mx + wall.nx * 4, y: my + wall.ny * 4 };
      const inside = probe.x > 0 && probe.x < 480 && probe.y > 0 && probe.y < 336 && !(probe.x > 240 && probe.y > 168);
      assert.equal(inside, false, `wall ${wall.index} normal must point outward`);
    }
  });

  it("places a door by wall/offset and cuts it out of 3D wall pieces", () => {
    const { building } = houseGeometry();
    const back = wallBySide(building, "back");
    assert.equal(back.index, 2);
    const { building: withDoor, opening } = addOpening(building, { kind: "door", wall: back.index, widthIn: 36 });
    assert.ok(opening);
    assert.equal(opening.widthIn, 36);
    assert.equal(opening.offsetIn, 240); // centered on the 40 ft wall
    const frame = openingFrame(withDoor, opening);
    assert.deepEqual(frame.n, { x: 0, y: 1 }); // back wall faces +y
    assert.equal(Math.round(frame.center.y), 120 + 336);
    const pieces = buildingWallPieces(withDoor);
    const doorWallHead = pieces.filter((p) => p.baseIn > 0);
    assert.ok(doorWallHead.length >= 1, "door has a lintel piece above head height");
    // window adds sill + head pieces
    const { building: both } = addOpening(withDoor, { kind: "window", wall: 0, offsetIn: 120 });
    const winPieces = buildingWallPieces(both).filter((p) => p.points.some((pt) => Math.abs(pt.y - 120) < 7));
    assert.ok(winPieces.some((p) => p.baseIn === 0 && p.heightIn === 36), "sill piece");
  });

  it("attaches a deck to a door with area, takeoff and 3D height", () => {
    let { geometry, building } = houseGeometry();
    const { building: b2, opening } = addOpening(building, { kind: "door", wall: 2, widthIn: 36 });
    geometry = withBuilding(geometry, b2);
    const pack = createAttachedDeck(geometry, { buildingId: b2.id, openingId: opening.id, span: 16 * 12, depth: 12 * 12, deckHeightIn: 24 });
    geometry = mergePackInto(geometry, pack);
    const deck = pack.deck;
    assert.equal(deck.attach.openingId, opening.id);
    // centered on the door, flush with the back wall, 16x12 ft
    const xs = deck.points.map((p) => p.x);
    const ys = deck.points.map((p) => p.y);
    assert.equal(Math.min(...xs), 120 + 240 - 96);
    assert.equal(Math.max(...xs), 120 + 240 + 96);
    assert.equal(Math.min(...ys), 120 + 336);
    assert.equal(Math.max(...ys), 120 + 336 + 144);
    const lines = computeTakeoffs(geometry).filter((l) => l.layer === "deck");
    const surface = lines.find((l) => /superficie/.test(l.label));
    assert.ok(Math.abs(surface.qty - 192 * 1.08) < 0.01, `deck surface ${surface.qty}`); // composite 8% waste
    assert.equal(lines.find((l) => /Vigas/.test(l.label)).unit, "lf");
    assert.ok(lines.find((l) => /Ledger/.test(l.label)).qty === 16);
    assert.ok(lines.find((l) => /Postes/.test(l.label)).qty >= 4);
    assert.ok(deckStairGeometry(deck, geometry).risers >= 3);
    const meshes = buildExtrusionMeshes(geometry);
    const deckTop = meshes.filter((m) => m.role === "deck");
    assert.ok(deckTop.length, "deck is extruded in 3D");
    assert.ok(deckTop.some((m) => m.baseIn + m.heightIn === 24), "deck surface at 24 in");
  });

  it("garden bed takeoff: mulch/soil cy, plants by spacing, edging lf", () => {
    let geometry = createEmptyGeometry();
    const bed = createBed({ x: 0, y: 0, widthIn: 240, heightIn: 72, mulchDepthIn: 3, soilDepthIn: 4, plantSpacingIn: 24 });
    geometry = mergePackInto(geometry, { plants: [bed] });
    const lines = computeTakeoffs(geometry);
    const area = lines.find((l) => /área/.test(l.label));
    assert.equal(area.qty, 120);
    const mulch = lines.find((l) => /Mulch/.test(l.label));
    // 120 sq ft * 3 in / 324 * 1.12 waste
    assert.ok(Math.abs(mulch.qty - ((120 * 3) / 324) * 1.12) < 0.001);
    assert.equal(mulch.unit, "cy");
    const soil = lines.find((l) => /Tierra/.test(l.label));
    assert.ok(Math.abs(soil.qty - ((120 * 4) / 324) * 1.15) < 0.001);
    const plants = lines.find((l) => /Plantas/.test(l.label));
    assert.equal(plants.qty, 30); // 120 sq ft = 17280 sq in / 576
    assert.equal(plants.unit, "ea");
    assert.equal(lines.find((l) => /Borde/.test(l.label)).qty, 52);
  });

  it("re-syncs attachments when the house is resized (no broken geometry)", () => {
    let { geometry, building } = houseGeometry();
    const { building: b2, opening } = addOpening(building, { kind: "door", wall: 2, widthIn: 36 });
    geometry = withBuilding(geometry, b2);
    const patio = createAttachedPatio(geometry, { buildingId: b2.id, openingId: opening.id, span: 240, depth: 240 });
    geometry = mergePackInto(geometry, patio);
    const deck = createAttachedDeck(geometry, { buildingId: b2.id, wall: 1, span: 120, depth: 96 });
    geometry = mergePackInto(geometry, deck);
    const walk = createAttachedWalk(geometry, { buildingId: b2.id, wall: 0, widthIn: 48, lengthIn: 240 });
    geometry = mergePackInto(geometry, walk);

    // resize 40x28 -> 50x30; door moves proportionally; east wall (x) moves out by 120in
    geometry = applySizeToShape(geometry, b2.id, 600, 360);
    const resized = listBuildings(geometry)[0];
    assert.equal(buildingStats(resized).areaSqFt, 1500);
    const newDoor = resized.openings.find((o) => o.id === opening.id);
    assert.equal(newDoor.offsetIn, 300);
    const field = listAllShapes(geometry).find((s) => s.hardscapeRole === "field" && s.attach?.wall === 2);
    // patio is centered on the (moved) door and sits flush against the new south wall (y = 120 + 360)
    assert.equal(field.x + field.width / 2, 120 + 300);
    assert.equal(field.y - 8, 120 + 360);
    const eastDeck = listAllShapes(geometry).find((s) => s.kind === "deck");
    assert.equal(Math.min(...eastDeck.points.map((p) => p.x)), 120 + 600); // flush on the new east wall
    const walkField = listAllShapes(geometry).find((s) => s.hardscapeRole === "field" && s.attach?.wall === 0);
    assert.equal(walkField.y + walkField.height + 4, 120); // ends at the north wall, runs outward
    // every attached shape still references the building and has finite geometry
    for (const shape of listAllShapes(geometry)) {
      if (!shape.attach) continue;
      assert.equal(shape.attach.buildingId, b2.id);
      const pts = shape.points || [{ x: shape.x, y: shape.y }];
      assert.ok(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
    }
  });

  it("moving the house carries attached elements; dragging an element slides it along its wall", () => {
    let { geometry, building } = houseGeometry();
    const pack = createAttachedDeck(geometry, { buildingId: building.id, wall: 2, span: 192, depth: 144 });
    geometry = mergePackInto(geometry, pack);
    const before = pack.deck.points.map((p) => ({ ...p }));
    geometry = translateShapeById(geometry, building.id, 60, 30);
    const moved = listAllShapes(geometry).find((s) => s.kind === "deck");
    assert.deepEqual(moved.points.map((p) => ({ x: p.x - 60, y: p.y - 30 })), before);
    // slide along the wall by +48 (the y component is ignored: stays flush)
    geometry = slideAttachment(geometry, pack.deck.id, 48, 500);
    const slid = listAllShapes(geometry).find((s) => s.kind === "deck");
    assert.equal(slid.points[0].x, moved.points[0].x + 48);
    assert.equal(slid.points[0].y, moved.points[0].y);
  });

  it("survives normalizeGeometry round-trip (JSON) and keeps new kinds", () => {
    let { geometry, building } = houseGeometry();
    const { building: b2, opening } = addOpening(building, { kind: "door", wall: 2 });
    geometry = withBuilding(geometry, b2);
    geometry = mergePackInto(geometry, createAttachedDeck(geometry, { buildingId: b2.id, openingId: opening.id, span: 192, depth: 144 }));
    geometry = mergePackInto(geometry, createAttachedBed(geometry, { buildingId: b2.id, wall: 1, span: 240, depth: 72 }));
    const round = normalizeGeometry(JSON.parse(JSON.stringify(geometry)));
    const kinds = listAllShapes(round).map((s) => s.kind).filter(Boolean).sort();
    assert.deepEqual(kinds, ["bed", "building", "deck"]);
    const b = listBuildings(round)[0];
    assert.equal(b.openings.length, 1);
    assert.equal(b.stories, 1);
    assert.equal(b.roofType, "gable");
    const deck = listAllShapes(round).find((s) => s.kind === "deck");
    assert.equal(deck.attach.openingId, opening.id);
    assert.equal(deck.deckHeightIn, 24);
    // corrupt input is clamped, not crashing
    const dirty = normalizeGeometry({ layers: [{ id: "layer-site", shapes: [{ ...b, wallHeightIn: 99999, stories: 9, roofType: "nope", openings: [{ kind: "x", wall: 99 }] }] }] });
    const clean = listBuildings(dirty)[0];
    assert.equal(clean.wallHeightIn, 240);
    assert.equal(clean.stories, 3);
    assert.equal(clean.roofType, "gable");
    assert.equal(clean.openings.length, 0);
  });

  it("exact resize keeps rectangle exact and a second building (garage) is independent", () => {
    const { building } = houseGeometry();
    const resized = resizeBuildingBox(building, 30 * 12, 20 * 12);
    assert.equal(buildingStats(resized).areaSqFt, 600);
    const garage = createBuilding({ x: 700, y: 120, widthIn: 288, heightIn: 288, buildingType: "garage", name: "Garaje" });
    let geometry = mergePackInto(createEmptyGeometry(), { siteShapes: [building, garage] });
    assert.equal(listBuildings(geometry).length, 2);
    const lines = computeTakeoffs(geometry).filter((l) => /huella/.test(l.label));
    assert.equal(lines.length, 2);
  });

  it("estimate mapping: deck + bed quantities become services, buildings do not, paver surface included", () => {
    let { geometry, building } = houseGeometry();
    const patio = createAttachedPatio(geometry, { buildingId: building.id, wall: 2, span: 240, depth: 240 });
    geometry = mergePackInto(geometry, patio);
    geometry = mergePackInto(geometry, createAttachedDeck(geometry, { buildingId: building.id, wall: 1, span: 144, depth: 120 }));
    geometry = mergePackInto(geometry, createAttachedBed(geometry, { buildingId: building.id, wall: 3, span: 240, depth: 72 }));
    const services = buildEstimateServicesFromTakeoffs(geometry);
    const names = services.map((s) => s.name).join("\n");
    assert.match(names, /Superficie.*instalada/i, "paver surface line");
    assert.match(names, /superficie de deck/i);
    assert.match(names, /Mulch/);
    assert.match(names, /Plantas/);
    assert.doesNotMatch(names, /· huella|· perímetro/);
    assert.doesNotMatch(names, /Casa/);
    for (const item of services) {
      assert.equal("points" in item, false);
      assert.equal("layers" in item, false);
      assert.equal(item.source, "cad_takeoff");
    }
    const surface = services.find((s) => /Superficie.*instalada/i.test(s.name));
    // 20x20 ft patio with 8in border: field = (240-16)*(240-16)/144
    assert.ok(Math.abs(surface.qty - (224 * 224) / 144) < 0.01);
    // rollup keeps separate joist and rim lines
    assert.ok(rollupTakeoffs(computeTakeoffs(geometry)).filter((l) => l.layer === "deck").length >= 5);
  });

  it("exports door symbols and deck boards to DXF and building quantities to PDF", async () => {
    const { geometryToDxf } = await import("../../src/lib/cad-dxf.js");
    const { buildCadPlanPdf } = await import("../../src/lib/cad-plan-pdf.js");
    let { geometry, building } = houseGeometry();
    const door = addOpening(building, { kind: "door", wall: wallBySide(building, "back").index });
    geometry = withBuilding(geometry, door.building);
    const deck = createAttachedDeck(geometry, { buildingId: building.id, openingId: door.opening.id, span: 192, depth: 144 });
    geometry = mergePackInto(geometry, deck);
    const dxf = geometryToDxf(geometry);
    assert.match(dxf, /DOORS/);
    assert.match(dxf, /DECK-BOARDS/);
    const pdf = await buildCadPlanPdf({ geometry, title: "Casa" });
    assert.ok(pdf.length > 1500);
    const raw = Buffer.from(pdf).toString("latin1");
    let text = "";
    for (const m of raw.matchAll(/<([0-9A-Fa-f]+)>/g)) for (let i = 0; i + 1 < m[1].length; i += 2) text += String.fromCharCode(parseInt(m[1].slice(i, i + 2), 16));
    assert.match(text, /superficie de deck/);
    assert.match(text, /1120\.0 sq ft/);
  });});

describe("house parts", () => {
  it("keeps independent wall ids, roof sections, and estimated flags through normalize", () => {
    const building = normalizeBuilding({
      ...createBuilding({ id: "casa-1", x: 0, y: 0, widthIn: 480, heightIn: 336, roofType: "gable" }),
      geometrySource: "openstreetmap",
      footprintVerified: false,
      osmId: "way/1",
    });
    const walls = building.parts.filter((part) => part.part === "wall");
    const roofs = building.parts.filter((part) => part.part === "roof");
    assert.equal(walls.length, 4);
    assert.equal(new Set(walls.map((part) => part.id)).size, 4);
    assert.deepEqual(walls.map((part) => part.id), ["casa-1:wall:0", "casa-1:wall:1", "casa-1:wall:2", "casa-1:wall:3"]);
    assert.ok(roofs.length >= 2);
    assert.equal(building.estimated, true);
    assert.ok(walls.every((part) => part.estimated === true && part.heightEstimated === true));
    assert.ok(roofs.every((part) => part.estimated === true));
    assert.equal(building.geometrySource, "openstreetmap");

    const saved = normalizeBuilding(JSON.parse(JSON.stringify(building)));
    assert.deepEqual(saved.parts.map((part) => part.id), building.parts.map((part) => part.id));
    assert.equal(saved.estimated, true);
    assert.ok(buildingRoofSections(saved).every((section) => section.triangles.length >= 3));
  });

  it("marks explicit customer measurements verified and leaves unsupplied height estimated", () => {
    const verified = normalizeBuilding({
      ...createBuilding({
        id: "med-1",
        x: 0,
        y: 0,
        widthIn: 40 * 12,
        heightIn: 28 * 12,
        wallHeightIn: 108,
        roofPitch: 6,
        roofType: "gable",
      }),
      geometrySource: "measurement",
      footprintVerified: true,
      heightVerified: true,
      roofVerified: true,
    });
    assert.equal(verified.estimated, false);
    assert.ok(verified.parts.filter((part) => part.part === "wall").every((part) => part.estimated === false && part.heightEstimated === false));
    assert.ok(verified.parts.filter((part) => part.part === "roof").every((part) => part.estimated === false));

    const footprintOnly = normalizeBuilding({
      ...createBuilding({ id: "med-2", widthIn: 360, heightIn: 240, roofType: "gable" }),
      geometrySource: "measurement",
      footprintVerified: true,
    });
    assert.equal(footprintOnly.estimated, false);
    assert.ok(footprintOnly.parts.filter((part) => part.part === "wall").every((part) => part.heightEstimated === true));
    assert.ok(footprintOnly.parts.filter((part) => part.part === "roof").every((part) => part.estimated === true));
    assert.equal(houseParts(footprintOnly).length, footprintOnly.parts.length);
  });

  it("keeps a house and a detached garage as separate buildings after normalize", () => {
    const house = normalizeBuilding({
      ...createBuilding({ id: "osm-way-10", x: 0, y: 0, widthIn: 480, heightIn: 336, name: "Casa" }),
      geometrySource: "openstreetmap",
      osmId: "way/10",
    });
    const garage = normalizeBuilding({
      ...createBuilding({ id: "osm-way-11", x: 560, y: 40, widthIn: 240, heightIn: 220, buildingType: "garage", name: "Garaje" }),
      geometrySource: "openstreetmap",
      osmId: "way/11",
    });
    const again = [house, garage].map((building) => normalizeBuilding(JSON.parse(JSON.stringify(building))));
    assert.deepEqual(again.map((building) => building.id), ["osm-way-10", "osm-way-11"]);
    assert.ok(again[0].parts.every((part) => part.id.startsWith("osm-way-10:")));
    assert.ok(again[1].parts.every((part) => part.id.startsWith("osm-way-11:")));
    assert.equal(again[1].buildingType, "garage");
    assert.ok(again.every((building) => building.estimated === true));
    assert.ok(again[1].parts.some((part) => part.id === "osm-way-11:roof:ridge"));
    assert.ok(again[0].parts.every((part) => !part.id.startsWith("osm-way-11:")));
  });

  it("gives a gable a ridge and one eave, fascia, and soffit per wall", () => {
    const gable = normalizeBuilding(createBuilding({ id: "gable-1", widthIn: 480, heightIn: 336, roofType: "gable", roofOverhangIn: 16 }));
    const hip = normalizeBuilding(createBuilding({ id: "hip-1", widthIn: 480, heightIn: 336, roofType: "hip" }));
    const shed = normalizeBuilding(createBuilding({ id: "shed-1", widthIn: 480, heightIn: 240, roofType: "shed" }));
    const flat = normalizeBuilding(createBuilding({ id: "flat-1", widthIn: 480, heightIn: 240, roofType: "flat" }));
    const ids = (building, part) => building.parts.filter((item) => item.part === part).map((item) => item.id);
    assert.deepEqual(ids(gable, "eave"), ["gable-1:roof:eave:0", "gable-1:roof:eave:1", "gable-1:roof:eave:2", "gable-1:roof:eave:3"]);
    assert.deepEqual(ids(gable, "fascia"), ["gable-1:roof:fascia:0", "gable-1:roof:fascia:1", "gable-1:roof:fascia:2", "gable-1:roof:fascia:3"]);
    assert.deepEqual(ids(gable, "soffit"), ["gable-1:roof:soffit:0", "gable-1:roof:soffit:1", "gable-1:roof:soffit:2", "gable-1:roof:soffit:3"]);
    assert.deepEqual(ids(gable, "ridge"), ["gable-1:roof:ridge"]);
    assert.deepEqual(ids(hip, "ridge"), ["hip-1:roof:ridge"]);
    assert.equal(ids(shed, "eave").length, 4);
    assert.equal(ids(shed, "ridge").length, 0);
    assert.equal(ids(flat, "ridge").length, 0);
    assert.equal(ids(flat, "eave").length, 0);
    assert.ok(ids(flat, "roof").includes("flat-1:roof:deck"));
    const saved = normalizeBuilding(JSON.parse(JSON.stringify({ ...gable, trim: { color: "#223344", widthIn: 5 } })));
    assert.equal(saved.trim.color, "#223344");
    assert.equal(saved.trim.widthIn, 5);
    assert.deepEqual(saved.parts.map((part) => part.id), normalizeBuilding({ ...gable, trim: { color: "#223344", widthIn: 5 } }).parts.map((part) => part.id));
    assert.ok(saved.parts.filter((part) => part.part === "wall").every((part) => part.id.startsWith("gable-1:wall:")));
  });
});
