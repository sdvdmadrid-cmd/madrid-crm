import assert from "node:assert/strict";
import test from "node:test";
import { cadTenantMissingResponse, requireCadTenantId } from "../../src/lib/cad-tenant.js";

test("requireCadTenantId rejects empty tenant ids", () => {
  assert.throws(() => requireCadTenantId(""), /Tenant authorization required/);
  assert.throws(() => requireCadTenantId(null), /Tenant authorization required/);
  assert.equal(requireCadTenantId("tenant-a"), "tenant-a");
});

test("cadTenantMissingResponse fails closed when tenantDbId is absent", async () => {
  const missing = cadTenantMissingResponse({ tenantDbId: null });
  assert.equal(missing.status, 403);
  const body = await missing.json();
  assert.equal(body.success, false);
  assert.equal(cadTenantMissingResponse({ tenantDbId: "tenant-a" }), null);
});
