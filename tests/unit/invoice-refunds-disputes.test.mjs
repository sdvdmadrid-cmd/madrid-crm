import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { SESSION_COOKIE_NAME } from "../../src/lib/session-cookie.js";

import {
  INVOICE_ID,
  TENANT,
  addDispute,
  addPayment,
  addRefund,
  addReversal,
  chargeSession,
  completeSession,
  getInvoice,
  request,
  resetHarness,
  stripeError,
  webhookEvent,
} from "./helpers/invoice-payment-harness.mjs";

const { createInvoicePayToken } = await import("../../src/lib/invoice-public-access.js");
const { getPublicInvoiceView, startPublicInvoicePayment } = await import(
  "../../src/lib/invoice-public-payment.js"
);
const { processStripeWebhookEvent } = await import(
  "../../src/lib/stripe-webhook-processing.js"
);
const { INVOICE_RETURN_EVENT_TYPES, retryOwedDisputeRecoveries } = await import(
  "../../src/lib/invoice-returns-sync.js"
);
const refundRoute = await import("../../src/app/api/invoices/[id]/refunds/route.js");
const sendRoute = await import("../../src/app/api/invoices/[id]/send/route.js");
const invoiceRoute = await import("../../src/app/api/invoices/[id]/route.js");
const { computeInvoicePaymentState, invoiceBalance, serializeInvoiceRow } =
  await import("../../src/lib/invoice-payments.js");
const { summarizeInvoiceRevenue } = await import(
  "../../src/lib/invoice-revenue-summary.js"
);
const { summarizeInvoices } = await import("../../src/lib/project-pl-utils.js");

const token = createInvoicePayToken(INVOICE_ID);
const view = () => getPublicInvoiceView({ token });
const pay = () => startPublicInvoicePayment({ request: request("/"), token });
const params = { params: Promise.resolve({ id: INVOICE_ID }) };

let harness;
let attempt = 0;
beforeEach(() => {
  harness = resetHarness();
});

const newRequestId = () => `request-id-${String(++attempt).padStart(8, "0")}`;

/** Pays the open balance by card. With `deliver: false` the webhook is still missing. */
async function payByCard({ deliver = true } = {}) {
  await pay();
  const { session } = harness.created.at(-1);
  const event = completeSession(session.id);
  if (deliver) await deliverEvent(event);
  return {
    event,
    chargeId: chargeSession(session),
    payment: harness.tables.payments.find((row) => row.id === session.metadata.paymentId),
  };
}

async function deliverEvent(event) {
  const response = await processStripeWebhookEvent(event);
  return { status: response.status, ...(await response.json()) };
}

const deliverRefund = (refund, type = "refund.updated") =>
  deliverEvent(webhookEvent(type, refund));
const deliverDispute = (dispute, type = "charge.dispute.updated") =>
  deliverEvent(webhookEvent(type, dispute));

async function refund(payment, amount, fields = {}) {
  const response = await refundRoute.POST(
    request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentId: payment.id,
        amount,
        requestId: newRequestId(),
        expectedRemainingCents: 100_000,
        ...fields,
      }),
    }),
    params,
  );
  return { status: response.status, ...(await response.json()) };
}

function assertInvoice(expected) {
  const { status, paid_amount, balance_due } = getInvoice();
  assert.deepEqual({ status, paid: paid_amount, balance: balance_due }, expected);
}

