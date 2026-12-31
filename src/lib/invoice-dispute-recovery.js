import "server-only";
import { metadataOf, updatePaymentMetadata } from "@/lib/invoice-payment-metadata";
import {
  disputeOutcome,
  isOpenDispute,
  readDisputeRecoveries,
  readStoredReturns,
} from "@/lib/invoice-payment-returns";
import { writeSecurityAudit } from "@/lib/security-audit";

/**
 * Stripe takes a lost dispute from FieldBase, because the card was charged on the
 * FieldBase account. The contractor received the money through a transfer, so
 * reversing that transfer takes it back. Nothing happens while a dispute is open.
 *
 * `payments.metadata.disputeRecoveries[disputeId].status`:
 *   taken   the amount is back at FieldBase
 *   owed    Stripe could not take it; tried again once a day, always in full
 *   review  the transfer was already changed by hand; a person has to look
 *   none    nothing to take
 */
const RETRY_MS = 24 * 60 * 60 * 1000;
/** The first try and one a day for 14 days. The emails and invoice texts say so. */
export const MAX_RECOVERY_ATTEMPTS = 15;

const idOf = (value) => String((typeof value === "string" ? value : value?.id) || "");
const sum = (items) => items.reduce((total, item) => total + Number(item.amount || 0), 0);

const isLost = (dispute) => disputeOutcome(dispute.status) === "lost";

/** Stripe may have done it although we got no answer. Repeating the attempt is safe. */
const isUnknownResult = (error) =>
  !String(error?.type || "").startsWith("Stripe") ||
  ["StripeConnectionError", "StripeAPIError", "StripeRateLimitError"].includes(
    error.type,
  ) ||
  error.code === "idempotency_key_in_use";

const isLowBalance = (error) =>
  ["balance_insufficient", "insufficient_funds"].includes(error?.code) ||
  /insufficient|enough (available )?(funds|balance)/i.test(String(error?.message));

async function readTransfer(stripe, charge) {
  const transferId = idOf(charge.transfer);
  if (!transferId) return null;
  const [transfer, reversals] = await Promise.all([
    stripe.transfers.retrieve(transferId),
    stripe.transfers.listReversals(transferId, { limit: 100 }),
  ]);
  return {
    transfer,
    leftCents: transfer.amount - transfer.amount_reversed,
    forDispute: (id) => reversals.data.find((item) => item.metadata?.disputeId === id),
    // Neither ours nor part of a refund: somebody reversed it in the Dashboard.
    byHand: reversals.data.filter(
      (item) => !item.source_refund && !item.metadata?.disputeId,
    ),
  };
}

const taken = (amountCents, reversal) => ({
  status: "taken",
  amountCents,
  reversalId: reversal.id,
});

function owed(dispute, known, reason) {
  const attempts = (known?.attempts || 0) + 1;
  return {
    status: "owed",
    amountCents: dispute.amountCents,
    reason,
    attempts,
    nextAttemptAt:
      attempts < MAX_RECOVERY_ATTEMPTS
        ? new Date(Date.now() + RETRY_MS).toISOString()
        : "",
  };
}

/** Takes the full amount or nothing. Throws when the result is unknown. */
async function reverseTransfer({ stripe, transfer, dispute, known, payment }) {
  try {
    // Without this check Stripe could push the balance below zero and then debit
    // the contractor's bank account.
    const balance = await stripe.balance.retrieve(
      {},
      { stripeAccount: idOf(transfer.destination) },
    );
    const available = sum(
      balance.available.filter((item) => item.currency === transfer.currency),
    );
    if (available < dispute.amountCents) return owed(dispute, known, "low_balance");

    const reversal = await stripe.transfers.createReversal(
      transfer.id,
      {
        amount: dispute.amountCents,
        refund_application_fee: false,
        description: "Lost card dispute",
        metadata: {
          disputeId: dispute.id,
          paymentId: payment.id,
          invoiceId: payment.invoice_id,
          tenantId: payment.tenant_id,
        },
      },
      {
        idempotencyKey: `dispute-recovery-${dispute.id}-${(known?.attempts || 0) + 1}`,
      },
    );
    return taken(dispute.amountCents, reversal);
  } catch (error) {
    console.error("[dispute-recovery] Stripe error", {
      paymentId: payment.id,
      disputeId: dispute.id,
      type: error?.type,
      code: error?.code,
      message: error?.message,
    });
    if (isUnknownResult(error)) throw error;
    return owed(dispute, known, isLowBalance(error) ? "low_balance" : "refused");
  }
}

