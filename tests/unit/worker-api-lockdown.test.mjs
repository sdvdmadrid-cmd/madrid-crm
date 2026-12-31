import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import {
  callRoute,
  db,
  findMoneyKeys,
  listRoutes,
  loadRoute,
  sessionCookie,
} from "../helpers/route-harness.mjs";
import { seedCompany } from "../helpers/seed-company.mjs";

const { WORKER_API_ALLOWLIST } = await import("../../src/lib/worker-api-access.js");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const GUARD = /getAuthenticatedTenantContext|requirePrivateTenantApi/;

/**
 * Routes that do not use the shared worker gate, with what protects each one instead.
 * A new route that is missing from this list fails the test below: use
 * getAuthenticatedTenantContext, or add it here with the reason.
 */
const OTHER_PROTECTION = {
  "sign-in, sign-out and own session": [
    "auth/dev-login", "auth/forgot-password", "auth/login", "auth/logout", "auth/me",
    "auth/register", "auth/resend-verification", "auth/reset-password", "auth/sync",
    "auth/update-password", "auth/verify-email",
  ],
  "platform operator only": [
    "admin/bill-payments/operations", "admin/bill-payments/platform-fee/retry",
    "admin/bill-payments/platform-fees", "admin/bill-payments/remittance/update",
    "admin/payment-cards",
  ],
  "requireBillPaymentsAccess": [
    "bill-payments", "bill-payments/analytics", "bill-payments/bills", "bill-payments/bills/[id]",
    "bill-payments/bills/[id]/autopay", "bill-payments/export", "bill-payments/history",
    "bill-payments/pay", "bill-payments/payment-methods", "bill-payments/payment-methods/[id]",
    "bill-payments/payment-methods/plaid/exchange", "bill-payments/payment-methods/plaid/link-token",
    "bill-payments/payment-methods/setup-intent", "bill-payments/payment-methods/sync",
    "bill-payments/payment-methods/usage", "bill-payments/providers", "bill-payments/remittance/[id]",
  ],
  "requireInvoicePaymentAccess": [
    "invoices/[id]/checkout", "invoices/[id]/pay-link", "invoices/[id]/payments",
    "invoices/[id]/refunds",
  ],
  "re-exports a guarded route": [
    "supabase/clients", "supabase/clients/[id]", "supabase/clients/conversion",
  ],
  "secret, signature or customer link": [
    "bill-payments/autopay/process", "bill-payments/platform-fee/process",
    "bill-payments/remittance/process", "connect-ai", "email/inbound", "email/webhooks/events",
    "estimates/[id]/public", "estimates/[id]/public/pdf", "estimates/[id]/respond",
    "inngest/[...route]", "payments/webhooks/stripe", "payments/webhooks/stripe/recover",
    "payroll/shift-review/process",
    "public/invoices/[token]", "public/invoices/[token]/checkout", "public/jobs/progress/[token]",
    "public/quotes/[token]", "public/quotes/[token]/approval", "public/quotes/[token]/requests",
    "website-builder/qr-upload",
  ],
  "public information": [
    "deploy-features", "health", "public/bill-payments/pricing", "site/[slug]/contact",
    "site/[slug]/lead-form-config", "site/[slug]/reviews", "site/[slug]/win-on-site/packages",
    "site/[slug]/win-on-site/weather-slots",
  ],
};

const routes = listRoutes();
const source = (route) => readFileSync(route.file, "utf8");

