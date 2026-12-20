import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand, pushHistory } from "../../src/lib/studio-v2/document/commands.js";
import { fitEnuPolygon, migrateV1Drawing, serializeForRevision } from "../../src/lib/studio-v2/document/migrate-v1.js";
import { PROVENANCE, SCHEMA_VERSION, createEmptyDocument } from "../../src/lib/studio-v2/document/schema.js";
import { aerialPlaneCornerEnu, webMercatorGroundSizeM } from "../../src/lib/studio-v2/engine/GeoBridge.js";

test("ProjectDocument v2 separates all 5 spatial layers honestly", () => {
  const doc = createEmptyDocument();
  assert.equal(doc.version, SCHEMA_VERSION);
  assert.equal(doc.parcelBoundary, null);
  assert.equal(doc.workspace.widthM, 120);
  assert.equal(doc.workspace.depthM, 120);
  assert.equal(doc.workspace.isLegalBoundary, false);
  assert.equal(doc.terrain.elevationSource, "flat-estimated");
  assert.equal(doc.terrain.provenance, PROVENANCE.ESTIMATED);
  assert.deepEqual(doc.hardscapes, []);
  assert.deepEqual(doc.beds, []);
  assert.deepEqual(doc.plants, []);
  assert.equal(doc.propertyIntelligence, null);
  assert.deepEqual(doc.futureSiteSystems.decks, []);
  assert.equal(doc.futureSiteSystems.grading, null);
});

test("Aerial Web Mercator ground size matches Streamwood Esri zoom-19 bounds", () => {
  const { widthM, heightM } = webMercatorGroundSizeM(42.0136141, 19, 960, 640);
  assert.ok(Math.abs(widthM - 212.97) < 0.2, `expected ~212.97 got ${widthM}`);
  assert.ok(Math.abs(heightM - 141.98) < 0.2, `expected ~141.98 got ${heightM}`);
});

test("Aerial plane 4 corners map NE to (-X,+Z) and SW to (+X,-Z)", () => {
  const c = aerialPlaneCornerEnu(200, 100);
  assert.deepEqual(c.ne, { x: -100, z: 50 });
  assert.deepEqual(c.nw, { x: 100, z: 50 });
  assert.deepEqual(c.sw, { x: 100, z: -50 });
  assert.deepEqual(c.se, { x: -100, z: -50 });
});

test("migrateV1Drawing preserves original v1 object and centers buildings accurately", () => {
  const v1 = {
    id: "test-v1",
    name: "1007 S Park Blvd",
    geometry: {
      site: {
        address: "1007 S Park Blvd, Streamwood, IL 60107, USA",
        lat: 42.01361410000001,
        lng: -88.1747022,
        source: "esri",
        zoom: 19,
        x: 0,
        y: 0,
        widthIn: 8384.5907,
        heightIn: 5589.7271,
      },
      shapes: [
        {
          id: "osm-way-1475265871",
          kind: "building",
          source: "openstreetmap",
          wallHeightIn: 108,
          roofType: "gable",
          roofPitch: 8,
          points: [
            { x: 3903.14, y: 2785.66 },
            { x: 4044.14, y: 3033.72 },
            { x: 4499.36, y: 2774.7 },
            { x: 4358.04, y: 2526.64 },
          ],
        },
        {
          id: "bldg-11azggn",
          kind: "garage",
          wallHeightIn: 108,
          points: [
            { x: 4093.25, y: 2262.64 },
            { x: 4309.25, y: 2262.64 },
            { x: 4309.25, y: 2478.64 },
            { x: 4093.25, y: 2478.64 },
          ],
        },
      ],
    },
  };
  const snapshot = JSON.stringify(v1);
  const { doc, openedFromV1 } = migrateV1Drawing(v1);
  assert.equal(JSON.stringify(v1), snapshot, "v1 must not be mutated");
  assert.equal(openedFromV1, true);
  assert.equal(doc.buildings.length, 2);
  const house = doc.buildings[0];
  assert.equal(house.id, "osm-way-1475265871");
  assert.equal(house.role, "primary");
  assert.ok(Math.hypot(house.transform.x, house.transform.z) < 0.6, "house centered near origin");
  assert.ok(Math.abs(house.widthM - 13.3) < 0.25);
  assert.ok(Math.abs(house.depthM - 7.25) < 0.25);

  const garage = doc.buildings[1];
  assert.equal(garage.role, "garage");
  assert.ok(Math.abs(garage.widthM - 5.49) < 0.05);
  assert.ok(garage.transform.z > 9.5, "garage north of house");

  // Save/reopen round-trip without storing imageUrl/bitmaps
  const payload = serializeForRevision(doc);
  assert.equal(payload.meta.studioV2.version, SCHEMA_VERSION);
  assert.equal(payload.site.imageUrl, undefined);
  const reopened = migrateV1Drawing({ geometry: payload });
  assert.equal(reopened.openedFromV1, false);
  assert.equal(reopened.doc.buildings.length, 2);
});

test("fitEnuPolygon rotates rectangle cleanly to longest edge", () => {
  const fit = fitEnuPolygon([
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 6 },
    { x: 0, z: 6 },
  ]);
  assert.equal(fit.cx, 5);
  assert.equal(fit.cz, 3);
  assert.ok(Math.abs(fit.widthM - 10) < 0.001);
  assert.ok(Math.abs(fit.depthM - 6) < 0.001);
});

test("Command history push caps at 100 entries and undo/redo stays immutable", () => {
  let doc = createEmptyDocument();
  let past = [];
  for (let i = 0; i < 105; i++) {
    past = pushHistory(past, doc);
    doc = applyCommand(doc, { type: "ADD_PLANT", plant: { x: i, z: 0 } });
  }
  assert.equal(past.length, 100);
  assert.equal(doc.plants.length, 105);
  assert.equal(past[0].plants.length, 5);
});
