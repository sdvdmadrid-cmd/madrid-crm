import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDirectionsRequestParams,
  reorderStopsByWaypointOrder,
  buildGoogleMapsDirectionsUrl,
  formatDriveDistance,
  formatDriveDuration,
} from "../../src/lib/google-route-optimization-core.js";

test("buildDirectionsRequestParams adds optimize prefix", () => {
  const built = buildDirectionsRequestParams({
    origin: { lat: 30.0, lng: -97.0 },
    destination: { lat: 30.0, lng: -97.0 },
    waypoints: [
      { lat: 30.1, lng: -97.1 },
      { address: "Austin, TX" },
    ],
  });
  assert.equal(built.ok, true);
  assert.match(built.params.waypoints, /^optimize:true\|/);
  assert.equal(built.params.origin, "30,-97");
});

test("reorderStopsByWaypointOrder follows Google index list", () => {
  const stops = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(reorderStopsByWaypointOrder(stops, [2, 0, 1]), [
    { id: "c" },
    { id: "a" },
    { id: "b" },
  ]);
});

test("buildGoogleMapsDirectionsUrl builds round trip link", () => {
  const url = buildGoogleMapsDirectionsUrl(
    [
      { lat: 30.0, lng: -97.0 },
      { lat: 30.2, lng: -97.2 },
      { lat: 30.3, lng: -97.3 },
    ],
    { roundTrip: true },
  );
  assert.match(url, /^https:\/\/www\.google\.com\/maps\/dir\/\?/);
  assert.match(url, /origin=30%2C-97|origin=30,-97/);
  assert.match(url, /destination=30%2C-97|destination=30,-97/);
});

test("format drive helpers", () => {
  assert.equal(formatDriveDuration(3661), "1h 1m");
  assert.equal(formatDriveDistance(8046.72), "5.0 mi");
});