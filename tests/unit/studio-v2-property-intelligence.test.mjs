import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILDING_CLASSES,
  buildPropertyIntelligence,
  canReconstructSingleFamily,
  classifyBuilding,
} from "../../src/lib/studio-v2/document/property-intelligence.js";
import { PROVENANCE, createEmptyDocument } from "../../src/lib/studio-v2/document/schema.js";

function square(areaHint = 1) {
  return [
    { lat: 42.01, lng: -88.17 },
    { lat: 42.01, lng: -88.1698 },
    { lat: 42.0102, lng: -88.1698 },
    { lat: 42.0102, lng: -88.17 },
  ].map((point) => ({ lat: point.lat, lng: point.lng + areaHint * 0 }));
}

test("classification distinguishes the required building classes from source tags", () => {
  const cases = [
    ["house", "single-family"],
    ["terrace", "townhouse"],
    ["semidetached_house", "duplex"],
    ["residential", "unknown"],
    ["apartments", "apartment"],
    ["commercial", "commercial"],
    ["industrial", "industrial"],
    ["church", "civic"],
    ["garage", "garage"],
    ["shed", "shed"],
    ["yes", "unknown"],
  ];
  for (const [tag, expected] of cases) {
    const result = classifyBuilding({
      id: tag,
      areaSqFt: 2200,
      ring: square(),
      geometrySource: "openstreetmap",
      sourceAttributes: { building: tag, geometrySource: "openstreetmap" },
    });
    assert.equal(result.buildingClass, expected, tag);
    assert.equal(BUILDING_CLASSES.includes(result.buildingClass), true);
  }
});

test("generic residential occupancy is not treated as a single-family house", () => {
  const result = classifyBuilding({
    id: "usa-1",
    areaSqFt: 2400,
    buildingType: "house",
    geometrySource: "usa-structures",
    sourceAttributes: {
      primaryOccupancy: "Residential",
      occupancyClass: "Residential",
      geometrySource: "usa-structures",
    },
  });
  assert.equal(result.buildingClass, "unknown");
  assert.equal(canReconstructSingleFamily(result), false);
});

test("Microsoft or county footprints without use tags stay unknown", () => {
  const result = classifyBuilding({
    id: "ms-1",
    areaSqFt: 2100,
    buildingType: "house",
    stories: 1,
    geometrySource: "microsoft",
    sourceAttributes: { geometrySource: "microsoft" },
  });
  assert.equal(result.buildingClass, "unknown");
  assert.equal(result.signals.some((item) => item.kind === "legacy-building-type"), true);
});

test("a 60,000 sq ft area is a warning and not the only classification rule", () => {
  const largeHouse = classifyBuilding({
    id: "large-house",
    areaSqFt: 62000,
    ring: square(),
    geometrySource: "openstreetmap",
    sourceAttributes: { building: "house", geometrySource: "openstreetmap" },
  });
  assert.equal(largeHouse.buildingClass, "single-family");
  assert.equal(largeHouse.warnings.includes("area-at-or-above-60000-sqft"), true);
  assert.equal(largeHouse.exceedsModel, true);
  assert.equal(canReconstructSingleFamily(largeHouse), false);

  const largeUnknown = classifyBuilding({
    id: "large-unknown",
    areaSqFt: 113418,
    ring: square(),
    geometrySource: "openstreetmap",
    sourceAttributes: { building: "yes", geometrySource: "openstreetmap" },
  });
  assert.equal(largeUnknown.buildingClass, "unknown");
  assert.equal(largeUnknown.warnings.includes("area-at-or-above-60000-sqft"), true);
});

test("stories and height can keep a tall building out of the single-family model", () => {
  const apartments = classifyBuilding({
    id: "apt",
    areaSqFt: 18000,
    geometrySource: "openstreetmap",
    sourceAttributes: { building: "residential", levels: 8, geometrySource: "openstreetmap" },
  });
  assert.equal(apartments.buildingClass, "apartment");

  const tallHouseTag = classifyBuilding({
    id: "tall",
    areaSqFt: 4000,
    geometrySource: "openstreetmap",
    sourceAttributes: { building: "house", levels: 3, geometrySource: "openstreetmap" },
  });
  assert.equal(tallHouseTag.buildingClass, "multi-family");
  assert.equal(canReconstructSingleFamily(tallHouseTag), false);
});

test("only a justified single-family footprint may create estimated massing", () => {
  const house = buildPropertyIntelligence({
    candidates: [
      {
        id: "way/1",
        contains: true,
        distanceM: 0,
        areaSqFt: 2100,
        ring: square(),
        roofType: "",
        geometrySource: "openstreetmap",
        footprintAttribution: "© OpenStreetMap contributors",
        sourceAttributes: { building: "house", geometrySource: "openstreetmap" },
      },
    ],
    attempts: [{ source: "openstreetmap", outcome: "match" }],
    attribution: "© OpenStreetMap contributors",
    license: "ODbL 1.0",
  });
  assert.equal(house.outcome, "estimated-massing");
  assert.equal(house.reconstructSingleFamily, true);
  assert.equal(house.confidence.visualReconstruction.level, "low");
  assert.equal(house.confidence.measurement.level, "estimated");
  assert.equal(house.evidence.openings.provenance, PROVENANCE.UNAVAILABLE);
  assert.equal(house.evidence.siding.provenance, PROVENANCE.UNAVAILABLE);
  assert.equal(house.parcel.status, "unavailable");

  const commercial = buildPropertyIntelligence({
    candidates: [
      {
        id: "way/2",
        contains: true,
        areaSqFt: 113418,
        ring: square(),
        geometrySource: "openstreetmap",
        sourceAttributes: { building: "commercial", name: "Willis Tower", geometrySource: "openstreetmap" },
      },
    ],
  });
  assert.equal(commercial.primaryClass, "commercial");
  assert.equal(commercial.outcome, "non-residential-context");
  assert.equal(commercial.reconstructSingleFamily, false);
  assert.equal(commercial.confidence.visualReconstruction.level, "none");

  const unmatched = buildPropertyIntelligence({
    candidates: [
      {
        id: "usa-far",
        contains: false,
        distanceM: 47,
        areaSqFt: 7214,
        ring: square(),
        geometrySource: "usa-structures",
        sourceAttributes: {
          occupancyClass: "Commercial",
          primaryOccupancy: "Professional/Technical Services",
          geometrySource: "usa-structures",
        },
      },
    ],
  });
  assert.equal(unmatched.outcome, "uncertain");
  assert.equal(unmatched.primaryClass, "unknown");
  assert.equal(unmatched.reconstructSingleFamily, false);
  assert.equal(unmatched.missingEvidence.includes("property-match"), true);
});

test("ProjectDocument reserves future site systems and keeps parcel unavailable", () => {
  const doc = createEmptyDocument();
  assert.equal(doc.parcelBoundary, null);
  assert.equal(doc.propertyIntelligence, null);
  assert.deepEqual(doc.futureSiteSystems.decks, []);
  assert.deepEqual(doc.futureSiteSystems.pools, []);
  assert.deepEqual(doc.futureSiteSystems.pergolas, []);
  assert.deepEqual(doc.futureSiteSystems.outdoorKitchens, []);
  assert.equal(doc.futureSiteSystems.grading, null);
  assert.equal(doc.terrain.elevationSource, "flat-estimated");
});
