/**
 * Money that went back to the client after a card payment: refunds and disputes.
 *
 * The payment row keeps its original amount and its "paid" status. What came back
 * is stored next to it, in `payments.metadata.returns`, as the state Stripe
 * reported last. Nothing here is added up from events, so an event that arrives
 * twice or late cannot change the result.
 */

const OPEN_DISPUTE = "open";
const LOST_DISPUTE = "lost";
const NORMAL_DISPUTE = "normal";

/** Refunds in these states did not move money to the client. */
const VOID_REFUND_STATUSES = new Set(["failed", "canceled"]);
const NORMAL_DISPUTE_STATUSES = new Set(["won", "warning_closed", "prevented"]);

export function disputeOutcome(status) {
  const value = String(status || "");
  if (value === "lost") return LOST_DISPUTE;
  return NORMAL_DISPUTE_STATUSES.has(value) ? NORMAL_DISPUTE : OPEN_DISPUTE;
}

export const isOpenDispute = (dispute) =>
  disputeOutcome(dispute?.status) === OPEN_DISPUTE;

/** An inquiry: the bank asks for information, but no money has been taken. */
export const isDisputeInquiry = (dispute) =>
  String(dispute?.status || "").startsWith("warning_");

const cents = (value) => Math.max(0, Math.round(Number(value) || 0));

/**
 * A bank can decide for the client on only a part of the amount. Stripe then gives
 * the rest back, which shows in the balance transactions of the dispute.
 */
function disputeCents(dispute) {
  const full = cents(dispute.amount);
  const moves = dispute.balance_transactions || [];
  if (disputeOutcome(dispute.status) !== LOST_DISPUTE || moves.length === 0) return full;
  return Math.min(full, cents(-moves.reduce((sum, move) => sum + move.amount, 0)));
}

/** Build the stored state from what Stripe says about one charge right now. */
export function describeStripeReturns({ charge, refunds = [], disputes = [] }) {
  const refundedCents = refunds
    .filter((refund) => !VOID_REFUND_STATUSES.has(refund.status))
    .reduce((sum, refund) => sum + cents(refund.amount), 0);
  return {
    chargeId: charge.id,
    refundedCents: Math.min(refundedCents, cents(charge.amount)),
    failedRefunds: refunds
      .filter((refund) => refund.status === "failed")
      .map((refund) => ({ id: refund.id, amountCents: cents(refund.amount) }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    disputes: disputes
      .map((dispute) => ({
        id: dispute.id,
        status: String(dispute.status || ""),
        amountCents: disputeCents(dispute),
        reason: String(dispute.reason || ""),
        dueBy: dispute.evidence_details?.due_by
          ? new Date(dispute.evidence_details.due_by * 1000).toISOString()
          : "",
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export function readStoredReturns(paymentRow) {
  const metadata = paymentRow?.metadata;
  const stored =
    metadata && typeof metadata === "object" ? metadata.returns : null;
  return {
    chargeId: String(stored?.chargeId || ""),
    refundedCents: cents(stored?.refundedCents),
    failedRefunds: Array.isArray(stored?.failedRefunds) ? stored.failedRefunds : [],
    disputes: Array.isArray(stored?.disputes) ? stored.disputes : [],
  };
}

/** What happened to the contractor's money after each closed dispute, by dispute id. */
export function readDisputeRecoveries(paymentRow) {
  const stored = paymentRow?.metadata?.disputeRecoveries;
  return stored && typeof stored === "object" ? stored : {};
}

/** Dollars by result. `mistaken` was taken although the dispute was not lost. */
function summarizeRecoveries(paymentRow) {
  const recoveries = readDisputeRecoveries(paymentRow);
  const totals = { taken: 0, owed: 0, review: 0, mistaken: 0 };
  for (const dispute of readStoredReturns(paymentRow).disputes) {
    const { status, amountCents } = recoveries[dispute.id] || {};
    const outcome = disputeOutcome(dispute.status);
    if (outcome === LOST_DISPUTE && status in totals) {
      totals[status] += cents(amountCents) / 100;
    }
    if (outcome === NORMAL_DISPUTE && status === "taken") {
      totals.mistaken += cents(amountCents) / 100;
    }
  }
  return totals;
}

/** Totals of one payment, never more than the payment itself. */
export function summarizeReturns(returns, paymentCents) {
  const total = cents(paymentCents);
  const refundedCents = Math.min(cents(returns.refundedCents), total);
  const lostCents = returns.disputes
    .filter((dispute) => disputeOutcome(dispute.status) === LOST_DISPUTE)
    .reduce((sum, dispute) => sum + cents(dispute.amountCents), 0);
  const disputeLostCents = Math.min(lostCents, total - refundedCents);
  const open = returns.disputes.filter(isOpenDispute);
  return {
    refundedCents,
    disputeLostCents,
    remainingCents: total - refundedCents - disputeLostCents,
    openDispute: open.length
      ? {
          amountCents: Math.min(
            open.reduce((sum, dispute) => sum + cents(dispute.amountCents), 0),
            total,
          ),
          dueBy: open.map((dispute) => dispute.dueBy).filter(Boolean).sort()[0] || "",
        }
      : null,
  };
}

/** Fields added to the payment entry that every invoice screen and total reads. */
export function returnFieldsForPaymentRow(paymentRow) {
  const { refundedCents, disputeLostCents, openDispute } = summarizeReturns(
    readStoredReturns(paymentRow),
    Math.round(Number(paymentRow?.amount || 0) * 100),
  );
  return {
    refundedAmount: refundedCents / 100,
    disputeLostAmount: disputeLostCents / 100,
    openDispute: openDispute
      ? { amount: openDispute.amountCents / 100, dueBy: openDispute.dueBy }
      : null,
    disputeRecovery: summarizeRecoveries(paymentRow),
  };
}
