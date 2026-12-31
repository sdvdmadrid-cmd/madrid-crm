import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { callRoute, db, readSetCookie, sessionCookie } from "../helpers/route-harness.mjs";
import { seedCompany } from "../helpers/seed-company.mjs";

const { resolveAuthorizedRole } = await import("../../src/lib/access-control.js");
const { normalizeAuthUser } = await import("../../src/lib/supabase-auth.js");
const { resolveCachedSessionRole } = await import("../../src/lib/session-role.js");

const OWN = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER = "bbbbbbbb-0000-4000-8000-000000000002";

const resolve = (over = {}) =>
  resolveAuthorizedRole({
    profileRole: "worker",
    appRole: "owner",
    profileId: OWN,
    profileTenantId: OWN,
    ...over,
  });

describe("owner saved as worker", () => {
  it("is an owner only when all three facts agree", () => {
    assert.equal(resolve(), "owner");
    assert.equal(resolve({ appRole: "admin" }), "owner");
    assert.equal(resolve({ profileTenantId: OTHER }), "worker");
    assert.equal(resolve({ appRole: "worker" }), "worker");
    assert.equal(resolve({ appRole: "viewer" }), "worker");
    assert.equal(resolve({ appRole: "" }), "worker");
  });

  it("stays a worker when either id is missing", () => {
    for (const missing of [undefined, null, ""]) {
      assert.equal(resolve({ profileId: missing }), "worker");
      assert.equal(resolve({ profileTenantId: missing }), "worker");
      assert.equal(resolve({ profileId: missing, profileTenantId: missing }), "worker");
    }
  });

  it("never trusts user_metadata", () => {
    const user = { id: OWN, email: "x@test", app_metadata: {}, user_metadata: { role: "owner" } };
    const profile = { id: OWN, tenantId: OWN, role: "worker" };
    assert.equal(normalizeAuthUser(user, profile).role, "worker");
  });

  it("leaves other stored roles alone", () => {
    assert.equal(resolve({ profileRole: "viewer" }), "viewer");
    assert.equal(resolve({ profileRole: "admin" }), "admin");
    assert.equal(resolve({ profileRole: "owner", appRole: "worker" }), "owner");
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
    assert.match(sql, /'admin', 'worker', 'owner', 'viewer'/);
  });
});

describe("cookies that still say worker", () => {
  let acme;
  let staleCookie;

  beforeEach(async () => {
    db.reset();
    acme = await seedCompany(db);
    db.tables.profiles.find((row) => row.id === acme.tenantId).role = "worker";
    staleCookie = await sessionCookie({ ...acme.sessions.owner, role: "worker" });
  });

  it("gives an affected owner their pages and API back without signing in again", async () => {
    const cached = await resolveCachedSessionRole({ ...acme.sessions.owner, role: "worker" });
    assert.deepEqual(cached, { role: "owner", state: "active" });

    const invoices = await callRoute("invoices", "GET", { cookie: staleCookie });
    assert.equal(invoices.status, 200);
    const employees = await callRoute("payroll/employees", "GET", { cookie: staleCookie });
    assert.equal(employees.status, 200);
  });

  it("corrects the role in /api/auth/me and in the cookie", async () => {
    const me = await callRoute("auth/me", "GET", { cookie: staleCookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.data.role, "owner");
    assert.equal(me.json.data.capabilities.canManageSensitiveData, true);
    const { verifySessionToken } = await import("../../src/lib/auth.js");
    const token = readSetCookie(me.headers).split("=").slice(1).join("=");
    assert.equal(verifySessionToken(decodeURIComponent(token)).role, "owner");
  });

  it("signs an affected owner in as owner", async () => {
    const login = await callRoute("auth/login", "POST", {
      body: { email: "owner@acme.test", password: acme.password },
    });
    assert.equal(login.status, 200, login.text);
    assert.equal(login.json.data.role, "owner");
    assert.notEqual(login.json.redirectTo, "/portal/payroll");
  });

  it("does not open anything for a real worker cookie", async () => {
    db.users.get(acme.workerId).app_metadata.role = "owner";
    assert.equal((await resolveCachedSessionRole(acme.sessions.worker)).role, "worker");
    const cookie = await sessionCookie(acme.sessions.worker);
    assert.equal((await callRoute("invoices", "GET", { cookie })).status, 403);
    const me = await callRoute("auth/me", "GET", { cookie });
    assert.equal(me.json.data.role, "worker");
  });

  it("stays closed when the login cannot be checked", async () => {
    db.failures.set("auth", "down");
    const blocked = await callRoute("invoices", "GET", { cookie: staleCookie });
    assert.equal(blocked.status, 503);
    assert.equal(blocked.json.data, undefined);
  });
});
