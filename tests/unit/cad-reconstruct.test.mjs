import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createEmptyGeometry, normalizeGeometry } from "../../src/lib/cad-geometry.js";
import { createBuilding, listBuildings, normalizeBuilding } from "../../src/lib/cad-building.js";
import { mergePackInto } from "../../src/lib/cad-outdoor.js";
import { buildExtrusionMeshes } from "../../src/lib/cad-geometry-3d.js";
import { planToLatLng } from "../../src/lib/cad-footprint.js";
import { editHousePart, reconstructHouse, reconstructProperty, selectHousePart, selectPropertyFootprints } from "../../src/lib/cad-reconstruct.js";

const osmRing = [
  { x: 100, y: 80 },
  { x: 580, y: 80 },
  { x: 580, y: 420 },
  { x: 100, y: 420 },
];

describe("property reconstruction", () => {
  it("rejects a house when no permitted footprint or measurement is available", () => {
    const missing = reconstructHouse({});
    assert.equal(missing.ok, false);
    assert.equal(missing.code, "no_source");
    const invented = reconstructHouse({ source: "openstreetmap" });
    assert.equal(invented.ok, false);
    assert.equal(invented.code, "no_footprint");
    const tiny = reconstructHouse({
      source: "measurement",
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
    });
    assert.equal(tiny.ok, false);
    assert.equal(tiny.code, "invalid_footprint");
    assert.equal(reconstructHouse({ source: "google", points: osmRing }).ok, false);
  });

  it("reconstructs an OpenStreetMap footprint as estimated parts with stable ids", () => {
    const result = reconstructHouse({
      id: "osm-house",
      source: "openstreetmap",
      verified: true,
      points: osmRing,
      osmId: "way/42",
    });
    assert.equal(result.ok, true);
    assert.equal(result.building.estimated, true);
    assert.equal(result.building.footprintVerified, false);
    assert.equal(result.building.geometrySource, "openstreetmap");
    assert.equal(result.building.roofType, "gable");
    assert.equal(result.building.photoTextured, false);
    const ids = result.parts.map((part) => part.id);
    assert.ok(ids.includes("osm-house:wall:0"));
    assert.ok(ids.includes("osm-house:roof:slope-a"));
    assert.ok(ids.includes("osm-house:roof:slope-b"));
    assert.ok(ids.includes("osm-house:section:body"));
    assert.equal(ids.includes("osm-house:section:garage"), false);
    assert.ok(result.parts.every((part) => part.estimated === true || part.heightEstimated === true));
  });

  it("treats explicit measured width, depth, height, and pitch as verified", () => {
    const result = reconstructHouse({
      id: "measured",
      source: "measurement",
      verified: true,
      widthIn: 480,
      depthIn: 336,
      wallHeightIn: 120,
      roofPitch: 8,
    });
    assert.equal(result.ok, true);
    assert.equal(result.building.estimated, false);
    assert.equal(result.building.footprintVerified, true);
    assert.equal(result.building.heightVerified, true);
    assert.equal(result.building.roofVerified, true);
    const wall = result.parts.find((part) => part.id === "measured:wall:0");
    assert.equal(wall.estimated, false);
    assert.equal(wall.heightEstimated, false);
    assert.equal(wall.heightIn, 120);
    assert.ok(result.parts.filter((part) => part.part === "roof").every((part) => part.estimated === false));

    const sketch = reconstructHouse({
      id: "sketch",
      source: "measurement",
      verified: false,
      widthIn: 480,
      depthIn: 336,
    });
    assert.equal(sketch.building.estimated, true);
    assert.ok(sketch.parts.filter((part) => part.part === "wall").every((part) => part.heightEstimated === true));
  });

  it("selects one wall and edits its height without changing the other walls", () => {
    const { building } = reconstructHouse({
      id: "edit-me",
      source: "openstreetmap",
      points: osmRing,
    });
    const picked = selectHousePart(building, "edit-me:wall:0");
    assert.equal(picked.ok, true);
    assert.equal(picked.buildingId, "edit-me");
    assert.equal(picked.part.part, "wall");
    assert.equal(selectHousePart(building, "edit-me:missing").ok, false);

    const before = building.parts.find((part) => part.id === "edit-me:wall:1").heightIn;
    const edited = editHousePart(building, "edit-me:wall:0", { heightIn: 144 });
    const wall0 = edited.parts.find((part) => part.id === "edit-me:wall:0");
    const wall1 = edited.parts.find((part) => part.id === "edit-me:wall:1");
    assert.equal(wall0.heightIn, 144);
    assert.equal(wall0.heightEstimated, false);
    assert.equal(wall1.heightIn, before);
    assert.equal(wall1.heightEstimated, true);
    assert.equal(edited.estimated, true);
    assert.deepEqual(
      edited.parts.map((part) => part.id),
      building.parts.map((part) => part.id),
    );

    const geometry = createEmptyGeometry();
    geometry.layers.find((layer) => layer.id === "layer-site").shapes.push(edited);
    const meshes = buildExtrusionMeshes(geometry);
    const tall = meshes.filter((mesh) => mesh.partId === "edit-me:wall:0").map((mesh) => mesh.heightIn + (mesh.baseIn || 0));
    const short = meshes.filter((mesh) => mesh.partId === "edit-me:wall:1").map((mesh) => mesh.heightIn + (mesh.baseIn || 0));
    assert.ok(Math.max(...tall) >= 144);
    assert.ok(Math.max(...short) < 144);
  });

  it("moves one wall, changes roof pitch, and persists the same part ids", () => {
    const { building } = reconstructHouse({
      id: "persist",
      source: "measurement",
      verified: true,
      widthIn: 480,
      depthIn: 336,
      wallHeightIn: 108,
      roofPitch: 6,
    });
    const moved = editHousePart(building, "persist:wall:0", { offsetIn: 12 });
    const lengthBefore = building.parts.find((part) => part.id === "persist:wall:1").lengthIn;
    const lengthAfter = moved.parts.find((part) => part.id === "persist:wall:1").lengthIn;
    assert.notEqual(lengthAfter, lengthBefore);
    assert.equal(moved.parts.find((part) => part.id === "persist:wall:0").id, "persist:wall:0");

    const pitched = editHousePart(moved, "persist:roof:slope-a", { pitch: 12 });
    const riseBefore = moved.parts.find((part) => part.id === "persist:roof:slope-a").riseIn;
    const riseAfter = pitched.parts.find((part) => part.id === "persist:roof:slope-a").riseIn;
    assert.ok(riseAfter > riseBefore);
    assert.equal(pitched.roofVerified, true);

    let geometry = createEmptyGeometry();
    geometry = mergePackInto(geometry, { siteShapes: [pitched], dimensions: [] });
    const reopened = listBuildings(normalizeGeometry(JSON.parse(JSON.stringify(geometry))))[0];
    assert.deepEqual(reopened.parts.map((part) => part.id), pitched.parts.map((part) => part.id));
    assert.equal(reopened.estimated, false);
    assert.equal(reopened.geometrySource, "measurement");
    assert.equal(reopened.parts.find((part) => part.id === "persist:wall:0").heightEstimated, false);
  });

  it("edits one eave, one window, and trim without changing the garage building", () => {
    const { building: house } = reconstructHouse({
      id: "casa-edit",
      source: "measurement",
      verified: true,
      widthIn: 480,
      depthIn: 336,
      roofPitch: 6,
      openings: [
        { id: "win-a", kind: "window", wall: 0, widthIn: 36, heightIn: 48 },
        { id: "win-b", kind: "window", wall: 1, widthIn: 30, heightIn: 36 },
      ],
    });
    const garage = normalizeBuilding(createBuilding({
      id: "garaje-edit",
      x: 700,
      y: 40,
      widthIn: 240,
      heightIn: 220,
      buildingType: "garage",
      roofPitch: 5,
      openings: [{ id: "door-g", kind: "garage", wall: 0, widthIn: 96, heightIn: 84 }],
    }));
    const selected = selectHousePart(house, "casa-edit:roof:fascia:0");
    assert.equal(selected.ok, true);
    assert.equal(selected.part.part, "fascia");
    assert.equal(selected.partId, "casa-edit:roof:fascia:0");
    const overhang = editHousePart(house, "casa-edit:roof:eave:1", { overhangIn: 20 });
    const windowEdit = editHousePart(overhang, "casa-edit:opening:win-a", { widthIn: 42 });
    const trimmed = editHousePart(windowEdit, "casa-edit:trim:corner:0", { color: "#112233", widthIn: 6 });
    assert.equal(trimmed.roofOverhangIn, 20);
    assert.equal(trimmed.openings.find((opening) => opening.id === "win-a").widthIn, 42);
    assert.equal(trimmed.openings.find((opening) => opening.id === "win-b").widthIn, 30);
    assert.equal(trimmed.trim.color, "#112233");
    assert.equal(trimmed.trim.widthIn, 6);
    assert.equal(garage.roofPitch, 5);
    assert.ok(garage.parts.every((part) => part.id.startsWith("garaje-edit:")));
    assert.notEqual(trimmed.parts.find((part) => part.id === "casa-edit:opening:win-a").widthIn, trimmed.parts.find((part) => part.id === "casa-edit:opening:win-b").widthIn);
    const reopened = [trimmed, garage].map((item) => normalizeBuilding(JSON.parse(JSON.stringify(item))));
    assert.deepEqual(reopened[0].parts.map((part) => part.id), trimmed.parts.map((part) => part.id));
    assert.equal(reopened[0].trim.color, "#112233");
    assert.equal(reopened[1].roofPitch, 5);
    assert.equal(reopened[1].id, "garaje-edit");
    const undone = normalizeBuilding(JSON.parse(JSON.stringify(house)));
    assert.equal(undone.roofOverhangIn, house.roofOverhangIn);
    assert.equal(undone.openings.find((opening) => opening.id === "win-a").widthIn, 36);
  });
});

