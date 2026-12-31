import "server-only";
import { serializeInvoiceRow } from "@/lib/invoice-payments";
import { summarizeReturns } from "@/lib/invoice-payment-returns";
import { updatePaymentMetadata } from "@/lib/invoice-payment-metadata";
import { loadStripeReturns, syncReturnsForPayment } from "@/lib/invoice-returns-sync";
import { writeSecurityAudit } from "@/lib/security-audit";
import { getStripeServerClient, listInvoicePayments } from "@/lib/stripe-payments";
import { supabaseAdmin } from "@/lib/supabase-admin";

/** Long enough for one refund request, short enough to recover from a crash. */
const CLAIM_MS = 2 * 60 * 1000;

const ERRORS = {
  stripe_missing: [503, "Online payments are not configured"],
  payment_not_found: [404, "Card payment not found on this invoice"],
  invalid_amount: [400, "Enter an amount above $0.00 with at most two decimals"],
  invalid_request: [400, "Reload the page and try again"],
  exceeds_remaining: [400, "The refund is more than what is left of this payment"],
  nothing_left: [409, "This payment has already been returned in full"],
  disputed: [409, "This payment is disputed. It cannot be refunded until the dispute is closed"],
  changed: [409, "This payment changed. Check the amounts and try again"],
  in_progress: [409, "Another refund on this payment is being processed. Try again in two minutes"],
  insufficient_balance: [
    409,
    "Nothing was refunded. The connected Stripe balance does not have enough available money. Wait for new payments to become available, or add money in Stripe, and try again",
  ],
  unconfirmed: [
    502,
    "Stripe did not confirm the refund. It may have gone through. Press Refund again: the same refund is never sent twice",
  ],
  refund_failed: [502, "Stripe did not accept the refund. Nothing was refunded"],
};

