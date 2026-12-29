import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

describe("multi-subscription route safety", () => {
  it("create and checkout use findGrantingSubscription instead of bare maybeSingle", () => {
    const create = read("src/app/api/subscriptions/create/route.js");
    const checkout = read("src/app/api/subscriptions/checkout/route.js");
    assert.match(create, /findGrantingSubscription/);
    assert.match(checkout, /findGrantingSubscription/);
    assert.doesNotMatch(
      create,
      /\.in\("status",\s*\["trialing",\s*"active"\]\)\s*\.maybeSingle\(\)/,
    );
    assert.doesNotMatch(
      checkout,
      /\.in\("status",\s*\["trialing",\s*"active"\]\)\s*\.maybeSingle\(\)/,
    );
  });

  it("cancel and portal prefer structured helpers with limit-safe selection", () => {
    const cancel = read("src/app/api/subscriptions/cancel/route.js");
    const portal = read("src/app/api/subscriptions/portal/route.js");
    assert.match(cancel, /findCancelableSubscription/);
    assert.match(portal, /findPortalSubscription/);
  });

  it("display lookup prefers a granting row over newest-cancelled", () => {
    const queries = read("src/lib/contractor-subscription-queries.js");
    const payments = read("src/lib/stripe-payments.js");
    assert.match(queries, /findDisplaySubscription/);
    assert.match(queries, /GRANTING_SUBSCRIPTION_STATUSES/);
    assert.match(queries, /\.limit\(1\)/);
    assert.match(payments, /findDisplaySubscription/);
  });
});
