import "server-only";
import { expireStaleInvoiceCheckouts } from "@/lib/invoice-checkout-sessions";
import { nextRetryAt, settleDisputeRecoveries } from "@/lib/invoice-dispute-recovery";
import {
  metadataOf,
  paymentsTable,
  readPayment,
  selectOne,
  updatePaymentMetadata,
} from "@/lib/invoice-payment-metadata";
import {
  describeStripeReturns,
  disputeOutcome,
  isOpenDispute,
  readDisputeRecoveries,
  readStoredReturns,
} from "@/lib/invoice-payment-returns";
import { sendInvoiceReturnNotice } from "@/lib/invoice-return-notices";
import {
  getStripeServerClient,
  syncInvoicePaymentSummary,
} from "@/lib/stripe-payments";
import { supabaseAdmin } from "@/lib/supabase-admin";

const INVOICES = "invoices";
/** When a retry could not finish, look at the payment again after this time. */
const POSTPONE_MS = 60 * 60 * 1000;

/** Every event only says "look at this charge again"; its contents are not used. */
export const INVOICE_RETURN_EVENT_TYPES = new Set([
  "charge.refunded",
  "charge.refund.updated",
  "refund.created",
  "refund.updated",
  "refund.failed",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
  "charge.dispute.funds_withdrawn",
  "charge.dispute.funds_reinstated",
  "transfer.reversed",
]);

const idOf = (value) => String((typeof value === "string" ? value : value?.id) || "");

const isPaid = (row) =>
  ["paid", "completed"].includes(String(row?.status || "").toLowerCase());

/**
 * The payment row exists before Stripe Checkout opens, but it learns its payment
 * intent only when the checkout webhook arrives. Until then the checkout session
 * leads back to it.
 */
async function findPaymentForIntent(stripe, paymentIntentId) {
  const known = await selectOne(
    paymentsTable().select("*").eq("stripe_payment_intent_id", paymentIntentId),
  );
  if (known) return known;

  const sessions = await stripe.checkout.sessions.list({
    payment_intent: paymentIntentId,
    limit: 1,
  });
  const session = sessions.data[0];
  const { paymentId, invoiceId, tenantId } = session?.metadata || {};
  if (!paymentId || !invoiceId || !tenantId) return null;

  const row = await readPayment(paymentId);
  const matches =
    row &&
    String(row.invoice_id) === String(invoiceId) &&
    String(row.contractor_id) === String(tenantId) &&
    (!row.stripe_session_id || row.stripe_session_id === session.id);
  return matches ? row : null;
}

export async function loadStripeReturns(stripe, charge) {
  const [refunds, disputes] = await Promise.all([
    stripe.refunds.list({ charge: charge.id, limit: 100 }),
    stripe.disputes.list({ charge: charge.id, limit: 100 }),
  ]);
  return {
    refunds: refunds.data,
    returns: describeStripeReturns({
      charge,
      refunds: refunds.data,
      disputes: disputes.data,
    }),
  };
}

function disputeNotices(dispute, recovery) {
  if (isOpenDispute(dispute)) {
    return [{ key: `${dispute.id}:opened`, kind: "opened", dispute }];
  }
  const outcome = disputeOutcome(dispute.status);
  const notices = [{ key: `${dispute.id}:${outcome}`, kind: "closed", dispute, recovery }];
  const add = (kind) =>
    notices.push({ key: `${dispute.id}:${kind}`, kind, dispute, recovery });

  if (outcome !== "lost") {
    if (recovery?.status === "taken") add("taken_by_mistake");
    return notices;
  }
  if (recovery?.status === "taken" && recovery.wasOwed) add("recovered");
  if (recovery?.status === "review") add("review");
  if (recovery?.status === "owed") {
    add("owed");
    if (!recovery.nextAttemptAt) add("owed_final");
  }
  return notices;
}

function dueNotices(row) {
  const { disputes, failedRefunds } = readStoredReturns(row);
  const recoveries = readDisputeRecoveries(row);
  return [
    ...disputes.flatMap((dispute) => disputeNotices(dispute, recoveries[dispute.id])),
    ...failedRefunds.map((refund) => ({
      key: `${refund.id}:failed`,
      kind: "refund_failed",
      refund,
    })),
  ];
}

/** Marks the notices as sent before sending, so two webhooks do not both send them. */
async function claimNotices(paymentId) {
  let notices = [];
  await updatePaymentMetadata(paymentId, (row) => {
    const sent = metadataOf(row).returnNotices || [];
    notices = dueNotices(row).filter((notice) => !sent.includes(notice.key));
    if (notices.length === 0) return null;
    return {
      ...metadataOf(row),
      returnNotices: [...sent, ...notices.map((notice) => notice.key)],
    };
  });
  return notices;
}

/** Returns true when at least one notice could not be sent and should be retried. */
async function sendNotices({ paymentId, invoice }) {
  const failed = [];
  for (const notice of await claimNotices(paymentId)) {
    try {
      await sendInvoiceReturnNotice({ invoice, notice });
    } catch (error) {
      console.error("[invoice-returns] notice failed", {
        paymentId,
        notice: notice.key,
        error: error?.message,
      });
      failed.push(notice.key);
    }
  }
  if (failed.length === 0) return false;
  await updatePaymentMetadata(paymentId, (row) => ({
    ...metadataOf(row),
    returnNotices: (metadataOf(row).returnNotices || []).filter(
      (key) => !failed.includes(key),
    ),
  }));
  return true;
}