describe("refund action", () => {
  it("shows what can be refunded and the card fee that is kept", async () => {
    const { payment } = await payByCard();
    const response = await refundRoute.GET(request("/"), params);
    const { data } = await response.json();
    assert.equal(data.payments.length, 1);
    assert.equal(data.payments[0].paymentId, payment.id);
    assert.equal(data.payments[0].remainingCents, 100_000);
    assert.equal(data.payments[0].cardFeeCents, 3680);
    assert.equal(data.payments[0].fromContractorBalance, true);
  });

  it("refunds in full, takes it from the contractor and keeps the card fee", async () => {
    const { payment, chargeId } = await payByCard();
    const result = await refund(payment, "1000.00");
    assert.equal(result.status, 200);
    assert.equal(result.data.refundedCents, 100_000);
    assert.equal(result.data.invoice.status, "Refunded");

    const { params: sent } = harness.refundCalls[0];
    assert.equal(sent.charge, chargeId);
    assert.equal(sent.reverse_transfer, true);
    assert.equal(sent.refund_application_fee, false);

    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
    const row = harness.tables.payments[0];
    assert.equal(row.amount, 1000);
    assert.equal(row.status, "paid");
    assert.equal(row.metadata.returns.refundedCents, 100_000);
    assert.equal(row.metadata.refundClaim, undefined);
    assert.equal(harness.tables.audit_logs[0].action, "invoice.refund");
    assert.equal(harness.emails.length, 0);
  });

  it("adds up several partial refunds and stops at what is left", async () => {
    const { payment } = await payByCard();
    assert.equal((await refund(payment, "250")).status, 200);
    assertInvoice({ status: "Partly refunded", paid: 750, balance: 0 });
    assert.equal(
      (await refund(payment, "100.50", { expectedRemainingCents: 75_000 })).status,
      200,
    );
    assertInvoice({ status: "Partly refunded", paid: 649.5, balance: 0 });

    const tooMuch = await refund(payment, "649.51", { expectedRemainingCents: 64_950 });
    assert.equal(tooMuch.status, 400);
    assert.equal(tooMuch.code, "exceeds_remaining");
    assert.equal(harness.refundCalls.length, 2);

    assert.equal(
      (await refund(payment, "649.50", { expectedRemainingCents: 64_950 })).status,
      200,
    );
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
    const again = await refund(payment, "1", { expectedRemainingCents: 0 });
    assert.equal(again.code, "nothing_left");
  });

  it("sends the same attempt only once, also when the first answer was lost", async () => {
    const { payment } = await payByCard();
    const requestId = newRequestId();
    harness.refundError = { after: stripeError("StripeConnectionError") };
    const first = await refund(payment, "300", { requestId });
    assert.equal(first.status, 502);
    assert.equal(first.code, "unconfirmed");

    const other = await refund(payment, "300");
    assert.equal(other.code, "in_progress");

    const retry = await refund(payment, "300", { requestId });
    assert.equal(retry.status, 200);
    assert.equal(harness.refunds.length, 1);
    assertInvoice({ status: "Partly refunded", paid: 700, balance: 0 });
  });

  it("lets only one of two simultaneous refunds through", async () => {
    const { payment } = await payByCard();
    const results = await Promise.all([refund(payment, "1000"), refund(payment, "1000")]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(harness.refunds.length, 1);
  });

  it("refuses when the amounts changed since the dialog opened", async () => {
    const { payment, chargeId } = await payByCard();
    addRefund(chargeId, 20_000);
    const result = await refund(payment, "500");
    assert.equal(result.code, "changed");
    assert.equal(harness.refundCalls.length, 0);
  });

  it("refunds nothing when the connected balance is too low, and can be tried again", async () => {
    const { payment } = await payByCard();
    harness.connectedBalance = 5_000;
    const result = await refund(payment, "1000");
    assert.equal(result.status, 409);
    assert.equal(result.code, "insufficient_balance");
    assert.match(result.error, /Nothing was refunded/);
    assertInvoice({ status: "Paid", paid: 1000, balance: 0 });

    harness.connectedBalance = 100_000;
    assert.equal((await refund(payment, "1000")).status, 200);
  });

  it("reports a refund Stripe refuses", async () => {
    const { payment } = await payByCard();
    harness.refundError = { before: stripeError("StripeInvalidRequestError", "other") };
    assert.equal((await refund(payment, "10")).code, "refund_failed");
    assertInvoice({ status: "Paid", paid: 1000, balance: 0 });
  });

  it("does not reverse a transfer that never happened", async () => {
    const { payment, chargeId } = await payByCard();
    harness.charges.get(chargeId).transfer = null;
    assert.equal((await refund(payment, "1000")).status, 200);
    assert.equal("reverse_transfer" in harness.refundCalls[0].params, false);
  });

  it("refuses invalid amounts and attempts without an id", async () => {
    const { payment } = await payByCard();
    for (const amount of ["", "0", "-5", "abc", "1.999", "1,000", null]) {
      assert.equal((await refund(payment, amount)).code, "invalid_amount", String(amount));
    }
    assert.equal((await refund(payment, "5", { requestId: "x" })).code, "invalid_request");
    assert.equal(harness.refundCalls.length, 0);
  });

  it("never touches manual or unpaid payments", async () => {
    const manual = addPayment({ amount: 400 });
    assert.equal((await refund(manual, "400")).status, 404);
    const pending = addPayment({ provider: "stripe", status: "pending" });
    assert.equal((await refund(pending, "400")).status, 404);
    const { data } = await (await refundRoute.GET(request("/"), params)).json();
    assert.deepEqual(data.payments, []);
  });

  it("is only for owners and admins of the same company", async () => {
    const { payment } = await payByCard();
    for (const role of ["worker", "viewer"]) {
      harness.context.role = role;
      assert.equal((await refund(payment, "10")).status, 403, role);
      assert.equal((await refundRoute.GET(request("/"), params)).status, 403, role);
    }
    harness.context.role = "admin";
    assert.equal((await refund(payment, "10")).status, 200);

    harness.context.role = "owner";
    harness.context.tenantDbId = "99999999-9999-4999-8999-999999999999";
    assert.ok([403, 404].includes((await refund(payment, "10")).status));
    assert.equal(harness.refundCalls.length, 1);
  });

  it("refuses requests from another site", async () => {
    const { payment } = await payByCard();
    const response = await refundRoute.POST(
      request("/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
          Cookie: `${SESSION_COOKIE_NAME}=signed-in`,
        },
        body: JSON.stringify({ paymentId: payment.id, amount: "10" }),
      }),
      params,
    );
    assert.equal(response.status, 403);
  });

  it("still reports success when the invoice update fails after the refund", async () => {
    const { payment } = await payByCard();
    let reads = 0;
    harness.beforeChargeRead = () => {
      reads += 1;
      throw stripeError("StripeConnectionError");
    };
    assert.equal((await refund(payment, "1000")).status, 200);
    assert.equal(reads, 1);
    harness.beforeChargeRead = null;
    await deliverRefund(harness.refunds[0]);
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
  });
});

