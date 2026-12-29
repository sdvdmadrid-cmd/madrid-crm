import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getRoleCapabilities,
  isAdminRole,
  canReadTenantData,
} from "../../src/lib/access-control.js";

describe("access-control owner/admin alignment", () => {
  it("treats owner as admin-equivalent for capabilities.isAdmin", () => {
    const caps = getRoleCapabilities("owner");
    assert.equal(caps.role, "owner");
    assert.equal(isAdminRole("owner"), true);
    assert.equal(caps.isAdmin, true);
    assert.equal(caps.canManageSensitiveData, true);
    assert.equal(caps.canDeleteRecords, true);
    assert.equal(caps.canSendExternalCommunications, true);
  });

  it("keeps viewer blocked from tenant reads", () => {
    const caps = getRoleCapabilities("viewer");
    assert.equal(caps.isAdmin, false);
    assert.equal(canReadTenantData("viewer"), false);
    assert.equal(caps.canReadTenantData, false);
  });

  it("maps contractor to worker with operational write but not admin", () => {
    const caps = getRoleCapabilities("contractor");
    assert.equal(caps.role, "worker");
    assert.equal(caps.isWorker, true);
    assert.equal(caps.isAdmin, false);
    assert.equal(caps.canWriteOperationalData, true);
    assert.equal(caps.canDeleteRecords, false);
  });
});
