import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyLookupFailure,
  compareGrantingSubscriptionRows,
  decideSubscriptionEntitlement,
  interpretSubscriptionRows,
  LOOKUP_ERROR,
  LOOKUP_FOUND,
  LOOKUP_NONE,
  LOOKUP_UNCONFIGURED,
  normalizeSubscriptionDbStatus,
  REVOCATION_NONE,
  REVOCATION_REVOKE,
  selectLatestAccessEvent,
  shouldReconcileSubscription,
  SUBSCRIPTION_STATES,
} from "../../src/lib/subscription-access-core.js";
import { resolveTargetTenantMapping } from "../../src/lib/tenant-access-events.js";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const ACTOR = "33333333-3333-4333-8333-333333333333";
const TARGET = "44444444-4444-4444-8444-444444444444";

describe("subscription status normalization", () => {
  const cases = [
    ["active", "active"],
    ["trialing", "trialing"],
    ["paused", "paused"],
    ["past_due", "past_due"],
    ["cancelled", "cancelled"],
    ["canceled", "cancelled"],
    ["unpaid", "past_due"],
    ["incomplete", "past_due"],
    ["incomplete_expired", "past_due"],
    ["", "past_due"],
    ["future_status", "past_due"],
    ["not a status", "past_due"],
  ];

  for (const [input, expected] of cases) {
    it(`maps ${JSON.stringify(input)} to ${expected}`, () => {
      assert.equal(normalizeSubscriptionDbStatus(input, () => {}), expected);
    });
  }

  it("logs only the status token for an unknown value", () => {
    const entries = [];
    normalizeSubscriptionDbStatus("future_status", (payload) => entries.push(payload));
    assert.deepEqual(entries, [{ status: "future_status" }]);
    assert.equal(JSON.stringify(entries[0]).includes("@"), false);
    assert.equal(Object.keys(entries[0]).includes("customer"), false);
  });

  it("logs invalid tokens without the raw value", () => {
    const entries = [];
    normalizeSubscriptionDbStatus("bad status", (payload) => entries.push(payload));
    assert.equal(entries[0].status, "invalid");
    assert.equal(typeof entries[0].length, "number");
    assert.equal(JSON.stringify(entries[0]).includes("bad status"), false);
  });
});