describe("refund webhooks", () => {
  it("records a refund made in the Stripe Dashboard", async () => {
    const { chargeId } = await payByCard();
    addRefund(chargeId, 40_000);
    await deliverEvent(webhookEvent("charge.refunded", harness.charges.get(chargeId)));
    assertInvoice({ status: "Partly refunded", paid: 600, balance: 0 });
  });

  it("ends the same for repeated and out-of-order events", async () => {
    const { chargeId } = await payByCard();
    const first = addRefund(chargeId, 30_000);
    const early = webhookEvent("refund.created", first);
    const second = addRefund(chargeId, 70_000);
    await deliverRefund(second);
    await deliverEvent(early);
    await deliverEvent(early);
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
  });

  it("applies a refund that arrives before the payment is recorded", async () => {
    const { event, chargeId } = await payByCard({ deliver: false });
    const result = await deliverRefund(addRefund(chargeId, 100_000));
    assert.equal(result.success, true);
    assert.equal(harness.tables.payments[0].status, "pending");
    await deliverEvent(event);
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
  });

  it("keeps the right result when payment and refund are processed together", async () => {
    const { event, chargeId } = await payByCard({ deliver: false });
    const refundEvent = webhookEvent("charge.refunded", {
      ...harness.charges.get(chargeId),
    });
    addRefund(chargeId, 25_000);
    await Promise.all([
      deliverEvent(event),
      deliverEvent(refundEvent),
      deliverEvent(refundEvent),
    ]);
    assertInvoice({ status: "Partly refunded", paid: 750, balance: 0 });
  });

  it("does not let a slow reader overwrite a newer state", async () => {
    const { chargeId } = await payByCard();
    addRefund(chargeId, 10_000);
    let once = true;
    harness.beforeChargeRead = async () => {
      if (!once) return;
      once = false;
      addRefund(chargeId, 90_000);
      await deliverRefund(harness.refunds[1]);
    };
    await deliverRefund(harness.refunds[0]);
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
  });

  it("counts a failed refund as paid again and tells the owner once", async () => {
    const { chargeId } = await payByCard();
    const refunded = addRefund(chargeId, 100_000, { status: "pending" });
    await deliverRefund(refunded);
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });

    refunded.status = "failed";
    await deliverRefund(refunded, "refund.failed");
    await deliverRefund(refunded, "refund.failed");
    assertInvoice({ status: "Paid", paid: 1000, balance: 0 });
    assert.equal(harness.emails.length, 1);
    assert.match(harness.emails[0].subject, /Refund failed on invoice INV-1042/);
  });

  it("keeps a cancelled invoice cancelled", async () => {
    const { chargeId } = await payByCard();
    getInvoice().status = "Cancelled";
    await deliverRefund(addRefund(chargeId, 100_000));
    assertInvoice({ status: "Cancelled", paid: 0, balance: 0 });
    assert.equal((await view()).state, "cancelled");
  });

  it("ignores subscriptions, unknown charges and connected-account events", async () => {
    await payByCard();
    const before = structuredClone(harness.tables);
    const charge = { id: "ch_sub", object: "charge", amount: 4900, payment_intent: "pi_sub" };
    harness.charges.set("ch_sub", { ...charge, invoice: "in_1" });
    harness.charges.set("ch_other", { ...charge, id: "ch_other", invoice: null });
    const events = [
      webhookEvent("charge.refunded", { ...charge }),
      webhookEvent("charge.refunded", { ...charge, id: "ch_other" }),
      webhookEvent("charge.refunded", { ...charge, id: "ch_missing" }),
      webhookEvent("refund.updated", { id: "re_x", object: "refund", charge: null }),
      { ...webhookEvent("charge.refunded", { ...charge }), account: "acct_other" },
    ];
    for (const event of events) {
      const result = await deliverEvent(event);
      assert.equal(result.status, 200);
      assert.equal(result.ignored, true);
    }
    assert.deepEqual(harness.tables, before);
  });

  it("fails so the event is tried again when Stripe cannot be reached", async () => {
    const { chargeId } = await payByCard();
    const refunded = addRefund(chargeId, 100_000);
    harness.stripeDown = true;
    assert.equal((await deliverRefund(refunded)).status, 500);
    harness.stripeDown = false;
    assert.equal((await deliverRefund(refunded)).status, 200);
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
  });

  it("is switched on in the webhook endpoint", () => {
    const route = readFileSync(
      new URL("../../src/app/api/payments/webhooks/stripe/route.js", import.meta.url),
      "utf8",
    );
    assert.match(route, /\.\.\.INVOICE_RETURN_EVENT_TYPES/);
    for (const type of ["charge.refunded", "refund.failed", "charge.dispute.closed"]) {
      assert.ok(INVOICE_RETURN_EVENT_TYPES.has(type));
    }
  });
});

