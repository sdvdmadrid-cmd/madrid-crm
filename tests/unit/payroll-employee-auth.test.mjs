import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { generatePayrollWorkerPassword } from "../../src/lib/payroll-worker-password.js";
import { buildEmployeeInsertRow } from "../../src/lib/payroll-serializer.js";

describe("payroll-employee-auth", () => {
  it("generatePayrollWorkerPassword meets login complexity rules", () => {
    for (let i = 0; i < 20; i += 1) {
      const password = generatePayrollWorkerPassword();
      assert.ok(password.length >= 12);
      assert.match(password, /[a-z]/);
      assert.match(password, /[A-Z]/);
      assert.match(password, /[0-9]/);
      assert.match(password, /[^A-Za-z0-9]/);
    }
  });
});

describe("buildEmployeeInsertRow worker linkage", () => {
  it("stores worker user_id separately from created_by", () => {
    const row = buildEmployeeInsertRow(
      { firstName: "Sergio", lastName: "Pérez", email: "sergio@example.com" },
      "tenant-uuid",
      { createdByUserId: "owner-uuid", workerUserId: "worker-uuid" },
    );
    assert.equal(row.user_id, "worker-uuid");
    assert.equal(row.created_by, "owner-uuid");
    assert.equal(row.tenant_id, "tenant-uuid");
  });
});