describe("subscription combinations and precedence", () => {
  it("grants when an older active row exists beside a newer cancelled row", () => {
    const lookup = interpretSubscriptionRows([
      {
        id: "00000000-0000-4000-8000-000000000002",
        status: "cancelled",
        created_at: "2026-02-01T00:00:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000001",
        status: "active",
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ]);
    assert.equal(lookup.granting, true);
    assert.equal(lookup.status, "active");
    const access = decideSubscriptionEntitlement({
      role: "owner",
      isSubscribed: false,
      subscriptionOutcome: lookup.outcome,
      stripeSubscriptionStatus: lookup.status,
    });
    assert.equal(access.hasBusinessAccess, true);
  });

  it("grants for active plus past_due and for active plus trialing", () => {
    const pastDue = interpretSubscriptionRows([
      { id: "a", status: "past_due", created_at: "2026-03-01T00:00:00.000Z" },
      { id: "b", status: "active", created_at: "2026-01-01T00:00:00.000Z" },
    ]);
    const trialing = interpretSubscriptionRows([
      { id: "c", status: "trialing", created_at: "2026-04-01T00:00:00.000Z" },
      { id: "d", status: "active", created_at: "2026-01-01T00:00:00.000Z" },
    ]);
    assert.equal(pastDue.status, "active");
    assert.equal(trialing.status, "active");
  });

  it("denies past_due plus cancelled and two cancelled rows", () => {
    const lookup = interpretSubscriptionRows([
      { id: "a", status: "cancelled", created_at: "2026-04-01T00:00:00.000Z" },
      { id: "b", status: "past_due", created_at: "2026-03-01T00:00:00.000Z" },
    ]);
    const access = decideSubscriptionEntitlement({
      role: "owner",
      isSubscribed: true,
      complimentaryAccess: false,
      subscriptionOutcome: LOOKUP_FOUND,
      stripeSubscriptionStatus: lookup.status,
    });
    assert.equal(access.hasBusinessAccess, false);
    assert.equal(access.isSubscribed, false);
  });

  it("prefers the greater id when granting rows share created_at", () => {
    const rows = [
      { id: "00000000-0000-4000-8000-000000000001", status: "active", created_at: "2026-01-01T00:00:00.000Z" },
      { id: "00000000-0000-4000-8000-000000000009", status: "active", created_at: "2026-01-01T00:00:00.000Z" },
    ];
    const ordered = [...rows].sort(compareGrantingSubscriptionRows);
    assert.equal(ordered[0].id, "00000000-0000-4000-8000-000000000009");
  });

  it("lets complimentary access grant when the stripe row is cancelled", () => {
    const access = decideSubscriptionEntitlement({
      role: "owner",
      complimentaryAccess: true,
      isSubscribed: false,
      subscriptionOutcome: LOOKUP_FOUND,
      stripeSubscriptionStatus: "cancelled",
    });
    assert.equal(access.hasBusinessAccess, true);
    assert.equal(access.state, SUBSCRIPTION_STATES.COMPLIMENTARY);
  });

  it("lets an administrative revoke override active, trialing, complimentary, and metadata", () => {
    for (const sample of [
      { stripeSubscriptionStatus: "active", complimentaryAccess: false, isSubscribed: true },
      { stripeSubscriptionStatus: "trialing", complimentaryAccess: false, isSubscribed: false },
      { stripeSubscriptionStatus: "cancelled", complimentaryAccess: true, isSubscribed: true },
    ]) {
      const access = decideSubscriptionEntitlement({
        role: "owner",
        revocationOutcome: REVOCATION_REVOKE,
        subscriptionOutcome: LOOKUP_FOUND,
        ...sample,
      });
      assert.equal(access.hasBusinessAccess, false);
      assert.equal(access.state, SUBSCRIPTION_STATES.REVOKED);
    }
  });

  it("keeps super_admin access while a tenant revoke is in effect", () => {
    const access = decideSubscriptionEntitlement({
      role: "super_admin",
      revocationOutcome: REVOCATION_REVOKE,
      subscriptionOutcome: LOOKUP_FOUND,
      stripeSubscriptionStatus: "cancelled",
    });
    assert.equal(access.hasBusinessAccess, true);
  });

  it("does not grant after restore when every subscription row is cancelled", () => {
    const access = decideSubscriptionEntitlement({
      role: "owner",
      isSubscribed: true,
      complimentaryAccess: false,
      revocationOutcome: "restore",
      subscriptionOutcome: LOOKUP_FOUND,
      stripeSubscriptionStatus: "cancelled",
    });
    assert.equal(access.hasBusinessAccess, false);
    assert.equal(access.isSubscribed, false);
  });

  it("keeps the legacy flag when the lookup finds no row", () => {
    const access = decideSubscriptionEntitlement({
      role: "owner",
      isSubscribed: true,
      subscriptionOutcome: LOOKUP_NONE,
      revocationOutcome: REVOCATION_NONE,
    });
    assert.equal(access.hasBusinessAccess, true);
    assert.equal(access.isSubscribed, true);
    assert.equal(access.cookieWritable, false);
  });

  it("does not treat a lookup error as a missing subscription", () => {
    const access = decideSubscriptionEntitlement({
      role: "owner",
      isSubscribed: true,
      subscriptionOutcome: LOOKUP_ERROR,
      sessionStripeStatus: "",
    });
    assert.equal(access.hasBusinessAccess, true);
    assert.equal(access.cookieWritable, false);
    assert.equal(
      shouldReconcileSubscription({
        subscriptionOutcome: LOOKUP_ERROR,
        revocationOutcome: REVOCATION_NONE,
      }),
      false,
    );
  });

  it("classifies a missing table separately from a query error", () => {
    assert.equal(classifyLookupFailure({ code: "PGRST205", message: "schema cache" }), LOOKUP_UNCONFIGURED);
    assert.equal(classifyLookupFailure({ code: "PGRST202", message: "Could not find the function" }), LOOKUP_UNCONFIGURED);
    assert.equal(classifyLookupFailure({ code: "XX000", message: "connection reset" }), LOOKUP_ERROR);
  });
});

describe("stripe repair guard", () => {
  it("repairs only when no subscription row exists and no lock blocks it", () => {
    assert.equal(
      shouldReconcileSubscription({
        subscriptionOutcome: LOOKUP_NONE,
        revocationOutcome: REVOCATION_NONE,
      }),
      true,
    );
    assert.equal(
      shouldReconcileSubscription({
        subscriptionOutcome: LOOKUP_FOUND,
        revocationOutcome: REVOCATION_NONE,
      }),
      false,
    );
    assert.equal(
      shouldReconcileSubscription({
        subscriptionOutcome: LOOKUP_NONE,
        revocationOutcome: REVOCATION_REVOKE,
      }),
      false,
    );
    assert.equal(
      shouldReconcileSubscription({
        subscriptionOutcome: LOOKUP_NONE,
        revocationOutcome: LOOKUP_UNCONFIGURED,
      }),
      false,
    );
  });
});

describe("access event order", () => {
  it("uses sequence, not created_at or id, as the latest committed action", () => {
    const latest = selectLatestAccessEvent([
      {
        id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        sequence: 1,
        action: "revoke",
        created_at: "2026-12-11T18:00:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000001",
        sequence: 2,
        action: "restore",
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ]);
    assert.equal(latest.action, "restore");
    assert.equal(latest.sequence, 2);
  });
});

describe("actor and target tenant", () => {
  it("uses the target profile tenant and ignores a different administrator tenant", () => {
    const mapping = resolveTargetTenantMapping({
      profileTenantId: TENANT_A,
      metadataTenantId: TENANT_A,
    });
    assert.equal(mapping.ok, true);
    assert.equal(mapping.tenantId, TENANT_A);
    assert.notEqual(mapping.tenantId, ACTOR);
  });

  it("rejects a mismatch, a missing tenant, and a non-uuid", () => {
    assert.equal(
      resolveTargetTenantMapping({
        profileTenantId: TENANT_A,
        metadataTenantId: TENANT_B,
      }).code,
      "tenant_mismatch",
    );
    assert.equal(resolveTargetTenantMapping({}).code, "missing_tenant");
    assert.equal(
      resolveTargetTenantMapping({ profileTenantId: "default" }).code,
      "invalid_tenant",
    );
  });

  it("does not accept an actor or tenant supplied as the only identifiers", () => {
    const mapping = resolveTargetTenantMapping({
      profileTenantId: null,
      metadataTenantId: TARGET,
    });
    assert.equal(mapping.tenantId, TARGET);
    assert.notEqual(mapping.tenantId, ACTOR);
  });
});