describe("disputes", () => {
  it("shows an open dispute with its deadline and tells the owner once", async () => {
    const { chargeId, payment } = await payByCard();
    const dispute = addDispute(chargeId);
    await deliverDispute(dispute, "charge.dispute.created");
    await deliverDispute(dispute, "charge.dispute.updated");

    assertInvoice({ status: "Disputed", paid: 1000, balance: 0 });
    assert.deepEqual(getInvoice().payments[0].openDispute, {
      amount: 1000,
      dueBy: new Date(1_800_000_000_000).toISOString(),
    });
    assert.equal(harness.emails.length, 1);
    const [email] = harness.emails;
    assert.deepEqual(email.to, ["owner-1@example.com"]);
    assert.match(email.text, /\$1,000\.00/);
    assert.match(email.text, /January 15, 2027/);
    assert.match(email.text, /did not make this payment/);

    assert.equal((await refund(payment, "10")).code, "disputed");
    assert.equal((await view()).state, "disputed");
  });

  it("goes back to normal after a win", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    await deliverDispute(dispute);
    dispute.status = "won";
    await deliverDispute(dispute, "charge.dispute.closed");
    assertInvoice({ status: "Paid", paid: 1000, balance: 0 });
    assert.equal((await view()).state, "paid");
    assert.match(harness.emails[1].text, /in your favor/);
  });

  it("stops counting a lost dispute as paid and does not bill the client again", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    await deliverDispute(dispute);
    dispute.status = "lost";
    await deliverDispute(dispute, "charge.dispute.closed");
    assertInvoice({ status: "Dispute lost", paid: 0, balance: 0 });
    const page = await view();
    assert.equal(page.state, "returned");
    assert.equal(page.amountReturned, 1000);
    assert.equal(harness.refundCalls.length, 0);
  });

  it("does not reopen a closed dispute when the opening event arrives last", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    const opened = webhookEvent("charge.dispute.created", dispute);
    dispute.status = "lost";
    await deliverDispute(dispute, "charge.dispute.closed");
    await deliverEvent(opened);
    assertInvoice({ status: "Dispute lost", paid: 0, balance: 0 });
    assert.equal(harness.emails.length, 1);
  });

  it("combines a partial refund with a lost dispute for the rest", async () => {
    const { chargeId } = await payByCard();
    addRefund(chargeId, 40_000);
    await deliverDispute(addDispute(chargeId, { amount: 60_000, status: "lost" }));
    assertInvoice({ status: "Dispute lost", paid: 0, balance: 0 });
    const state = computeInvoicePaymentState(getInvoice());
    assert.equal(state.refundedAmount, 400);
    assert.equal(state.disputeLostAmount, 600);
  });

  it("says that an inquiry has not taken any money", async () => {
    const { chargeId } = await payByCard();
    await deliverDispute(addDispute(chargeId, { status: "warning_needs_response" }));
    assert.match(harness.emails[0].text, /No money has been taken back/);
  });

  it("tries the notice again when email is down", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    harness.emailDown = true;
    assert.equal((await deliverDispute(dispute)).status, 500);
    assertInvoice({ status: "Disputed", paid: 1000, balance: 0 });
    harness.emailDown = false;
    assert.equal((await deliverDispute(dispute)).status, 200);
    assert.equal((await deliverDispute(dispute)).status, 200);
    assert.equal(harness.emails.length, 1);
  });
});

