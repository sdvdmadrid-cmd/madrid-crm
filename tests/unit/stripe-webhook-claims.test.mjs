import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

describe("Phase B webhook durability source guards", () => {
  it("claims before acknowledging Stripe delivery", () => {
    const route = read("src/app/api/payments/webhooks/stripe/route.js");
    assert.match(route, /claimStripeWebhookEvent\(event\)/);
    assert.match(route, /already_completed/);
    assert.match(route, /WEBHOOK_BUSY/);
    assert.match(route, /holderKey/);
  });

  it("does not mark invoices Paid before payment summary sync", () => {
    const src = read("src/lib/stripe-webhook-processing.js");
    assert.match(src, /Invoice status comes only from syncInvoicePaymentSummary/);
    assert.doesNotMatch(
      src,
      /status:\s*"Paid"[\s\S]{0,80}syncInvoicePaymentSummary/,
    );
    assert.match(src, /claimStripeWebhookEvent/);
    assert.match(src, /completeStripeWebhookEvent/);
    assert.match(src, /failStripeWebhookEvent/);
    assert.match(src, /p_payload/);
    assert.match(src, /listRecoverableStripeWebhookEvents/);
    assert.match(src, /recoverPendingStripeWebhookEvents/);
  });

  it("keeps checkout payment rows after Stripe session create succeeds", () => {
    const src = read("src/lib/stripe-payments.js");
    assert.match(src, /stripeSessionCreated/);
    assert.match(src, /if \(!stripeSessionCreated\)/);
    assert.match(src, /keeping payment row/);
  });

  it("Inngest worker throws on failed webhook Response so retries run", () => {
    const src = read("src/app/api/inngest/[...route]/route.js");
    assert.match(src, /holderKey/);
    assert.match(src, /response\.status >= 500/);
    assert.match(src, /throw new Error/);
  });

  it("recovery dispatcher is cron-authenticated and independent of Stripe delivery", () => {
    const route = read("src/app/api/payments/webhooks/stripe/recover/route.js");
    assert.match(route, /isCronAuthorized/);
    assert.match(route, /STRIPE_WEBHOOK_RECOVERY_CRON_SECRET/);
    assert.match(route, /recoverPendingStripeWebhookEvents/);
    assert.doesNotMatch(route, /stripe\.webhooks\.constructEvent/);
    assert.doesNotMatch(route, /verifyStripeWebhookPayload/);
  });

  it("recovery migration persists payload and lists reclaimable claims", () => {
    const sql = read(
      "supabase/migrations/20261211200000_stripe_webhook_durable_recovery.sql",
    );
    assert.match(sql, /add column if not exists payload jsonb/);
    assert.match(sql, /add column if not exists last_error text/);
    assert.match(sql, /list_recoverable_stripe_webhook_events/);
    assert.match(sql, /security definer/i);
    assert.match(sql, /set search_path = public/);
    assert.match(sql, /grant execute[\s\S]*service_role/i);
    assert.match(sql, /revoke all[\s\S]*anon, authenticated/i);
    assert.match(sql, /Never reopen a completed business operation/);
  });
});
