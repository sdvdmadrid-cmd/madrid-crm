import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

describe("Stripe webhook recovery orchestration guards", () => {
  it("recovery path reclaims then processes stored payload with holderKey", () => {
    const src = read("src/lib/stripe-webhook-processing.js");
    assert.match(src, /export async function recoverPendingStripeWebhookEvents/);
    assert.match(src, /listRecoverableStripeWebhookEvents/);
    assert.match(src, /missing_payload/);
    assert.match(src, /stored_payload_required_for_recovery/);
    assert.match(src, /processEvent\(payload, \{ holderKey: claim\.holderKey \}\)/);
    assert.match(src, /already_completed/);
    assert.match(src, /status: "busy"/);
  });

  it("webhook route still claims before 200 and recovery route does not verify Stripe signatures", () => {
    const webhook = read("src/app/api/payments/webhooks/stripe/route.js");
    const recover = read("src/app/api/payments/webhooks/stripe/recover/route.js");
    assert.match(webhook, /Claim before acknowledging delivery/);
    assert.match(webhook, /claimStripeWebhookEvent\(event\)/);
    assert.match(recover, /without requiring another Stripe delivery/);
    assert.match(recover, /isCronAuthorized/);
    assert.doesNotMatch(recover, /stripe-signature/i);
  });

  it("vercel cron registers recovery dispatcher every 5 minutes", () => {
    const vercel = read("vercel.json");
    assert.match(vercel, /\/api\/payments\/webhooks\/stripe\/recover/);
    assert.match(vercel, /\*\/5 \* \* \* \*/);
  });
});