describe("taking a lost dispute back from the contractor", () => {
  const OPERATOR = "operator@fieldbase.example";
  const DAY = 24 * 60 * 60 * 1000;
  beforeEach(() => {
    process.env.SUPER_ADMIN_EMAIL = OPERATOR;
  });
  afterEach(() => {
    delete process.env.SUPER_ADMIN_EMAIL;
    mock.timers.reset();
  });

  const alerts = () => harness.emails.filter((email) => email.to.includes(OPERATOR));
  const ownerEmails = () => harness.emails.filter((email) => !email.to.includes(OPERATOR));
  const recovery = () => computeInvoicePaymentState(getInvoice()).disputeRecovery;
  const NOTHING = { taken: 0, owed: 0, review: 0, mistaken: 0 };

  async function lose(dispute) {
    dispute.status = "lost";
    return deliverDispute(dispute, "charge.dispute.closed");
  }

  it("takes nothing while open and the full amount once after a loss", async () => {
    const { chargeId, payment } = await payByCard();
    const dispute = addDispute(chargeId);
    await deliverDispute(dispute, "charge.dispute.created");
    await deliverDispute(dispute, "charge.dispute.funds_withdrawn");
    dispute.status = "under_review";
    await deliverDispute(dispute);
    assert.equal(harness.reversalCalls.length, 0);
    assert.deepEqual(recovery(), NOTHING);

    assert.equal((await lose(dispute)).status, 200);
    assert.equal(harness.reversalCalls.length, 1);
    const [{ params: sent, options }] = harness.reversalCalls;
    assert.equal(sent.amount, 100_000);
    assert.equal(sent.refund_application_fee, false);
    assert.deepEqual(sent.metadata, {
      disputeId: dispute.id,
      paymentId: payment.id,
      invoiceId: INVOICE_ID,
      tenantId: TENANT,
    });
    assert.equal(options.idempotencyKey, `dispute-recovery-${dispute.id}-1`);

    assertInvoice({ status: "Dispute lost", paid: 0, balance: 0 });
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
    assert.equal(
      serializeInvoiceRow(getInvoice()).payments[0].disputeRecovery.taken,
      1000,
    );
    assert.match(ownerEmails().at(-1).subject, /Dispute lost/);
    assert.match(ownerEmails().at(-1).text, /\$1,000\.00 was taken back from your Stripe/);
    assert.equal(alerts().length, 0);
    assert.equal(harness.tables.audit_logs.at(-1).action, "invoice.dispute_recovery");
  });

  it("takes it once when events repeat or arrive together", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId, { status: "lost" });
    const event = () => webhookEvent("charge.dispute.closed", dispute);
    await Promise.all([deliverEvent(event()), deliverEvent(event()), deliverEvent(event())]);
    await deliverEvent(event());
    await deliverDispute(dispute, "charge.dispute.funds_withdrawn");
    assert.equal(harness.reversals.length, 1);
    assert.equal(ownerEmails().length, 1);
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
  });

  it("does not take it again when Stripe's answer was lost", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    harness.reversalError = { after: stripeError("StripeConnectionError") };
    assert.equal((await lose(dispute)).status, 500);
    assert.equal(ownerEmails().length, 0);
    assert.equal((await lose(dispute)).status, 200);
    assert.equal(harness.reversals.length, 1);
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
    assert.equal(ownerEmails().length, 1);
  });

  it("takes nothing for a won dispute or a closed inquiry", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    await deliverDispute(dispute);
    dispute.status = "won";
    await deliverDispute(dispute, "charge.dispute.closed");
    await deliverDispute(addDispute(chargeId, { status: "warning_closed" }));
    assert.equal(harness.reversalCalls.length, 0);
    assert.equal(alerts().length, 0);
    assert.deepEqual(recovery(), NOTHING);
    assertInvoice({ status: "Paid", paid: 1000, balance: 0 });
  });

  it("reports money taken for a won dispute and sends nothing back", async () => {
    const { chargeId } = await payByCard();
    addReversal(chargeId, 100_000);
    const dispute = addDispute(chargeId, { status: "won" });
    await deliverDispute(dispute, "charge.dispute.closed");
    await deliverDispute(dispute, "charge.dispute.closed");
    assert.deepEqual(recovery(), { ...NOTHING, mistaken: 1000 });
    assert.equal(alerts().length, 1);
    assert.match(alerts()[0].subject, /not lost/);
    assert.match(ownerEmails()[0].text, /had already been taken/);
    assert.equal(harness.reversals.length, 1);
  });

  it("reports it when a lost dispute is won later", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    await lose(dispute);
    dispute.status = "won";
    await deliverDispute(dispute);
    assertInvoice({ status: "Paid", paid: 1000, balance: 0 });
    assert.deepEqual(recovery(), { ...NOTHING, mistaken: 1000 });
    assert.equal(alerts().length, 1);
  });

  it("records the full amount as owed when the balance is too low", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    harness.connectedBalance = 99_999;
    assert.equal((await lose(dispute)).status, 200);
    await lose(dispute);
    await lose(dispute);
    assert.equal(harness.reversalCalls.length, 0);
    assert.deepEqual(recovery(), { ...NOTHING, owed: 1000 });
    assertInvoice({ status: "Dispute lost", paid: 0, balance: 0 });
    assert.equal(alerts().length, 1);
    assert.match(alerts()[0].text, /Rivera Painting/);
    assert.match(alerts()[0].text, /INV-1042/);
    assert.equal(ownerEmails().length, 1);
    assert.match(ownerEmails()[0].text, /You owe FieldBase \$1,000\.00/);
    assert.equal((await view()).balanceDue, 0);
  });

  it("tries again once a day, takes it in full and says so", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { chargeId } = await payByCard();
    harness.connectedBalance = 0;
    await lose(addDispute(chargeId));
    harness.connectedBalance = 100_000;
    assert.deepEqual(await retryOwedDisputeRecoveries(), { scanned: 0, failed: 0 });
    assert.equal(harness.reversals.length, 0);

    mock.timers.tick(DAY);
    assert.deepEqual(await retryOwedDisputeRecoveries(), { scanned: 1, failed: 0 });
    assert.equal(harness.reversals[0].amount, 100_000);
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
    assert.match(ownerEmails().at(-1).subject, /settled/);
    mock.timers.tick(DAY);
    assert.deepEqual(await retryOwedDisputeRecoveries(), { scanned: 0, failed: 0 });
    assert.equal(harness.reversals.length, 1);
  });

  it("stops after 14 days, stays owed and alerts FieldBase again", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { chargeId } = await payByCard();
    harness.connectedBalance = 0;
    await lose(addDispute(chargeId));
    let tries = 0;
    for (let day = 0; day < 20; day += 1) {
      mock.timers.tick(DAY);
      tries += (await retryOwedDisputeRecoveries()).scanned;
      await retryOwedDisputeRecoveries();
    }
    assert.equal(tries, 14);
    assert.deepEqual(recovery(), { ...NOTHING, owed: 1000 });
    assert.equal(alerts().length, 2);
    assert.match(alerts()[1].text, /there will be no more/);
    assert.equal(ownerEmails().length, 1);
  });

  it("marks it settled when FieldBase reverses the transfer by hand", async () => {
    const { chargeId } = await payByCard();
    harness.connectedBalance = 0;
    await lose(addDispute(chargeId));
    addReversal(chargeId, 100_000);
    const [transfer] = harness.transfers.values();
    await deliverEvent(webhookEvent("transfer.reversed", transfer));
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
    assert.equal(harness.reversalCalls.length, 0);
  });

  it("is tried again by the webhook recovery cron, only with its secret", async () => {
    const { GET } = await import(
      "../../src/app/api/payments/webhooks/stripe/recover/route.js"
    );
    process.env.STRIPE_WEBHOOK_RECOVERY_CRON_SECRET = "unit-test-cron-secret";
    const call = (secret) =>
      GET(
        new Request("http://localhost/api/payments/webhooks/stripe/recover", {
          headers: { authorization: `Bearer ${secret}` },
        }),
      );
    try {
      mock.timers.enable({ apis: ["Date"], now: Date.now() });
      const { chargeId } = await payByCard();
      harness.connectedBalance = 0;
      await lose(addDispute(chargeId));
      harness.connectedBalance = 100_000;
      mock.timers.tick(DAY);
      assert.equal((await call("wrong")).status, 401);
      assert.equal(harness.reversals.length, 0);
      const answer = await (await call("unit-test-cron-secret")).json();
      assert.deepEqual(answer.disputeRecoveries, { scanned: 1, failed: 0 });
      assert.equal(harness.reversals.length, 1);
    } finally {
      delete process.env.STRIPE_WEBHOOK_RECOVERY_CRON_SECRET;
    }
  });

  it("records a refusal by Stripe as owed", async () => {
    const { chargeId } = await payByCard();
    harness.reversalError = { before: stripeError("StripePermissionError", "account_invalid") };
    assert.equal((await lose(addDispute(chargeId))).status, 200);
    assert.deepEqual(recovery(), { ...NOTHING, owed: 1000 });
    assert.doesNotMatch(ownerEmails()[0].text, /enough available money/);
    assert.equal(alerts().length, 1);
  });

  it("retries later, not every five minutes, when Stripe is down", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { chargeId } = await payByCard();
    harness.connectedBalance = 0;
    await lose(addDispute(chargeId));
    mock.timers.tick(DAY);
    harness.stripeDown = true;
    assert.deepEqual(await retryOwedDisputeRecoveries(), { scanned: 1, failed: 1 });
    harness.stripeDown = false;
    harness.connectedBalance = 100_000;
    assert.equal((await retryOwedDisputeRecoveries()).scanned, 0);
    mock.timers.tick(DAY / 24);
    assert.equal((await retryOwedDisputeRecoveries()).scanned, 1);
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
  });

  it("sends the settled notice later when email was down during the retry", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { chargeId } = await payByCard();
    harness.connectedBalance = 0;
    await lose(addDispute(chargeId));
    harness.connectedBalance = 100_000;
    mock.timers.tick(DAY);
    harness.emailDown = true;
    assert.equal((await retryOwedDisputeRecoveries()).failed, 1);
    harness.emailDown = false;
    mock.timers.tick(DAY / 24);
    assert.equal((await retryOwedDisputeRecoveries()).failed, 0);
    assert.match(ownerEmails().at(-1).subject, /settled/);
    mock.timers.tick(DAY);
    assert.equal((await retryOwedDisputeRecoveries()).scanned, 0);
    assert.equal(harness.reversals.length, 1);
  });

  it("keeps the daily tries when the first notice could not be sent for a day", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { chargeId } = await payByCard();
    harness.connectedBalance = 0;
    harness.emailDown = true;
    assert.equal((await lose(addDispute(chargeId))).status, 500);
    mock.timers.tick(DAY);
    assert.equal((await retryOwedDisputeRecoveries()).failed, 1);
    harness.emailDown = false;
    mock.timers.tick(DAY / 24);
    assert.equal((await retryOwedDisputeRecoveries()).failed, 0);
    harness.connectedBalance = 100_000;
    mock.timers.tick(DAY);
    await retryOwedDisputeRecoveries();
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
  });

  it("takes only the disputed rest after a partial refund", async () => {
    const { chargeId, payment } = await payByCard();
    await refund(payment, "400");
    await lose(addDispute(chargeId, { amount: 60_000 }));
    assert.deepEqual(
      harness.reversals.map((item) => item.amount),
      [40_000, 60_000],
    );
    assert.deepEqual(recovery(), { ...NOTHING, taken: 600 });
    assertInvoice({ status: "Dispute lost", paid: 0, balance: 0 });
  });

  it("asks for a check instead of taking a part when the transfer is used up", async () => {
    const { chargeId, payment } = await payByCard();
    await refund(payment, "1000");
    const dispute = addDispute(chargeId);
    await lose(dispute);
    await lose(dispute);
    assert.equal(harness.reversalCalls.length, 0);
    assert.deepEqual(recovery(), { ...NOTHING, review: 1000 });
    assert.equal(alerts().length, 1);
    assert.match(alerts()[0].subject, /needs a check/);
  });

  it("does not take it twice after a reversal by hand or by a Stripe workflow", async () => {
    const { chargeId } = await payByCard();
    const dispute = addDispute(chargeId);
    addReversal(chargeId, 30_000);
    await lose(dispute);
    assert.deepEqual(recovery(), { ...NOTHING, review: 1000 });
    addReversal(chargeId, 70_000);
    await lose(dispute);
    assert.deepEqual(recovery(), { ...NOTHING, taken: 1000 });
    assert.equal(harness.reversalCalls.length, 0);
  });

  it("takes only what the bank kept when a dispute is partly won", async () => {
    const { chargeId } = await payByCard();
    await deliverDispute(
      addDispute(chargeId, {
        status: "lost",
        balance_transactions: [
          { amount: -100_000, fee: 1500 },
          { amount: 25_000, fee: 0 },
        ],
      }),
    );
    assert.equal(harness.reversals[0].amount, 75_000);
    assertInvoice({ status: "Dispute lost", paid: 250, balance: 0 });
  });

  it("takes nothing when the contractor never received the money", async () => {
    const { chargeId } = await payByCard();
    harness.charges.get(chargeId).transfer = null;
    await lose(addDispute(chargeId));
    assert.equal(harness.reversalCalls.length, 0);
    assert.deepEqual(recovery(), NOTHING);
    assert.equal(alerts().length, 0);
  });

  it("does not touch another company", async () => {
    const { chargeId } = await payByCard();
    const other = "99999999-9999-4999-8999-999999999999";
    harness.tables.invoices.push({ ...getInvoice(), id: "other-invoice", tenant_id: other });
    harness.tables.profiles.push({ id: "other-owner", tenant_id: other, role: "owner" });
    const otherPayment = addPayment({
      tenant_id: other,
      contractor_id: other,
      invoice_id: "other-invoice",
      provider: "stripe",
      stripe_payment_intent_id: "pi_other",
    });
    const before = structuredClone([harness.tables.invoices[1], otherPayment]);
    await lose(addDispute(chargeId));
    assert.deepEqual([harness.tables.invoices[1], otherPayment], before);
    assert.equal(harness.reversals.length, 1);
    assert.equal(harness.reversals[0].metadata.tenantId, TENANT);
    for (const email of harness.emails) assert.deepEqual(email.to, ["owner-1@example.com"]);
  });

  it("does not show the client what the contractor owes", async () => {
    const { chargeId } = await payByCard();
    harness.connectedBalance = 0;
    await lose(addDispute(chargeId));
    assert.doesNotMatch(JSON.stringify(await view()), /recover|owed/i);
  });
});

