import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  ACCOUNT,
  CLIENT_ID,
  INVOICE_ID,
  TENANT,
  addPayment,
  completeSession,
  getInvoice,
  request,
  resetHarness,
  webhookEvent,
} from "./helpers/invoice-payment-harness.mjs";

const { createInvoicePayToken } = await import("../../src/lib/invoice-public-access.js");
const { getPublicInvoiceView, startPublicInvoicePayment } = await import(
  "../../src/lib/invoice-public-payment.js"
);
const { createStripeCheckoutSessionForInvoice } = await import(
  "../../src/lib/stripe-payments.js"
);
const { processStripeWebhookEvent } = await import(
  "../../src/lib/stripe-webhook-processing.js"
);
const viewRoute = await import("../../src/app/api/public/invoices/[token]/route.js");
const checkoutRoute = await import(
  "../../src/app/api/public/invoices/[token]/checkout/route.js"
);
const sendRoute = await import("../../src/app/api/invoices/[id]/send/route.js");
const pdfRoute = await import("../../src/app/api/invoices/[id]/pdf/route.js");
const payLinkRoute = await import("../../src/app/api/invoices/[id]/pay-link/route.js");
const invoiceRoute = await import("../../src/app/api/invoices/[id]/route.js");
const paymentsRoute = await import("../../src/app/api/invoices/[id]/payments/route.js");
const { aiSendInvoice } = await import(
  "../../src/lib/workspace-agent/tools/platform-ops.js"
);

