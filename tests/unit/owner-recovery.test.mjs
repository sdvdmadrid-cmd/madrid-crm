import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return {
        url: "data:text/javascript,export default {};",
        shortCircuit: true,
      };
    }

    if (specifier.startsWith("@/")) {
      const target = resolve(workspaceRoot, "src", specifier.slice(2));
      const candidates = [target, `${target}.js`, `${target}.jsx`];
      const match = candidates.find((candidate) => existsSync(candidate));
      if (match) {
        return {
          url: pathToFileURL(match).href,
          shortCircuit: true,
        };
      }
    }

    return nextResolve(specifier, context);
  },
});

const {
  isOwnerStoredAsWorker,
  resolveAuthorizedRole,
} = await import("../../src/lib/access-control.js");
const { toPersistedProfileRole } = await import("../../src/lib/profiles.js");
const { normalizeAuthUser } = await import("../../src/lib/supabase-auth.js");

const OWN = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER = "bbbbbbbb-0000-4000-8000-000000000002";

const resolveRole = (over = {}) =>
  resolveAuthorizedRole({
    profileRole: "worker",
    appRole: "owner",
    profileId: OWN,
    profileTenantId: OWN,
    ...over,
  });

describe("profile save stores owner", () => {
  it("persists a new company owner as owner", () => {
    assert.equal(toPersistedProfileRole("owner"), "owner");
    assert.equal(toPersistedProfileRole("OWNER"), "owner");
  });

  it("still stores admin and super_admin as admin, and workers as worker", () => {
    assert.equal(toPersistedProfileRole("admin"), "admin");
    assert.equal(toPersistedProfileRole("super_admin"), "admin");
    assert.equal(toPersistedProfileRole("worker"), "worker");
    assert.equal(toPersistedProfileRole("contractor"), "worker");
    assert.equal(toPersistedProfileRole("viewer"), "worker");
  });
});

describe("owner saved as worker", () => {
  it("is an owner only when all three facts agree", () => {
    assert.equal(resolveRole(), "owner");
    assert.equal(resolveRole({ appRole: "admin" }), "owner");
    assert.equal(resolveRole({ profileTenantId: OTHER }), "worker");
    assert.equal(resolveRole({ appRole: "worker" }), "worker");
    assert.equal(resolveRole({ appRole: "viewer" }), "worker");
    assert.equal(resolveRole({ appRole: "" }), "worker");
  });

  it("keeps a payroll worker in another company as worker even with a stale owner app role", () => {
    assert.equal(
      resolveRole({
        profileId: OWN,
        profileTenantId: OTHER,
        appRole: "owner",
      }),
      "worker",
    );
    assert.equal(
      isOwnerStoredAsWorker({
        profileRole: "worker",
        appRole: "owner",
        profileId: OWN,
        profileTenantId: OTHER,
      }),
      false,
    );
  });

  it("keeps an own-company login with app role worker as worker", () => {
    assert.equal(resolveRole({ appRole: "worker" }), "worker");
  });

  it("stays a worker when either id is missing", () => {
    for (const missing of [undefined, null, ""]) {
      assert.equal(resolveRole({ profileId: missing }), "worker");
      assert.equal(resolveRole({ profileTenantId: missing }), "worker");
      assert.equal(
        resolveRole({ profileId: missing, profileTenantId: missing }),
        "worker",
      );
    }
  });

  it("never trusts user_metadata for owner recovery", () => {
    const user = {
      id: OWN,
      email: "owner@example.com",
      app_metadata: {},
      user_metadata: { role: "owner" },
    };
    const profile = { id: OWN, tenantId: OWN, role: "worker" };
    assert.equal(normalizeAuthUser(user, profile).role, "worker");
  });

  it("resolves an affected owner to owner at login", () => {
    const user = {
      id: OWN,
      email: "owner@example.com",
      app_metadata: { role: "owner" },
      user_metadata: { role: "worker" },
    };
    const profile = { id: OWN, tenantId: OWN, role: "worker" };
    assert.equal(normalizeAuthUser(user, profile).role, "owner");
  });

  it("leaves other stored roles alone", () => {
    assert.equal(resolveRole({ profileRole: "viewer" }), "viewer");
    assert.equal(resolveRole({ profileRole: "admin" }), "admin");
    assert.equal(resolveRole({ profileRole: "owner", appRole: "worker" }), "owner");
  });

  it("keeps super_admin rules unchanged", () => {
    assert.equal(
      resolveAuthorizedRole({
        profileRole: "worker",
        appRole: "super_admin",
        profileId: OWN,
        profileTenantId: OWN,
      }),
      "super_admin",
    );
    assert.equal(
      normalizeAuthUser(
        {
          id: OWN,
          email: "owner@fieldbaseapp.net",
          app_metadata: { role: "owner" },
          user_metadata: {},
        },
        { id: OWN, tenantId: OWN, role: "worker" },
      ).role,
      "super_admin",
    );
    assert.equal(
      normalizeAuthUser(
        {
          id: OWN,
          email: "staff@example.com",
          app_metadata: { role: "super_admin" },
          user_metadata: {},
        },
        { id: OWN, tenantId: OWN, role: "admin" },
      ).role,
      "super_admin",
    );
  });

  it("uses the same rule in the repair migration", () => {
    const sql = readFileSync(
      "supabase/migrations/20261230180000_repair_owner_profiles_saved_as_worker.sql",
      "utf8",
    );
    const update = sql.slice(sql.indexOf("update public.profiles"));
    assert.match(update, /p\.role = 'worker'/);
    assert.match(update, /p\.tenant_id::text = p\.id::text/);
    assert.match(update, /raw_app_meta_data ->> 'role'\)\) in \('owner', 'admin'\)/);
    assert.doesNotMatch(update, /raw_user_meta_data/);
    assert.match(sql, /Read-only preview/);
  });
});