async function settleLostDispute({ stripe, source, dispute, lostCents, known, payment }) {
  const own = source.forDispute(dispute.id);
  if (own) return taken(dispute.amountCents, own);

  if (source.byHand.length > 0) {
    return sum(source.byHand) >= lostCents
      ? taken(dispute.amountCents, source.byHand[0])
      : { status: "review", amountCents: dispute.amountCents };
  }
  if (known?.status === "owed" && !(Date.parse(known.nextAttemptAt) <= Date.now())) {
    return known;
  }
  if (source.leftCents < dispute.amountCents) {
    return { status: "review", amountCents: dispute.amountCents };
  }
  return reverseTransfer({
    stripe,
    transfer: source.transfer,
    dispute,
    known,
    payment,
  });
}

/** Nothing is taken for a won dispute. This only notices that it already happened. */
function settleWonDispute({ source, dispute, lostCents, known }) {
  // With a lost dispute on the same payment, a reversal by hand belongs to that one.
  const reversal =
    source.forDispute(dispute.id) || (lostCents > 0 ? null : source.byHand[0]);
  if (reversal) return taken(reversal.amount, reversal);
  return known ? { status: "none", amountCents: 0 } : null;
}

const isSame = (next, known) =>
  next.status === known?.status &&
  next.amountCents === known.amountCents &&
  (next.attempts || 0) === (known.attempts || 0);

/** The earliest planned try of all disputes of one payment, if there is one. */
export const nextRetryAt = (recoveries) =>
  Object.values(recoveries)
    .map((item) => item.nextAttemptAt)
    .filter(Boolean)
    .sort()[0];

function withRecoveries(metadata, disputeRecoveries) {
  const { disputeRecoveryRetryAt: _previous, ...rest } = metadata;
  const retryAt = nextRetryAt(disputeRecoveries);
  return {
    ...rest,
    disputeRecoveries,
    ...(retryAt ? { disputeRecoveryRetryAt: retryAt } : {}),
  };
}

async function saveRecovery({ payment, dispute, known, next }) {
  const wasOwed = known?.status === "owed" || Boolean(known?.wasOwed);
  const entry = { ...next, ...(wasOwed ? { wasOwed } : {}) };
  let saved = false;
  const row = await updatePaymentMetadata(payment.id, (current) => {
    const recoveries = readDisputeRecoveries(current);
    const stored = recoveries[dispute.id];
    // Money that was taken always wins over a slower run that could not take it.
    const outdated =
      next.status !== "taken" && (stored?.attempts || 0) !== (known?.attempts || 0);
    saved = stored?.status !== "taken" && !outdated;
    if (!saved) return null;
    return withRecoveries(metadataOf(current), { ...recoveries, [dispute.id]: entry });
  });

  if (saved && next.status === "taken") {
    await writeSecurityAudit({
      action: "invoice.dispute_recovery",
      tenantId: payment.tenant_id,
      metadata: {
        invoiceId: payment.invoice_id,
        paymentId: payment.id,
        disputeId: dispute.id,
        reversalId: next.reversalId,
        amountCents: next.amountCents,
      },
    });
  }
  return row || payment;
}

/**
 * Bring every closed dispute of one payment to its final money state.
 * Safe to run any number of times: Stripe is asked first what was already taken.
 */
export async function settleDisputeRecoveries({ stripe, charge, payment }) {
  const closed = readStoredReturns(payment).disputes.filter(
    (dispute) => !isOpenDispute(dispute),
  );
  const unsettled = closed.filter(
    (dispute) =>
      dispute.amountCents > 0 &&
      readDisputeRecoveries(payment)[dispute.id]?.status !== "taken",
  );
  if (unsettled.length === 0) return payment;

  const lostCents = closed
    .filter(isLost)
    .reduce((total, dispute) => total + dispute.amountCents, 0);
  let row = payment;
  for (const dispute of unsettled) {
    // Read again for each dispute, because the one before may have used the transfer.
    const source = await readTransfer(stripe, charge);
    // Paid before Connect was on: the contractor never received this money.
    if (!source) return row;
    const known = readDisputeRecoveries(row)[dispute.id];
    const input = { stripe, source, dispute, lostCents, known, payment: row };
    const next = isLost(dispute)
      ? await settleLostDispute(input)
      : settleWonDispute(input);
    if (next && !isSame(next, known)) {
      row = await saveRecovery({ payment: row, dispute, known, next });
    }
  }
  return row;
}