const token = createInvoicePayToken(INVOICE_ID);
const view = (options) => getPublicInvoiceView({ token, ...options });
const pay = () => startPublicInvoicePayment({ request: request("/"), token });
const invoiceParams = { params: Promise.resolve({ id: INVOICE_ID }) };
const jsonRequest = (method, body) =>
  request("/", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

let harness;
beforeEach(() => {
  harness = resetHarness();
});

describe("public page states", () => {
  it("shows a payable invoice in the contractor's document language", async () => {
    assert.deepEqual(await view(), {
      state: "payable",
      companyName: "Rivera Painting",
      logoUrl: "",
      language: "es",
      invoiceNumber: "INV-1042",
      invoiceTotal: 1000,
      amountPaid: 0,
      balanceDue: 1000,
    });
  });

  it("shows what is left on a partly paid invoice", async () => {
    addPayment({ amount: 400 });
    const result = await view();
    assert.equal(result.state, "partially_paid");
    assert.equal(result.amountPaid, 400);
    assert.equal(result.balanceDue, 600);
  });

  it("shows a paid invoice, also when only the invoice row knows about the payment", async () => {
    addPayment({ amount: 1000 });
    assert.equal((await view()).state, "paid");

    resetHarness({ invoice: { payments: [{ amount: 1000, method: "check" }] } });
    assert.equal((await view()).state, "paid");
  });

  it("covers cancelled, void, zero, tiny, deleted, invalid and expired", async () => {
    for (const status of ["Cancelled", "Void"]) {
      resetHarness({ invoice: { status } });
      assert.equal((await view()).state, "cancelled");
    }
    resetHarness({ invoice: { amount: 0 } });
    assert.equal((await view()).state, "nothing_due");
    resetHarness({ invoice: { amount: 0.4 } });
    assert.equal((await view()).state, "too_small");

    harness = resetHarness();
    harness.tables.invoices = [];
    assert.deepEqual(await view(), { state: "not_found" });
    assert.deepEqual(await view({ token: "nope" }), { state: "invalid" });
    const old = createInvoicePayToken(INVOICE_ID, { ttlSeconds: -1 });
    assert.deepEqual(await view({ token: old }), { state: "expired" });
  });

  it("is unavailable until Connect setup is finished", async () => {
    resetHarness({ company: { stripe_connect_payouts_enabled: false } });
    assert.equal((await view()).state, "unavailable");
    const result = await pay();
    assert.equal(result.view.state, "unavailable");
    assert.equal(harness.created.length, 0);
  });

  it("never offers payment for a state that is not payable", async () => {
    for (const invoice of [{ status: "Cancelled" }, { amount: 0 }, { paid_amount: 1000 }]) {
      harness = resetHarness({ invoice });
      assert.equal((await pay()).checkoutUrl, undefined);
      assert.equal(harness.created.length, 0);
    }
  });

  it("exposes no ids or client data", async () => {
    const response = await viewRoute.GET(request(`/api/public/invoices/${token}`), {
      params: Promise.resolve({ token }),
    });
    const text = await response.text();
    for (const secret of [INVOICE_ID, TENANT, CLIENT_ID, ACCOUNT, "Dana", "dana", "Secret", "312555"]) {
      assert.equal(text.includes(secret), false, secret);
    }
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  });
});

describe("starting a payment", () => {
  it("charges the current balance and returns the client to the pay page", async () => {
    const { checkoutUrl } = await pay();
    assert.match(checkoutUrl, /^https:\/\/checkout\.stripe\.com\//);

    const { params } = harness.created[0];
    assert.equal(params.line_items[0].price_data.unit_amount, 100_000);
    assert.equal(params.payment_intent_data.application_fee_amount, 3680);
    assert.equal(params.payment_intent_data.transfer_data.destination, ACCOUNT);
    assert.equal(params.success_url, `http://localhost:3000/pay/${token}?returned=1`);
    assert.equal(params.cancel_url, `http://localhost:3000/pay/${token}`);
    assert.equal(params.success_url.includes("/invoices"), false);

    const minutes = (params.expires_at - Date.now() / 1000) / 60;
    assert.ok(minutes > 58 && minutes <= 60);
  });

  it("adds no surcharge line and shows no client details on the Stripe page", async () => {
    await pay();
    const { params } = harness.created[0];
    assert.equal(params.line_items.length, 1);
    assert.equal(params.customer_email, undefined);
    assert.equal(params.line_items[0].price_data.product_data.description, "Invoice INV-1042");
  });

  it("uses the balance of today, not the one in the email", async () => {
    addPayment({ amount: 250 });
    await pay();
    assert.equal(harness.created[0].session.amount_total, 75_000);
    assert.equal(
      harness.created[0].params.payment_intent_data.application_fee_amount,
      2205 + 563,
    );
  });

  it("ignores an amount sent by the browser", async () => {
    const response = await checkoutRoute.POST(jsonRequest("POST", { amount: 1 }), {
      params: Promise.resolve({ token }),
    });
    assert.equal(response.status, 200);
    assert.equal(harness.created[0].session.amount_total, 100_000);
  });

  it("reuses an open session that still matches", async () => {
    const first = await pay();
    const second = await pay();
    assert.equal(second.checkoutUrl, first.checkoutUrl);
    assert.equal(harness.created.length, 1);
  });

  it("replaces and closes a session when the balance changed", async () => {
    await pay();
    addPayment({ amount: 400 });
    await pay();
    assert.deepEqual(harness.expired, ["cs_1"]);
    assert.equal(harness.created[1].session.amount_total, 60_000);
  });

  it("replaces a session that is about to expire or has the wrong fee or account", async () => {
    const changes = [
      (session) => {
        session.expires_at = Math.floor(Date.now() / 1000) + 60;
      },
      (session) => {
        session.metadata.applicationFeeCents = "750";
      },
      (session) => {
        session.metadata.stripeConnectAccountId = "acct_old";
      },
    ];
    for (const change of changes) {
      harness = resetHarness();
      await pay();
      change(harness.sessions.get("cs_1"));
      await pay();
      assert.deepEqual(harness.expired, ["cs_1"]);
      assert.equal(harness.created.length, 2);
    }
  });

  it("closes the contractor's older 24-hour session before opening a new one", async () => {
    await createStripeCheckoutSessionForInvoice({
      request: request("/"),
      invoice: getInvoice(),
      source: "invoice_email",
    });
    await pay();
    assert.deepEqual(harness.expired, ["cs_1"]);
  });

  it("leaves one payable session after a double click", async () => {
    const results = await Promise.all([pay(), pay()]);
    const open = [...harness.sessions.values()].filter((s) => s.status === "open");
    assert.equal(open.length, 1);
    assert.ok(results.some((result) => result.checkoutUrl === open[0].url));
  });

  it("refuses a second payment while the first one is being confirmed", async () => {
    await pay();
    completeSession("cs_1");
    assert.equal((await view()).state, "confirming");
    const result = await pay();
    assert.equal(result.view.state, "confirming");
    assert.equal(harness.created.length, 1);
  });

  it("closes the new session when an older one is paid at the same moment", async () => {
    await createStripeCheckoutSessionForInvoice({
      request: request("/"),
      invoice: getInvoice(),
    });
    harness.sessions.get("cs_1").status = "expired";
    harness.beforeCreate = () => completeSession("cs_1");
    const result = await pay();
    assert.equal(result.view.state, "confirming");
    assert.equal(harness.sessions.get("cs_2").status, "expired");
  });

  it("fails closed when Stripe cannot say whether a session was paid", async () => {
    await pay();
    harness.stripeDown = true;
    await assert.rejects(pay());
    assert.equal((await view({ returnedFromCheckout: true })).state, "confirming");
    assert.equal((await view()).state, "payable");

    const response = await checkoutRoute.POST(jsonRequest("POST", {}), {
      params: Promise.resolve({ token }),
    });
    assert.equal(response.status, 503);
    assert.equal((await response.text()).includes("connection failed"), false);
  });

  it("works on the platform account without a fee when Connect is off", async () => {
    harness = resetHarness({ connect: false });
    const first = await pay();
    assert.equal(harness.created[0].params.payment_intent_data.application_fee_amount, undefined);
    assert.equal((await pay()).checkoutUrl, first.checkoutUrl);
  });
});

describe("webhook stays the source of truth", () => {
  it("records the full amount the client paid, not the net", async () => {
    await pay();
    assert.equal((await view({ returnedFromCheckout: true })).state, "payable");

    const event = completeSession("cs_1");
    assert.equal(getInvoice().status, "Sent");
    const response = await processStripeWebhookEvent(event);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).paidAmount, 1000);

    assert.equal(harness.tables.payments[0].amount, 1000);
    assert.equal(getInvoice().paid_amount, 1000);
    assert.equal(getInvoice().balance_due, 0);
    assert.equal(getInvoice().status, "Paid");
    assert.equal((await view()).state, "paid");
  });

  it("closes other open sessions once one is paid", async () => {
    const open = () =>
      createStripeCheckoutSessionForInvoice({
        request: request("/"),
        invoice: getInvoice(),
      });
    await open();
    await open();
    await processStripeWebhookEvent(completeSession("cs_1"));
    assert.equal(harness.sessions.get("cs_2").status, "expired");
  });

  it("an expired checkout does not change the invoice status", async () => {
    for (const status of ["Cancelled", "Draft", "Viewed"]) {
      harness = resetHarness();
      await pay();
      getInvoice().status = status;
      const session = harness.sessions.get("cs_1");
      session.status = "expired";
      await processStripeWebhookEvent(webhookEvent("checkout.session.expired", session));
      assert.equal(harness.tables.payments[0].status, "expired");
      assert.equal(getInvoice().status, status);
    }
  });

  it("a late payment on a cancelled invoice is recorded without reopening it", async () => {
    await pay();
    getInvoice().status = "Cancelled";
    await processStripeWebhookEvent(completeSession("cs_1"));
    assert.equal(getInvoice().status, "Cancelled");
    assert.equal(getInvoice().paid_amount, 1000);
  });
});

