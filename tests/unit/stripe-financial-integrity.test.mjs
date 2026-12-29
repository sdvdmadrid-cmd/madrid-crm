import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  decideStripeStatusTransition,
  normalizePaymentStatus,
} from "../../src/lib/stripe-financial-integrity-core.js";

const root = process.cwd();

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

describe("Stripe financial integrity transition rules", () => {
  it("normalizes completed to paid", () => {
    assert.equal(normalizePaymentStatus("completed"), "paid");
    assert.equal(normalizePaymentStatus("PAID"), "paid");
  });

  it("applies first fence, rejects older events, and keeps paid sticky", () => {
    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "pending",
        nextStatus: "paid",
        storedEventCreated: null,
        incomingEventCreated: 100,
      }).decision,
      "apply",
    );

    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "paid",
        nextStatus: "failed",
        storedEventCreated: 200,
        incomingEventCreated: 100,
      }).decision,
      "stale",
    );

    const sticky = decideStripeStatusTransition({
      currentStatus: "paid",
      nextStatus: "failed",
      storedEventCreated: 200,
      incomingEventCreated: 300,
    });
    assert.equal(sticky.decision, "rejected");
    assert.equal(sticky.reason, "paid_sticky");

    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "paid",
        nextStatus: "refunded",
        storedEventCreated: 200,
        incomingEventCreated: 300,
      }).decision,
      "apply",
    );

    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "processing",
        nextStatus: "paid",
        storedEventCreated: 200,
        incomingEventCreated: 200,
      }).decision,
      "rejected",
    );

    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "paid",
        nextStatus: "paid",
        storedEventCreated: 200,
        incomingEventCreated: 200,
      }).decision,
      "idempotent",
    );

    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "failed",
        nextStatus: "paid",
        storedEventCreated: 200,
        incomingEventCreated: 250,
        domain: "bill_payment",
      }).decision,
      "apply",
    );

    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "cancelled",
        nextStatus: "active",
        storedEventCreated: 200,
        incomingEventCreated: 250,
        domain: "subscription",
      }).decision,
      "apply",
    );

    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "active",
        nextStatus: "cancelled",
        storedEventCreated: 300,
        incomingEventCreated: 250,
        domain: "subscription",
      }).decision,
      "stale",
    );
  });

  it("wires webhook writers through fenced apply RPCs", () => {
    const processing = read("src/lib/stripe-webhook-processing.js");
    assert.match(processing, /applyPaymentStatusFromStripe/);
    assert.match(processing, /applyBillPaymentStatusFromStripe/);
    assert.match(processing, /applySubscriptionStatusFromStripe/);
    assert.match(processing, /stripeEventFence/);
    assert.match(processing, /missing Stripe event fence/);
  });

  it("migration defines fencing columns, unique intent index, and service_role RPCs", () => {
    const sql = read(
      "supabase/migrations/20261211210000_stripe_financial_integrity_fencing.sql",
    );
    assert.match(sql, /stripe_event_created/);
    assert.match(sql, /payments_stripe_payment_intent_id_uidx/);
    assert.match(sql, /apply_payment_status_from_stripe/);
    assert.match(sql, /apply_bill_payment_status_from_stripe/);
    assert.match(sql, /apply_subscription_status_from_stripe/);
    assert.match(sql, /paid_sticky/);
    assert.match(sql, /same_second_status_change/);
    assert.match(sql, /grant execute[\s\S]*service_role/i);
    assert.match(sql, /revoke all[\s\S]*anon, authenticated/i);
  });
});

void pathToFileURL;
