import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  DENIED_ROLE,
  canReadTenantData,
  canWriteOperationalData,
  getRoleCapabilities,
  isAdminRole,
  isSuperAdminRole,
  normalizeAppRole,
  resolveAuthorizedRole,
} from "../../src/lib/access-control.js";
import { csrfBlocksMutation } from "../../src/lib/csrf-origin.js";
import {
  parseAccountRole,
  tenantSlugFromUser,
} from "../../src/lib/platform-tenant-accounts.js";

const root = process.cwd();

describe("unknown roles are denied", () => {
  it("does not turn a blank or unknown role into a worker", () => {
    for (const role of ["", "   ", null, undefined, "guest", "hacker", "superadmin"]) {
      assert.equal(normalizeAppRole(role), DENIED_ROLE);
      assert.equal(canReadTenantData(role), false);
      assert.equal(canWriteOperationalData(role), false);
      assert.equal(isAdminRole(role), false);
      assert.equal(isSuperAdminRole(role), false);
    }
    assert.equal(getRoleCapabilities("guest").canReadTenantData, false);
    assert.equal(getRoleCapabilities("guest").canWriteOperationalData, false);
  });

  it("keeps known contractor, viewer, and owner mappings", () => {
    assert.equal(normalizeAppRole("contractor"), "worker");
    assert.equal(normalizeAppRole(" OWNER "), "owner");
    assert.equal(canReadTenantData("viewer"), false);
    assert.equal(canWriteOperationalData("worker"), true);
  });

  it("ignores user-editable metadata and forged super_admin app metadata", () => {
    assert.equal(
      resolveAuthorizedRole({
        profileRole: "worker",
        appRole: "super_admin",
        isPlatformOperator: false,
      }),
      "worker",
    );
    assert.equal(
      resolveAuthorizedRole({
        profileRole: "",
        appRole: "super_admin",
        isPlatformOperator: false,
      }),
      DENIED_ROLE,
    );
    assert.equal(
      resolveAuthorizedRole({
        profileRole: "worker",
        appRole: "admin",
        isPlatformOperator: true,
      }),
      "super_admin",
    );
    assert.equal(
      resolveAuthorizedRole({
        profileRole: "",
        appRole: "admin",
        isPlatformOperator: false,
      }),
      "admin",
    );
  });

  it("session building does not trust user_metadata for role or tenant", () => {
    const src = readFileSync(
      path.join(root, "src/lib/supabase-auth.js"),
      "utf8",
    );
    assert.match(src, /resolveAuthorizedRole/);
    assert.doesNotMatch(src, /userMetadata\.role/);
    assert.doesNotMatch(src, /userMetadata\.tenant/);
    assert.doesNotMatch(src, /user_metadata\?\.role/);
    assert.doesNotMatch(src, /user\?\.id;/);
  });

  it("profile writes refuse to store an unknown role as worker", () => {
    const src = readFileSync(path.join(root, "src/lib/profiles.js"), "utf8");
    assert.match(src, /Refusing to persist role/);
    assert.doesNotMatch(src, /return "worker";\n\}/);
  });

  it("signup rejects an explicit unknown role instead of storing worker", () => {
    const src = readFileSync(
      path.join(root, "src/app/api/auth/register/route.js"),
      "utf8",
    );
    assert.match(src, /Role is not allowed/);
    assert.doesNotMatch(src, /ALLOWED_ROLES\.has\(requestedRole\) \? requestedRole : "worker"/);
  });
});

describe("cookie mutations require same origin", () => {
  const trusted = "http://localhost:3000";

  it("blocks a cross-site post that carries the session cookie", () => {
    const decision = csrfBlocksMutation({
      method: "POST",
      hasSessionCookie: true,
      trustedOrigin: trusted,
      originHeader: "https://evil.example",
    });
    assert.equal(decision.status, 403);
  });

  it("blocks a cookie mutation that omits origin and referer", () => {
    const decision = csrfBlocksMutation({
      method: "PATCH",
      hasSessionCookie: true,
      trustedOrigin: trusted,
    });
    assert.equal(decision.status, 403);
    assert.match(decision.error, /Missing origin/);
  });

  it("allows the same origin, bearer clients, and anonymous posts", () => {
    assert.equal(
      csrfBlocksMutation({
        method: "POST",
        hasSessionCookie: true,
        trustedOrigin: trusted,
        originHeader: trusted,
      }),
      null,
    );
    assert.equal(
      csrfBlocksMutation({
        method: "POST",
        hasSessionCookie: true,
        hasBearerToken: true,
        trustedOrigin: trusted,
        originHeader: "https://evil.example",
      }),
      null,
    );
    assert.equal(
      csrfBlocksMutation({
        method: "POST",
        hasSessionCookie: false,
        trustedOrigin: trusted,
        originHeader: "https://evil.example",
      }),
      null,
    );
    assert.equal(
      csrfBlocksMutation({
        method: "GET",
        hasSessionCookie: true,
        trustedOrigin: trusted,
      }),
      null,
    );
  });

  it("middleware applies the same check to every API mutation", () => {
    const src = readFileSync(path.join(root, "middleware.js"), "utf8");
    assert.match(src, /csrfBlocksMutation/);
    assert.match(src, /csrfResponseForApi/);
  });
});

describe("privilege checks do not trust client metadata", () => {
  it("does not treat user_metadata.role as super_admin", () => {
    const user = {
      app_metadata: { role: "worker", tenant_id: "tenant-a" },
      user_metadata: { role: "super_admin", tenant_id: "tenant-b" },
    };
    assert.equal(parseAccountRole(user), "worker");
    assert.equal(tenantSlugFromUser(user), "tenant-a");
    assert.equal(
      parseAccountRole({ user_metadata: { role: "super_admin" } }),
      "viewer",
    );
  });

  it("system settings uses the resolved session role", () => {
    const src = readFileSync(
      path.join(root, "src/app/api/admin/system-settings/route.js"),
      "utf8",
    );
    assert.match(src, /getAuthenticatedTenantContext/);
    assert.match(src, /context\.role !== "super_admin"/);
    assert.doesNotMatch(src, /app_metadata\?\.role/);
  });

  it("notifications deny unknown roles and missing tenants", () => {
    const src = readFileSync(
      path.join(root, "src/app/api/notifications/route.js"),
      "utf8",
    );
    assert.match(src, /if \(!canRead\(role\)\) return forbiddenResponse\(\)/);
    assert.match(src, /!tenantDbId/);
  });
});