describe("contractor side", () => {
  const PAY_LINK = /http:\/\/localhost:3000\/pay\/[A-Za-z0-9_-]{66}/;

  it("emails and saves the durable link without creating a Stripe session", async () => {
    const response = await sendRoute.POST(jsonRequest("POST", {}), invoiceParams);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.match(data.checkoutUrl, PAY_LINK);
    assert.equal(data.paymentInstructions.includesCardLink, true);
    assert.match(harness.emails[0].html, PAY_LINK);
    assert.match(harness.emails[0].text, PAY_LINK);
    assert.equal(harness.emails[0].html.includes("checkout.stripe.com"), false);
    assert.match(getInvoice().last_checkout_url, PAY_LINK);
    assert.equal(harness.created.length, 0);
  });

  it("sends the email without a card link when Connect is not ready", async () => {
    harness = resetHarness({ company: { stripe_connect_charges_enabled: false } });
    const response = await sendRoute.POST(jsonRequest("POST", {}), invoiceParams);
    assert.equal(response.status, 200);
    assert.equal(harness.emails[0].html.includes("/pay/"), false);
  });

  it("puts the durable link in the AI assistant's invoice email", async () => {
    const result = await aiSendInvoice(TENANT, "user-1", "owner", { invoiceId: INVOICE_ID });
    assert.equal(result.ok, true);
    assert.equal(result.invoice.includesPayLink, true);
    const [{ html, text }] = harness.emails;
    assert.match(text, PAY_LINK);
    const url = text.match(PAY_LINK)[0];
    assert.ok(html.includes(`<a href="${url}">${url}</a>`));
    assert.equal(getInvoice().last_checkout_url, url);
    // Tool results go to the AI provider, so the link itself stays out.
    assert.equal(JSON.stringify(result).includes("/pay/"), false);
    assert.equal(harness.created.length, 0);

    const token = url.split("/pay/")[1];
    assert.equal((await view({ token })).state, "payable");
  });

  it("sends the AI invoice email without a link when card payment is not possible", async () => {
    for (const setup of [
      { company: { stripe_connect_charges_enabled: false } },
      { invoice: { status: "Cancelled" } },
      { invoice: { paid_amount: 1000, balance_due: 0 } },
    ]) {
      harness = resetHarness(setup);
      const result = await aiSendInvoice(TENANT, "user-1", "owner", { invoiceId: INVOICE_ID });
      assert.equal(result.ok, true);
      assert.equal(result.invoice.includesPayLink, false);
      assert.equal(harness.emails[0].text.includes("Pay by card"), false);
      assert.equal(harness.emails[0].html.includes("<a "), false);
    }
  });

  it("puts the durable link in the PDF, never a saved Stripe URL", async () => {
    getInvoice().last_checkout_url = "https://checkout.stripe.com/c/pay/old";
    const response = await pdfRoute.GET(request("/"), invoiceParams);
    assert.equal(response.status, 200);
    const pdf = Buffer.from(await response.arrayBuffer()).toString("latin1");
    assert.match(pdf, PAY_LINK);
    assert.equal(pdf.includes("checkout.stripe.com"), false);
  });

  it("gives texts and sharing the durable link, or a clear reason", async () => {
    const ok = await payLinkRoute.GET(request("/"), invoiceParams);
    assert.match((await ok.json()).data.url, PAY_LINK);
    assert.equal(harness.created.length, 0);

    resetHarness({ invoice: { status: "Cancelled" } });
    const refused = await payLinkRoute.GET(request("/"), invoiceParams);
    assert.equal(refused.status, 409);
    assert.equal((await refused.json()).code, "cancelled");
  });

  it("keeps the in-app checkout, and saves the durable link instead of Stripe's", async () => {
    const result = await createStripeCheckoutSessionForInvoice({
      request: request("/"),
      invoice: getInvoice(),
      amount: 1000,
    });
    assert.match(result.checkoutUrl, /checkout\.stripe\.com/);
    const { params } = harness.created[0];
    assert.match(params.success_url, /\/invoices\?payment=success/);
    assert.equal(params.customer_email, "dana.private@example.com");
    assert.equal(params.expires_at, undefined);
    assert.match(getInvoice().last_checkout_url, PAY_LINK);
  });

  it("closes open checkouts on cancel, a lower total, a manual payment and delete", async () => {
    const actions = [
      () => invoiceRoute.PATCH(jsonRequest("PATCH", { status: "Cancelled" }), invoiceParams),
      () => invoiceRoute.PATCH(jsonRequest("PATCH", { amount: 700 }), invoiceParams),
      () =>
        paymentsRoute.POST(
          jsonRequest("POST", {
            amount: 300,
            method: "check",
            reference: "1001",
            date: "2026-12-30",
          }),
          invoiceParams,
        ),
      () => invoiceRoute.DELETE(request("/", { method: "DELETE" }), invoiceParams),
    ];
    for (const action of actions) {
      harness = resetHarness();
      await pay();
      const response = await action();
      assert.equal(response.status, 200, action.toString());
      assert.deepEqual(harness.expired, ["cs_1"], action.toString());
    }
  });

  it("leaves an open checkout alone when an edit does not lower the balance", async () => {
    await pay();
    await invoiceRoute.PATCH(jsonRequest("PATCH", { notes: "Thanks" }), invoiceParams);
    assert.deepEqual(harness.expired, []);
  });
});