describe("worker API access", () => {
  let acme;
  let cookies;

  before(async () => {
    db.reset();
    acme = await seedCompany(db);
    cookies = {};
    for (const [role, session] of Object.entries(acme.sessions)) {
      cookies[role] = await sessionCookie(session);
    }
  });

  const paramsFor = (name) => acme.params[name.split("/")[0]] || {};

  it("keeps the allowlist to the clock and the legal notice", () => {
    assert.deepEqual([...WORKER_API_ALLOWLIST], [
      "GET /api/portal/payroll/time",
      "POST /api/portal/payroll/time",
      "GET /api/legal/status",
      "GET /api/legal/version",
      "POST /api/legal/accept",
    ]);
  });

  it("knows how every route without the shared gate is protected", () => {
    const listed = Object.values(OTHER_PROTECTION).flat().sort();
    const actual = routes.filter((route) => !GUARD.test(source(route))).map((route) => route.name).sort();
    assert.deepEqual(actual, listed);
  });

  it("refuses workers on every method of every other route", async () => {
    const problems = [];
    let calls = 0;
    const invoicePaymentRoutes = new Set(OTHER_PROTECTION.requireInvoicePaymentAccess);
    const billRoutes = new Set(OTHER_PROTECTION.requireBillPaymentsAccess);
    const adminRoutes = new Set(OTHER_PROTECTION["platform operator only"]);
    const aliases = new Set(OTHER_PROTECTION["re-exports a guarded route"]);

    for (const route of routes) {
      const guarded =
        GUARD.test(source(route)) ||
        invoicePaymentRoutes.has(route.name) ||
        billRoutes.has(route.name) ||
        adminRoutes.has(route.name) ||
        aliases.has(route.name);
      if (!guarded) continue;
      const handlers = await loadRoute(route.name);
      for (const method of METHODS) {
        if (typeof handlers[method] !== "function") continue;
        const path = `/api/${route.name}`;
        if (WORKER_API_ALLOWLIST.includes(`${method} ${path}`)) continue;
        calls += 1;
        const result = await callRoute(route.name, method, {
          cookie: cookies.worker,
          params: paramsFor(route.name),
        });
        const money = findMoneyKeys(result.json);
        if (result.status < 400 || result.status >= 500 || money.length) {
          problems.push(`${method} ${path} -> ${result.status} ${money.join(",")}`);
        }
      }
    }
    assert.ok(calls > 200, `only ${calls} handlers were called`);
    assert.deepEqual(problems, []);
  });

  it("changes nothing in the database while refusing", async () => {
    const snapshot = JSON.stringify(db.tables.jobs) + JSON.stringify(db.tables.payroll_employees);
    await callRoute("jobs/[id]", "DELETE", { cookie: cookies.worker, params: paramsFor("jobs") });
    await callRoute("jobs/[id]", "PATCH", {
      cookie: cookies.worker,
      params: paramsFor("jobs"),
      body: { title: "changed" },
    });
    await callRoute("portal/payroll", "PATCH", {
      cookie: cookies.worker,
      body: { addressStreet: "changed", directDeposit: { routingNumber: "1", accountNumber: "2" } },
    });
    assert.equal(JSON.stringify(db.tables.jobs) + JSON.stringify(db.tables.payroll_employees), snapshot);
  });

  const MONEY_ROUTES = [
    "jobs", "jobs/[id]", "estimates", "estimates/[id]", "invoices", "invoices/[id]", "clients",
    "payroll/employees", "payroll/employees/[id]", "payroll/runs", "payroll/settings",
    "payroll/time-entries",
  ];
  for (const name of MONEY_ROUTES) {
    it(`${name}: owner and admin read it, worker and signed-out do not`, async () => {
      const call = (cookie) => callRoute(name, "GET", { cookie, params: paramsFor(name) });
      for (const role of ["owner", "admin"]) {
        const allowed = await call(cookies[role]);
        assert.equal(allowed.status, 200, `${role}: ${allowed.text.slice(0, 200)}`);
      }
      const worker = await call(cookies.worker);
      assert.equal(worker.status, 403);
      assert.equal(worker.json.code, "WORKER_PORTAL_ONLY");
      assert.equal((await call("")).status, 401);
    });
  }

  it("keeps the full record for an owner or admin who is also an employee", async () => {
    db.tables.payroll_employees.push({
      ...db.tables.payroll_employees[0],
      id: "eeeeeeee-0000-4000-8000-00000000000a",
      user_id: acme.adminId,
    });
    const portal = await callRoute("portal/payroll", "GET", { cookie: cookies.admin });
    assert.equal(portal.status, 200);
    assert.ok(portal.json.data.profile.hourlyRate > 0);
    const time = await callRoute("portal/payroll/time", "GET", { cookie: cookies.admin });
    assert.equal(time.status, 200);
    assert.ok(time.json.data.employeeId);
  });

  it("gives a worker-profile login with a viewer role no company data", async () => {
    const solo = "dddddddd-0000-4000-8000-00000000000b";
    await db.client.auth.admin.createUser({
      id: solo, email: "solo@test", password: "x", email_confirm: true, app_metadata: { role: "viewer" },
    });
    db.tables.profiles.push({ id: solo, tenant_id: solo, role: "worker" });
    const cookie = await sessionCookie({
      ...acme.sessions.worker, userId: solo, tenantId: solo, tenantDbId: solo,
    });
    for (const name of MONEY_ROUTES) {
      assert.equal((await callRoute(name, "GET", { cookie, params: paramsFor(name) })).status, 403, name);
    }
    assert.equal((await callRoute("portal/payroll/time", "GET", { cookie })).status, 404);
  });

  it("sends workers away from the server-loaded pages before loading data", () => {
    for (const page of ["jobs", "estimates", "invoices", "clients"]) {
      const text = readFileSync(`src/app/${page}/page.js`, "utf8");
      const redirectAt = text.indexOf("redirect(WORKER_PORTAL_HOME)");
      assert.ok(redirectAt > 0, page);
      assert.ok(redirectAt < text.indexOf("try {"), page);
      assert.match(text, /resolveCachedSessionRole\(session\)/);
    }
  });
});