const site = {
  lat: 42.0138,
  lng: -88.1747,
  zoom: 19,
  x: 0,
  y: 0,
  widthIn: 4000,
  heightIn: 4000,
  address: "1007 S Park Blvd, Streamwood IL",
};

function squareAround(lat, lng, halfM) {
  const dLat = halfM / 111320;
  const dLng = halfM / (111320 * Math.cos((lat * Math.PI) / 180));
  return [
    { lat: lat - dLat, lng: lng - dLng },
    { lat: lat - dLat, lng: lng + dLng },
    { lat: lat + dLat, lng: lng + dLng },
    { lat: lat + dLat, lng: lng - dLng },
  ];
}

function shift(lat, lng, northM, eastM) {
  return {
    lat: lat + northM / 111320,
    lng: lng + eastM / (111320 * Math.cos((lat * Math.PI) / 180)),
  };
}

describe("address footprints", () => {
  const houseCenter = { lat: site.lat, lng: site.lng };
  const house = {
    id: "way/1007",
    ring: squareAround(houseCenter.lat, houseCenter.lng, 8),
    contains: true,
    distanceM: 0,
    buildingType: "house",
    areaSqFt: 2200,
    address: "1007 S Park Blvd",
    stories: 1,
  };

  it("reconstructs one building that contains the address", () => {
    const result = reconstructProperty(site, [house]);
    assert.equal(result.ok, true);
    assert.equal(result.buildings.length, 1);
    const building = result.buildings[0];
    assert.equal(building.id, "osm-way-1007");
    assert.equal(building.buildingType, "house");
    assert.equal(building.estimated, true);
    assert.equal(building.geometrySource, "openstreetmap");
    assert.equal(building.footprintVerified, false);
    assert.ok(building.parts.some((part) => part.id === "osm-way-1007:wall:0"));
    assert.ok(building.parts.some((part) => part.part === "roof" && part.estimated === true));
    const corner = planToLatLng(site, building.points[0]);
    assert.ok(Math.abs(corner.lat - house.ring[0].lat) < 0.00003);
    assert.ok(Math.abs(corner.lng - house.ring[0].lng) < 0.00003);
  });

  it("keeps the house and its detached garage, with separate ids", () => {
    const garageAt = shift(site.lat, site.lng, -12, 14);
    const garage = {
      id: "way/garage",
      ring: squareAround(garageAt.lat, garageAt.lng, 4),
      contains: false,
      distanceM: 18,
      buildingType: "garage",
      areaSqFt: 480,
      address: "",
    };
    const result = reconstructProperty(site, [house, garage]);
    assert.equal(result.buildings.length, 2);
    const kinds = result.buildings.map((building) => building.buildingType).sort();
    assert.deepEqual(kinds, ["garage", "house"]);
    assert.equal(new Set(result.buildings.map((building) => building.id)).size, 2);
    assert.ok(result.buildings.every((building) => building.estimated === true && building.osmId));
    const houseWalls = result.buildings.find((building) => building.buildingType === "house").parts.filter((part) => part.part === "wall");
    const garageWalls = result.buildings.find((building) => building.buildingType === "garage").parts.filter((part) => part.part === "wall");
    assert.ok(houseWalls.every((part) => part.id.startsWith("osm-way-1007:")));
    assert.ok(garageWalls.every((part) => part.id.startsWith("osm-way-garage:")));
  });

  it("leaves neighboring houses and their garages out", () => {
    const neighborAt = shift(site.lat, site.lng, 40, 0);
    const neighborGarageAt = shift(neighborAt.lat, neighborAt.lng, -8, 0);
    const ownGarageAt = shift(site.lat, site.lng, -10, 0);
    const candidates = [
      house,
      {
        id: "way/1008",
        ring: squareAround(neighborAt.lat, neighborAt.lng, 8),
        contains: false,
        distanceM: 40,
        buildingType: "house",
        areaSqFt: 2100,
        address: "1008 S Park Blvd",
      },
      {
        id: "way/neighbor-garage",
        ring: squareAround(neighborGarageAt.lat, neighborGarageAt.lng, 3),
        contains: false,
        distanceM: 32,
        buildingType: "garage",
        areaSqFt: 400,
        address: "1008 S Park Blvd",
      },
      {
        id: "way/own-garage",
        ring: squareAround(ownGarageAt.lat, ownGarageAt.lng, 3),
        contains: false,
        distanceM: 10,
        buildingType: "garage",
        areaSqFt: 360,
        address: "",
      },
    ];
    const selected = selectPropertyFootprints(candidates, site);
    assert.deepEqual(selected.footprints.map((item) => item.id).sort(), ["way/1007", "way/own-garage"]);
    const result = reconstructProperty(site, candidates);
    assert.equal(result.buildings.length, 2);
    assert.ok(result.buildings.every((building) => !String(building.osmId).includes("1008")));
    assert.equal(result.placementObstacles.length, 2);
    const geometry = createEmptyGeometry();
    geometry.site = { ...site, placementObstacles: result.placementObstacles };
    const opened = normalizeGeometry(JSON.parse(JSON.stringify(geometry)));
    assert.equal(opened.site.placementObstacles.length, 2);
    assert.ok(opened.site.placementObstacles.every((ring) => ring.length >= 3));
    assert.equal(opened.site.placementObstacles[0][0].x, result.placementObstacles[0][0].x);
    assert.equal(opened.site.placementObstacles[0][0].y, result.placementObstacles[0][0].y);
  });

  it("creates nothing when the address has no footprint or the nearby buildings are ambiguous", () => {
    assert.equal(reconstructProperty(site, []).ok, false);
    assert.equal(reconstructProperty(site, []).buildings.length, 0);
    const east = shift(site.lat, site.lng, 0, 10);
    const west = shift(site.lat, site.lng, 0, -10);
    const ambiguous = reconstructProperty(site, [
      { id: "way/a", ring: squareAround(east.lat, east.lng, 6), contains: false, distanceM: 10, buildingType: "house", areaSqFt: 1800, address: "" },
      { id: "way/b", ring: squareAround(west.lat, west.lng, 6), contains: false, distanceM: 10, buildingType: "house", areaSqFt: 1800, address: "" },
    ]);
    assert.equal(ambiguous.ok, false);
    assert.equal(ambiguous.buildings.length, 0);
    const wrongNumber = reconstructProperty(site, [
      { ...house, contains: true, address: "1008 S Park Blvd" },
    ]);
    assert.equal(wrongNumber.ok, false);
  });

  it("saves and reopens the house and garage with the same ids and estimated flags", () => {
    const garageAt = shift(site.lat, site.lng, 0, 16);
    const result = reconstructProperty(site, [
      house,
      { id: "way/g", ring: squareAround(garageAt.lat, garageAt.lng, 3), contains: false, distanceM: 16, buildingType: "garage", areaSqFt: 400, address: "" },
    ]);
    let geometry = createEmptyGeometry();
    geometry.site = site;
    geometry = mergePackInto(geometry, { siteShapes: result.buildings });
    const reopened = listBuildings(normalizeGeometry(JSON.parse(JSON.stringify(geometry))));
    assert.equal(reopened.length, 2);
    assert.deepEqual(
      reopened.map((building) => building.id).sort(),
      result.buildings.map((building) => building.id).sort(),
    );
    assert.ok(reopened.every((building) => building.estimated === true && building.geometrySource === "openstreetmap"));
    assert.deepEqual(
      reopened.flatMap((building) => building.parts.map((part) => part.id)).sort(),
      result.buildings.flatMap((building) => building.parts.map((part) => part.id)).sort(),
    );
  });

  it("keeps a USA Structures footprint estimated, attributed, and stable through save and undo", () => {
    const forced = reconstructHouse({
      source: "usa-structures",
      verified: true,
      points: osmRing,
      wallHeightIn: 120,
      roofPitch: 6,
    });
    assert.equal(forced.building.estimated, true);
    assert.equal(forced.building.footprintVerified, false);
    assert.equal(forced.building.heightVerified, false);
    assert.equal(forced.building.roofVerified, false);
    assert.equal(forced.building.footprintLicense, "CC BY 4.0");

    const result = reconstructProperty(site, [
      {
        ...house,
        id: "53bb9df3-faff-4b67-8f30-243331029c06",
        geometrySource: "usa-structures",
        footprintAttribution: "USA Structures, FEMA / Oak Ridge National Laboratory / USGS",
        footprintLicense: "CC BY 4.0",
        heightFt: 18,
      },
    ]);
    const building = result.buildings[0];
    assert.equal(building.id, "usa-53bb9df3-faff-4b67-8f30-243331029c06");
    assert.equal(building.geometrySource, "usa-structures");
    assert.equal(building.estimated, true);
    assert.equal(building.footprintVerified, false);
    assert.equal(building.heightVerified, false);
    assert.equal(building.footprintLicense, "CC BY 4.0");
    assert.ok(building.parts.filter((part) => part.part === "wall").every((part) => part.heightEstimated === true));
    const roof = building.parts.find((part) => part.part === "roof");
    const edited = editHousePart(building, roof.id, { pitch: 8 });
    assert.equal(edited.roofPitch, 8);
    assert.equal(edited.roofVerified, false);
    assert.equal(edited.footprintLicense, "CC BY 4.0");
    assert.equal(edited.parts.find((part) => part.id === roof.id).id, roof.id);

    let geometry = createEmptyGeometry();
    geometry.site = site;
    geometry = mergePackInto(geometry, { siteShapes: [edited] });
    const undone = JSON.parse(JSON.stringify(JSON.parse(JSON.stringify(geometry))));
    const reopened = listBuildings(normalizeGeometry(undone));
    assert.equal(reopened.length, 1);
    assert.equal(reopened[0].geometrySource, "usa-structures");
    assert.equal(reopened[0].footprintAttribution, "USA Structures, FEMA / Oak Ridge National Laboratory / USGS");
    assert.equal(reopened[0].footprintLicense, "CC BY 4.0");
    assert.equal(reopened[0].estimated, true);
    assert.deepEqual(
      reopened[0].parts.map((part) => part.id),
      edited.parts.map((part) => part.id),
    );
  });

  it("reconstructs an Austin address with the same rules and keeps measurements verified", () => {
    const austin = { ...site, lat: 30.2672, lng: -97.7431, address: "500 W 6th St, Austin, TX" };
    const ring = squareAround(austin.lat, austin.lng, 8);
    const result = reconstructProperty(austin, [{ ...house, id: "way/austin", ring, address: "500 W 6th St" }]);
    assert.equal(result.ok, true);
    assert.equal(result.buildings[0].id, "osm-way-austin");
    assert.equal(result.buildings[0].estimated, true);
    assert.equal(result.buildings[0].footprintVerified, false);
    assert.equal(result.buildings[0].geometrySource, "openstreetmap");
    const corner = planToLatLng(austin, result.buildings[0].points[0]);
    assert.ok(Math.abs(corner.lat - ring[0].lat) < 0.00003);

    const measured = reconstructHouse({ source: "measurement", verified: true, points: osmRing, wallHeightIn: 108, roofPitch: 6 });
    assert.equal(measured.building.estimated, false);
    assert.equal(measured.building.footprintVerified, true);
    assert.equal(measured.building.heightVerified, true);
    assert.equal(measured.building.roofVerified, true);

    const unlabeled = reconstructProperty(austin, [{ ...house, id: "county-plain", ring, address: "500 W 6th St", geometrySource: "county" }]);
    assert.equal(unlabeled.buildings[0].footprintAttribution, "");
    assert.equal(unlabeled.buildings[0].traceSource, "huella del condado");
    const credited = reconstructProperty(austin, [
      { ...house, id: "cook-9", ring, address: "500 W 6th St", geometrySource: "county", footprintAttribution: "Cook County Building Footprints 2022", footprintLicense: "Cook County open data, as-is" },
    ]);
    assert.equal(credited.buildings[0].footprintAttribution, "Cook County Building Footprints 2022");
    assert.equal(credited.buildings[0].traceSource, "Cook County Building Footprints 2022");
    assert.equal(credited.buildings[0].estimated, true);
    assert.equal(credited.buildings[0].footprintVerified, false);
  });
});
