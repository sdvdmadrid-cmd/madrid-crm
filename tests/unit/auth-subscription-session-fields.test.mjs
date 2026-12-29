import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  decideSubscriptionEntitlement,
  SUBSCRIPTION_STATES,
} from "../../src/lib/subscription-access-core.js";

const root = process.cwd();

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

/**
 * Same field mapping the /api/auth/me bootstrap path must use after the lookup object change.
 */
function bootstrapSubscriptionFields(subscriptionLookup, revocationLookup) {
  return {
    stripeSubscriptionStatus: subscriptionLookup.status || "",
    subscriptionOutcome: subscriptionLookup.outcome,
    revocationOutcome: revocationLookup.outcome,
  };
}

/**
 * Same field mapping login/sync use after a successful Stripe repair.
 */
function repairedSubscriptionFields(ensured, priorFields) {
  return {
    stripeSubscriptionStatus: ensured.stripeSubscriptionStatus || "",
    subscriptionOutcome: "found",
    revocationOutcome: priorFields.revocationOutcome || "none",
  };
}

function sessionFromFields(fields, extras = {}) {
  return decideSubscriptionEntitlement({
    role: "owner",
    isSubscribed: extras.isSubscribed === true,
    complimentaryAccess: extras.complimentaryAccess === true,
    trialEndDate: extras.trialEndDate || null,
    ...fields,
  });
}

describe("auth/me bootstrap subscription fields", () => {
  it("builds an active paid session from a structured lookup, not a lookup object", () => {
    const lookup = {
      outcome: "found",
      status: "active",
      granting: true,
      rowId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    };
    const fields = bootstrapSubscriptionFields(lookup, { outcome: "none", event: null });
    const session = sessionFromFields(fields, { isSubscribed: false });

    assert.equal(fields.stripeSubscriptionStatus, "active");
    assert.equal(typeof fields.stripeSubscriptionStatus, "string");
    assert.equal(fields.subscriptionOutcome, "found");
    assert.equal(session.hasBusinessAccess, true);
    assert.equal(session.isSubscribed, true);
    assert.equal(session.stripeSubscriptionStatus, "active");
    assert.equal(session.state, SUBSCRIPTION_STATES.ACTIVE);
  });

  it("keeps an administrative revoke effective on the bootstrap path", () => {
    const lookup = {
      outcome: "found",
      status: "active",
      granting: true,
      rowId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    };
    const fields = bootstrapSubscriptionFields(lookup, {
      outcome: "revoke",
      event: { action: "revoke" },
    });
    const session = sessionFromFields(fields, {
      isSubscribed: true,
      complimentaryAccess: true,
    });

    assert.equal(fields.revocationOutcome, "revoke");
    assert.equal(session.hasBusinessAccess, false);
    assert.equal(session.isSubscribed, false);
    assert.equal(session.state, SUBSCRIPTION_STATES.REVOKED);
  });

  it("does not treat a raw lookup object as an active status string", () => {
    const lookup = {
      outcome: "found",
      status: "active",
      granting: true,
      rowId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    };
    const broken = sessionFromFields({
      stripeSubscriptionStatus: lookup,
      subscriptionOutcome: "found",
      revocationOutcome: "none",
    });
    assert.equal(broken.hasBusinessAccess, false);

    const fixed = sessionFromFields(
      bootstrapSubscriptionFields(lookup, { outcome: "none", event: null }),
    );
    assert.equal(fixed.hasBusinessAccess, true);
    assert.equal(fixed.stripeSubscriptionStatus, "active");
  });
});

describe("login and sync repair session rebuild", () => {
  it("preserves found outcome and status string when rebuilding after Stripe repair", () => {
    const prior = {
      stripeSubscriptionStatus: "",
      subscriptionOutcome: "none",
      revocationOutcome: "none",
    };
    const ensured = { stripeSubscriptionStatus: "trialing", reconciled: true };
    const fields = repairedSubscriptionFields(ensured, prior);
    const session = sessionFromFields(fields);

    assert.equal(fields.stripeSubscriptionStatus, "trialing");
    assert.equal(typeof fields.stripeSubscriptionStatus, "string");
    assert.equal(fields.subscriptionOutcome, "found");
    assert.equal(fields.revocationOutcome, "none");
    assert.equal(session.hasBusinessAccess, true);
    assert.equal(session.state, SUBSCRIPTION_STATES.STRIPE_TRIALING);
  });

  it("does not restore access when prior hydrate reported an administrative revoke", () => {
    const prior = {
      stripeSubscriptionStatus: "cancelled",
      subscriptionOutcome: "found",
      revocationOutcome: "revoke",
    };
    const ensured = { stripeSubscriptionStatus: "active", reconciled: true };
    const fields = repairedSubscriptionFields(ensured, prior);
    const session = sessionFromFields(fields, { isSubscribed: true });

    assert.equal(fields.revocationOutcome, "revoke");
    assert.equal(fields.subscriptionOutcome, "found");
    assert.equal(session.hasBusinessAccess, false);
    assert.equal(session.state, SUBSCRIPTION_STATES.REVOKED);
  });
});

describe("auth route source guards for structured lookup fields", () => {
  it("auth/me bootstrap uses lookup.status and revocation outcome before the cookie", () => {
    const src = read("src/app/api/auth/me/route.js");
    assert.match(src, /subscriptionLookup\.status\s*\|\|\s*""/);
    assert.match(src, /subscriptionOutcome:\s*subscriptionLookup\.outcome/);
    assert.match(src, /revocationOutcome:\s*revocationLookup\.outcome/);
    assert.match(src, /fetchTenantAccessRevocation\(bootstrapTenantId\)/);
    assert.doesNotMatch(
      src,
      /buildAppSessionFromSupabaseUser\(\s*user,\s*null,\s*profile,\s*\{\s*stripeSubscriptionStatus,\s*\}\)/,
    );
  });

  it("login and sync repair rebuilds pass subscriptionOutcome and revocationOutcome", () => {
    const login = read("src/app/api/auth/login/route.js");
    const sync = read("src/app/api/auth/sync/route.js");
    for (const src of [login, sync]) {
      assert.match(src, /subscriptionOutcome:\s*"found"/);
      assert.match(src, /revocationOutcome:\s*subscriptionFields\.revocationOutcome/);
      assert.doesNotMatch(
        src,
        /\{\s*stripeSubscriptionStatus:\s*ensured\.stripeSubscriptionStatus\s*\}/,
      );
    }
  });
});