class RefundError extends Error {
  constructor(code) {
    const [status, message] = ERRORS[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function refundErrorResponse(error) {
  if (!(error instanceof RefundError)) return null;
  return Response.json(
    { success: false, code: error.code, error: error.message },
    { status: error.status },
  );
}

function requireStripe() {
  const stripe = getStripeServerClient();
  if (!stripe) throw new RefundError("stripe_missing");
  return stripe;
}

const isRefundablePayment = (row) =>
  String(row.provider || "").toLowerCase() === "stripe" &&
  ["paid", "completed"].includes(String(row.status || "").toLowerCase());

async function loadCharge(stripe, payment) {
  let intentId = payment.stripe_payment_intent_id;
  if (!intentId && payment.stripe_session_id) {
    const session = await stripe.checkout.sessions.retrieve(payment.stripe_session_id);
    intentId = session.payment_intent;
  }
  if (!intentId) throw new RefundError("payment_not_found");
  const intent = await stripe.paymentIntents.retrieve(intentId, {
    expand: ["latest_charge"],
  });
  if (!intent.latest_charge?.id) throw new RefundError("payment_not_found");
  return intent.latest_charge;
}

/** The money was passed on to the contractor's own Stripe account. */
const isDestinationCharge = (charge) =>
  Boolean(charge.transfer || charge.transfer_data);

async function describePayment(stripe, payment) {
  const charge = await loadCharge(stripe, payment);
  const { refunds, returns } = await loadStripeReturns(stripe, charge);
  const totals = summarizeReturns(returns, charge.amount);
  return {
    charge,
    refunds,
    totals,
    view: {
      paymentId: payment.id,
      paidAt: payment.completed_at || payment.created_at || null,
      amountCents: charge.amount,
      refundedCents: totals.refundedCents,
      disputeLostCents: totals.disputeLostCents,
      remainingCents: totals.remainingCents,
      cardFeeCents: Number(charge.application_fee_amount || 0),
      fromContractorBalance: isDestinationCharge(charge),
      openDispute: totals.openDispute,
    },
  };
}

/** What can be refunded right now, read from Stripe. */
export async function listRefundablePayments(invoice) {
  const rows = (await listInvoicePayments(invoice.id, invoice.tenant_id)).filter(
    isRefundablePayment,
  );
  if (rows.length === 0) return [];
  const stripe = requireStripe();
  const payments = await Promise.all(rows.map((row) => describePayment(stripe, row)));
  return payments.map((payment) => payment.view);
}

/** "12.5" -> 1250. Anything unclear is refused instead of guessed. */
function parseAmountCents(value) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) return 0;
  return Math.round(Number(text) * 100);
}

/** One refund at a time per payment, so two open tabs cannot both send one. */
async function claimRefund(paymentId, requestId) {
  await updatePaymentMetadata(paymentId, (row) => {
    const claim = row.metadata?.refundClaim;
    const active = claim && Date.now() - Date.parse(claim.at) < CLAIM_MS;
    if (active && claim.requestId !== requestId) throw new RefundError("in_progress");
    return {
      ...row.metadata,
      refundClaim: { requestId, at: new Date().toISOString() },
    };
  });
}

async function releaseRefund(paymentId, requestId) {
  try {
    await updatePaymentMetadata(paymentId, (row) => {
      if (row.metadata?.refundClaim?.requestId !== requestId) return null;
      const { refundClaim: _released, ...metadata } = row.metadata;
      return metadata;
    });
  } catch (error) {
    // The claim runs out by itself.
    console.warn("[invoice-refunds] claim not released", error?.message);
  }
}

/** Tell "Stripe said no" apart from "we do not know what Stripe did". */
function classifyStripeError(error) {
  const code = String(error?.code || "");
  const unknown =
    ["StripeConnectionError", "StripeAPIError", "StripeRateLimitError"].includes(
      error?.type,
    ) || code === "idempotency_key_in_use";
  if (unknown || !String(error?.type || "").startsWith("Stripe")) return "unconfirmed";
  if (code === "charge_already_refunded") return "changed";
  if (code === "charge_disputed") return "disputed";
  if (
    ["balance_insufficient", "insufficient_funds"].includes(code) ||
    /insufficient|enough (available )?(funds|balance)/i.test(String(error?.message))
  ) {
    return "insufficient_balance";
  }
  return "refund_failed";
}

async function sendRefund({ stripe, charge, amountCents, requestId, payment, userId }) {
  try {
    return await stripe.refunds.create(
      {
        charge: charge.id,
        amount: amountCents,
        reason: "requested_by_customer",
        metadata: {
          requestId,
          paymentId: payment.id,
          invoiceId: payment.invoice_id,
          tenantId: payment.tenant_id,
          refundedBy: userId || "",
        },
        // Without the reversal FieldBase, not the contractor, would pay the refund.
        ...(isDestinationCharge(charge)
          ? { reverse_transfer: true, refund_application_fee: false }
          : {}),
      },
      { idempotencyKey: `invoice-refund-${payment.id}-${requestId}` },
    );
  } catch (error) {
    console.error("[invoice-refunds] Stripe refund error", {
      paymentId: payment.id,
      type: error?.type,
      code: error?.code,
      message: error?.message,
    });
    throw new RefundError(classifyStripeError(error));
  }
}

async function createCheckedRefund({ stripe, payment, body, amountCents, requestId, userId }) {
  const { charge, refunds, totals } = await describePayment(stripe, payment);

  // The first answer got lost on the way to the browser: report it, do not repeat it.
  const existing = refunds.find((refund) => refund.metadata?.requestId === requestId);
  if (existing) return { charge, refund: existing };

  if (totals.openDispute) throw new RefundError("disputed");
  if (totals.remainingCents <= 0) throw new RefundError("nothing_left");
  if (Number(body.expectedRemainingCents) !== totals.remainingCents) {
    throw new RefundError("changed");
  }
  if (amountCents > totals.remainingCents) throw new RefundError("exceeds_remaining");

  const refund = await sendRefund({
    stripe,
    charge,
    amountCents,
    requestId,
    payment,
    userId,
  });
  return { charge, refund };
}

/**
 * Refund one card payment, in full or in part.
 *
 * @param {{ access: { invoice: object, context: object }, body: object }} input
 *   `access` comes from requireInvoicePaymentAccess: owners and admins only.
 *   `body.requestId` names one attempt and is reused when the result is unknown.
 */
export async function refundInvoicePayment({ access, body }) {
  const { invoice, context } = access;
  const requestId = String(body.requestId || "");
  if (!/^[A-Za-z0-9-]{16,64}$/.test(requestId)) throw new RefundError("invalid_request");
  const amountCents = parseAmountCents(body.amount);
  if (amountCents <= 0) throw new RefundError("invalid_amount");

  const payment = (await listInvoicePayments(invoice.id, invoice.tenant_id)).find(
    (row) => row.id === body.paymentId && isRefundablePayment(row),
  );
  if (!payment) throw new RefundError("payment_not_found");

  const stripe = requireStripe();
  await claimRefund(payment.id, requestId);

  let result;
  try {
    result = await createCheckedRefund({
      stripe,
      payment,
      body,
      amountCents,
      requestId,
      userId: context.userId,
    });
    if (result.refund.status === "failed") throw new RefundError("refund_failed");
  } catch (error) {
    // While the outcome is unknown only this same attempt may continue.
    if (error?.code !== "unconfirmed") await releaseRefund(payment.id, requestId);
    throw error;
  }

  await writeSecurityAudit({
    action: "invoice.refund",
    userId: context.userId,
    tenantId: invoice.tenant_id,
    metadata: {
      invoiceId: invoice.id,
      paymentId: payment.id,
      refundId: result.refund.id,
      amountCents: result.refund.amount,
    },
  });

  try {
    await syncReturnsForPayment({
      stripe,
      chargeId: result.charge.id,
      paymentId: payment.id,
    });
  } catch (error) {
    // The money has moved. The refund webhook updates the invoice instead.
    console.error("[invoice-refunds] invoice update failed after refund", {
      paymentId: payment.id,
      error: error?.message,
    });
  }
  await releaseRefund(payment.id, requestId);

  const { data: updated } = await supabaseAdmin
    .from("invoices")
    .select("*")
    .eq("id", invoice.id)
    .eq("tenant_id", invoice.tenant_id)
    .maybeSingle();
  return {
    refundedCents: result.refund.amount,
    invoice: serializeInvoiceRow(updated || invoice),
  };
}