describe("after money went back", () => {
  it("never asks the client to pay refunded money again", async () => {
    const { payment } = await payByCard();
    await refund(payment, "1000");
    const page = await view();
    assert.equal(page.state, "refunded");
    assert.equal(page.balanceDue, 0);
    assert.equal(page.amountReturned, 1000);
    const created = harness.created.length;
    assert.equal((await pay()).view.state, "refunded");
    assert.equal(harness.created.length, created);
  });

  it("keeps the part that was never paid payable", async () => {
    getInvoice().amount = 400;
    const { payment } = await payByCard();
    getInvoice().amount = 1000;
    await refund(payment, "400", { expectedRemainingCents: 40_000 });
    assertInvoice({ status: "Refunded", paid: 0, balance: 600 });
    const page = await view();
    assert.equal(page.state, "payable");
    assert.equal(page.balanceDue, 600);
    assert.equal(page.amountReturned, 400);
  });

  it("stays paid when only a double payment was returned", async () => {
    const { payment } = await payByCard();
    const manual = addPayment({ amount: 1000 });
    assert.equal(manual.status, "paid");
    await refund(payment, "1000");
    assertInvoice({ status: "Paid", paid: 1000, balance: 0 });
    assert.equal((await view()).state, "paid");
  });

  it("does not reset the status or ask for the full amount when emailed or edited", async () => {
    const { payment } = await payByCard();
    await refund(payment, "1000");
    const sent = await sendRoute.POST(
      request("/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: "client@example.com" }),
      }),
      params,
    );
    assert.equal(sent.status, 200);
    const email = harness.emails.at(-1);
    assert.doesNotMatch(email.text, /\/pay\//);
    assert.doesNotMatch(email.text, /(due|balance|total)[^\n]*1,?000/i);
    assert.equal(getInvoice().status, "Refunded");

    const edited = await invoiceRoute.PATCH(
      request("/", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: "Paint colour changed" }),
      }),
      params,
    );
    assert.equal(edited.status, 200);
    assertInvoice({ status: "Refunded", paid: 0, balance: 0 });
    assert.equal(serializeInvoiceRow(getInvoice()).refundedAmount, 1000);
  });

  it("only trusts a zero balance once a payment decided the status", () => {
    assert.equal(invoiceBalance({ amount: 500, balanceDue: 0, status: "Sent" }), 500);
    assert.equal(invoiceBalance({ amount: 500, balanceDue: 0, status: "Refunded" }), 0);
    assert.equal(invoiceBalance({ amount: 500, balanceDue: 200, status: "Partial" }), 200);
  });
});

