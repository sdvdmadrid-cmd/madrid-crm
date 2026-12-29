import test from "node:test";
import assert from "node:assert/strict";
import {
  routeOptimizeQuotaKey,
  utcDateYmd,
  ROUTE_OPTIMIZE_DAILY_PER_TENANT_DEFAULT,
  resolveRouteOptimizeDailyLimit,
} from "../../src/lib/google-maps-usage-core.js";
import {
  createPlacesSessionToken,
  sanitizePlacesSessionToken,
} from "../../src/lib/places-session-core.js";
import { resolveStoredStopCoordinates } from "../../src/lib/google-route-optimization-core.js";

test("route optimize quota key is stable per tenant/day", () => {
  const key = routeOptimizeQuotaKey("tenant-abc", "2026-12-29");
  assert.equal(key, "maps:route-optimize:tenant-abc:2026-12-29");
  assert.match(utcDateYmd(new Date("2026-12-29T18:00:00.000Z")), /^\d{4}-\d{2}-\d{2}$/);
});

test("resolveRouteOptimizeDailyLimit defaults", () => {
  const prev = process.env.ROUTE_OPTIMIZE_DAILY_PER_TENANT;
  delete process.env.ROUTE_OPTIMIZE_DAILY_PER_TENANT;
  assert.equal(resolveRouteOptimizeDailyLimit(), ROUTE_OPTIMIZE_DAILY_PER_TENANT_DEFAULT);
  process.env.ROUTE_OPTIMIZE_DAILY_PER_TENANT = "5";
  assert.equal(resolveRouteOptimizeDailyLimit(), 5);
  if (prev === undefined) delete process.env.ROUTE_OPTIMIZE_DAILY_PER_TENANT;
  else process.env.ROUTE_OPTIMIZE_DAILY_PER_TENANT = prev;
});

test("places session token sanitization", () => {
  const token = createPlacesSessionToken();
  assert.ok(token.length >= 8);
  assert.equal(sanitizePlacesSessionToken(token), token);
  assert.equal(sanitizePlacesSessionToken("bad token!"), "");
});

test("resolveStoredStopCoordinates rejects missing coords", () => {
  const fail = resolveStoredStopCoordinates({ label: "Roof job", location: "Austin, TX" });
  assert.equal(fail.ok, false);
  const ok = resolveStoredStopCoordinates({ lat: 30.2, lng: -97.7, location: "Austin" });
  assert.equal(ok.ok, true);
});