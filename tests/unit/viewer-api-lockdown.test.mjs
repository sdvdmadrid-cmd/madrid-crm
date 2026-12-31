import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { callRoute, db, sessionCookie } from "../helpers/route-harness.mjs";
import { seedCompany } from "../helpers/seed-company.mjs";

const CLOSED_TO_VIEWERS = [
  "GET appointments/[id]",
  "GET company-profile",
  "GET dashboard-metrics",
  "DELETE dashboard-metrics",
  "GET dashboard/financial",
  "GET email/campaigns",
  "GET email/campaigns/[id]",
  "GET equipment",
  "GET estimate-requests",
  "GET estimates/[id]",
  "GET estimates/[id]/pdf",
  "GET estimates/[id]/revisions",
  "GET estimates/lookup",
  "GET expenses/bills",
  "GET invoices/[id]",
  "GET invoices/[id]/pdf",
  "GET invoices/summary",
  "GET jobs/[id]",
  "GET jobs/[id]/daily-reports",
  "GET jobs/[id]/expenses",
  "GET jobs/[id]/files",
  "GET jobs/[id]/financial",
  "GET jobs/[id]/pdf",
  "GET jobs/[id]/pl",
  "GET jobs/[id]/pl-summary",
  "GET lead-inbox",
  "PATCH lead-inbox/leads/[id]",
  "GET subscriptions/current",
  "GET subscriptions/invoices",
  "GET vendors",
  "GET vendors/[id]",
];

describe("viewer API access", () => {
  let acme;
  let viewer;
  let owner;

  before(async () => {
    db.reset();
    acme = await seedCompany(db);
    viewer = await sessionCookie(acme.sessions.viewer);
    owner = await sessionCookie(acme.sessions.owner);
  });

  const paramsFor = (name) => acme.params[name.split("/")[0]] || {};

  for (const entry of CLOSED_TO_VIEWERS) {
    it(`refuses a viewer: ${entry}`, async () => {
      const [method, name] = entry.split(" ");
      const result = await callRoute(name, method, {
        cookie: viewer,
        params: paramsFor(name),
        body: { status: "contacted" },
      });
      assert.equal(result.status, 403, `${entry} -> ${result.status} ${result.text.slice(0, 200)}`);
    });
  }

  it("still answers the owner on the same job and invoice", async () => {
    for (const name of ["jobs/[id]", "jobs/[id]/files", "invoices/[id]", "company-profile"]) {
      const result = await callRoute(name, "GET", { cookie: owner, params: paramsFor(name) });
      assert.equal(result.status, 200, `${name} -> ${result.status} ${result.text.slice(0, 200)}`);
    }
  });
});
