import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluatePunchGeofence,
  normalizePunchGps,
  parseWorkGeofence,
  GEOFENCE_STATUS,
} from "../../src/lib/payroll-geofence-core.js";

const SITE = {
  metadata: {
    workGeofence: {
      enabled: true,
      latitude: 41.8781,
      longitude: -87.6298,
      radiusMeters: 200,
      label: "Main shop",
    },
  },
};

describe("payroll geofence", () => {
  it("accepts punch inside configured geofence", () => {
    const gps = { lat: 41.8785, lng: -87.6295, accuracy: 12 };
    const result = evaluatePunchGeofence(SITE, gps);
    assert.equal(result.status, GEOFENCE_STATUS.OK);
    assert.equal(result.warning, null);
    assert.ok(result.distanceMeters < 200);
  });

  it("warns about a punch outside the work area and never decides to reject it", () => {
    const gps = { lat: 42.36, lng: -71.06, accuracy: 20 };
    const result = evaluatePunchGeofence(SITE, gps);
    assert.equal(result.status, GEOFENCE_STATUS.OUTSIDE);
    assert.match(result.warning, /outside the work area/i);
    assert.equal("allowed" in result, false);
  });

  it("allows punch without GPS and surfaces warning", () => {
    const result = evaluatePunchGeofence(SITE, null);
    assert.equal(result.status, GEOFENCE_STATUS.MISSING_GPS);
    assert.match(result.warning, /no location/i);
  });

  it("parses per-business workGeofence from payroll settings metadata", () => {
    const fence = parseWorkGeofence(SITE);
    assert.equal(fence.configured, true);
    assert.equal(fence.radiusMeters, 200);
    assert.equal(fence.label, "Main shop");
  });

  it("normalizes portal/admin metadata.gps payload", () => {
    const metadata = {
      gps: {
        lat: 41.88,
        lng: -87.63,
        accuracy: 8.5,
        capturedAt: "2026-12-29T15:00:00.000Z",
      },
    };
    const gps = normalizePunchGps(metadata);
    assert.equal(gps.lat, 41.88);
    assert.equal(gps.lng, -87.63);
    assert.equal(gps.accuracy, 8.5);
    assert.equal(gps.capturedAt, "2026-12-29T15:00:00.000Z");
  });

  it("portal clock payload shape includes metadata.gps after client capture", () => {
    const body = {
      action: "clock_in",
      metadata: {
        gps: {
          lat: 41.8782,
          lng: -87.6299,
          accuracy: 15,
          capturedAt: "2026-12-29T16:00:00.000Z",
        },
      },
    };
    assert.equal(body.action, "clock_in");
    const gps = normalizePunchGps(body.metadata);
    assert.ok(gps);
    const evalResult = evaluatePunchGeofence(SITE, gps);
    assert.equal(evalResult.status, GEOFENCE_STATUS.OK);
  });
});