/**
 * Copy the refund and dispute state of one charge from Stripe to our ledger.
 * Safe to run any number of times and in any order.
 *
 * @param {{ stripe: object, chargeId: string, paymentId: string }} input
 */
export async function syncReturnsForPayment({ stripe, chargeId, paymentId }) {
  let charge;
  // Stripe is read after the row, so a slower run cannot overwrite a newer state.
  const synced = await updatePaymentMetadata(paymentId, async (row) => {
    charge = await stripe.charges.retrieve(chargeId);
    const { returns } = await loadStripeReturns(stripe, charge);
    const unchanged =
      JSON.stringify(readStoredReturns(row)) === JSON.stringify(returns);
    return unchanged ? null : { ...metadataOf(row), returns };
  });
  if (!synced) return { found: false };
  const payment = await settleDisputeRecoveries({ stripe, charge, payment: synced });

  const invoice = await selectOne(
    supabaseAdmin
      .from(INVOICES)
      .select("*")
      .eq("id", payment.invoice_id)
      .eq("tenant_id", payment.tenant_id),
  );
  if (!invoice) return { found: false };

  // Before the payment itself is recorded there is nothing to take off. The
  // checkout webhook reads the state stored above when it arrives.
  if (isPaid(payment)) {
    const summary = await syncInvoicePaymentSummary(invoice);
    if (summary.openDispute) {
      await expireStaleInvoiceCheckouts({
        invoiceId: invoice.id,
        tenantId: payment.contractor_id,
      });
    }
  }

  return {
    found: true,
    invoiceId: invoice.id,
    paymentId: payment.id,
    noticeFailed: await sendNotices({ paymentId: payment.id, invoice }),
  };
}

/**
 * Called by the webhook recovery cron. A payment is picked only when its next try is
 * due: once a day, `MAX_RECOVERY_ATTEMPTS` times in total.
 */
export async function retryOwedDisputeRecoveries({ limit = 10 } = {}) {
  const { data, error } = await paymentsTable()
    .select("*")
    .eq("provider", "stripe")
    .lte("metadata->>disputeRecoveryRetryAt", new Date().toISOString())
    .limit(limit);
  if (error) throw new Error(error.message);
  if (!data?.length) return { scanned: 0, failed: 0 };

  const stripe = getStripeServerClient();
  if (!stripe) throw new Error("Missing STRIPE_SECRET_KEY");
  let failed = 0;
  for (const row of data) {
    let finished = false;
    try {
      const result = await syncReturnsForPayment({
        stripe,
        chargeId: readStoredReturns(row).chargeId,
        paymentId: row.id,
      });
      finished = !result.noticeFailed;
    } catch (retryError) {
      console.error("[invoice-returns] dispute recovery retry failed", {
        paymentId: row.id,
        error: retryError?.message,
      });
    }
    if (!finished) failed += 1;
    await scheduleNextLook(row.id, finished);
  }
  return { scanned: data.length, failed };
}

/** Without this a payment that is still due would be picked up every five minutes. */
async function scheduleNextLook(paymentId, finished) {
  await updatePaymentMetadata(paymentId, (row) => {
    const { disputeRecoveryRetryAt: _previous, ...metadata } = metadataOf(row);
    const retryAt = finished
      ? nextRetryAt(readDisputeRecoveries(row))
      : new Date(Date.now() + POSTPONE_MS).toISOString();
    return retryAt ? { ...metadata, disputeRecoveryRetryAt: retryAt } : metadata;
  });
}

const ignored = (reason) => ({ ignored: true, reason });

/** Refund and dispute webhooks. Throws when Stripe should deliver the event again. */
export async function handleInvoiceReturnEvent(event) {
  // Charges made on a contractor's own account are not FieldBase invoice payments.
  if (event.account) return ignored("Connected account event");

  const object = event.data.object;
  const chargeId =
    object.object === "charge"
      ? object.id
      : idOf(object.object === "transfer" ? object.source_transaction : object.charge);
  if (!chargeId) return ignored("No charge on this event");

  const stripe = getStripeServerClient();
  if (!stripe) throw new Error("Missing STRIPE_SECRET_KEY");

  let charge;
  try {
    charge = await stripe.charges.retrieve(chargeId);
  } catch (error) {
    if (error?.code === "resource_missing") return ignored("Unknown charge");
    throw error;
  }
  const paymentIntentId = idOf(charge.payment_intent);
  if (charge.invoice || !paymentIntentId) return ignored("Not an invoice payment");

  const payment = await findPaymentForIntent(stripe, paymentIntentId);
  if (!payment || String(payment.provider || "").toLowerCase() !== "stripe") {
    return ignored("Not an invoice payment");
  }

  const result = await syncReturnsForPayment({
    stripe,
    chargeId,
    paymentId: payment.id,
  });
  if (!result.found) return ignored("Invoice not found");
  if (result.noticeFailed) throw new Error("Contractor notice could not be sent");
  return { invoiceId: result.invoiceId, paymentId: result.paymentId };
}