describe("totals", () => {
  const row = (fields) => ({ amount: 1000, balance_due: 0, ...fields });
  const refunded = row({
    status: "Refunded",
    paid_amount: 0,
    stripe_last_payment_at: "2026-12-01",
    payments: [{ amount: 1000, refundedAmount: 1000 }],
  });
  const partly = row({
    status: "Partly refunded",
    paid_amount: 700,
    stripe_last_payment_at: "2026-12-01",
    payments: [{ amount: 1000, refundedAmount: 300 }],
  });
  const lost = row({
    status: "Dispute lost",
    paid_amount: 0,
    stripe_last_payment_at: "2026-12-01",
    payments: [{ amount: 1000, disputeLostAmount: 1000 }],
  });
  const paid = row({
    status: "Paid",
    paid_amount: 1000,
    stripe_last_payment_at: "2026-12-01",
    payments: [{ amount: 1000 }],
  });

  it("leaves returned money out of the invoice totals without calling it unpaid", () => {
    const summary = summarizeInvoiceRevenue([refunded, partly, lost, paid]);
    assert.equal(summary.totalPaid, 1700);
    assert.equal(summary.totalUnpaid, 0);
    assert.equal(summary.counts.paidCount, 1);
    assert.equal(summary.counts.unpaidCount, 0);
    assert.equal(summary.counts.returnedCount, 3);
  });

  it("leaves returned money out of job revenue", () => {
    const summary = summarizeInvoices([refunded, partly, lost, paid]);
    assert.equal(summary.paidTotal, 1700);
    assert.equal(summary.openTotal, 0);
    assert.equal(summary.paidInvoiceRevenue, 1700);

    const onlyRefunded = summarizeInvoices([refunded]);
    assert.equal(onlyRefunded.paidInvoiceCount, 1);
    assert.equal(onlyRefunded.paidInvoiceRevenue, 0);
  });
});
