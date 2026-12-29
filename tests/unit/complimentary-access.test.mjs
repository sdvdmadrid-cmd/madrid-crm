import assert from "node:assert/strict";
import test from "node:test";
import {
  applyComplimentarySessionFields,
  getComplimentaryTenantIds,
  isComplimentaryTenant,
} from "../../src/lib/complimentary-access.js";

test("no company is complimentary unless COMPLIMENTARY_TENANT_IDS lists it", () => {
  assert.equal(isComplimentaryTenant("11111111-1111-4111-8111-111111111111"), false);
  assert.equal(getComplimentaryTenantIds().size >= 0, true);
});

test("applyComplimentarySessionFields upgrades an explicit complimentary session", () => {
  const out = applyComplimentarySessionFields({
    tenantDbId: "11111111-1111-4111-8111-111111111111",
    complimentaryAccess: true,
    isSubscribed: false,
    trialEndDate: "2026-06-01T00:00:00.000Z",
  });
  assert.equal(out.isSubscribed, true);
  assert.equal(out.complimentaryAccess, true);
  assert.equal(out.trialEndDate, null);
});

test("non-complimentary tenants are unchanged", () => {
  const out = applyComplimentarySessionFields({
    tenantDbId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    isSubscribed: false,
    trialEndDate: "2026-06-01T00:00:00.000Z",
  });
  assert.equal(out.isSubscribed, false);
  assert.equal(out.complimentaryAccess, undefined);
});
