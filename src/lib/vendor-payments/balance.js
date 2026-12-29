import { paymentError } from "./errors.js";
import { parseStrictMoneyToCents } from "./money.js";
import { IN_FLIGHT_STATUSES } from "./states.js";

const IN_FLIGHT = new Set(IN_FLIGHT_STATUSES);

/**
 * Outstanding balance is the original obligation minus completed
 * confirmations. In-flight requests reserve available amount but do not
 * reduce what the company still owes. Reversed payments stay in history
 * and no longer reduce the balance.
 */
export function deriveBillEffect(bill, payments) {
  if (!bill || typeof bill !== "object") {
    throw paymentError("BILL_REQUIRED", "Bill is required.");
  }
  const obligationCents = parseStrictMoneyToCents(bill.amountDue);
  let confirmedCents = 0;
  let reservedCents = 0;

  for (const payment of payments) {
    if (payment.tenantId !== bill.tenantId || payment.billId !== bill.id) {
      throw paymentError("TENANT_MISMATCH", "Payment is outside the bill scope.");
    }
    if (payment.billObligationCents !== obligationCents) {
      throw paymentError(
        "AMOUNT_TAMPERED",
        "Bill amount does not match the recorded obligation.",
      );
    }
    if (payment.status === "completed") {
      confirmedCents += payment.confirmedAmountCents;
    } else if (IN_FLIGHT.has(payment.status)) {
      reservedCents += payment.requestedAmountCents;
    }
  }

  if (confirmedCents > obligationCents || reservedCents > obligationCents - confirmedCents) {
    throw paymentError("BALANCE_INVARIANT", "Payment totals exceed the bill obligation.");
  }

  const outstandingCents = obligationCents - confirmedCents;
  const availableCents = outstandingCents - reservedCents;
  let obligationSignal = "unpaid";
  if (confirmedCents > 0 && outstandingCents === 0) obligationSignal = "paid";
  else if (confirmedCents > 0) obligationSignal = "partially_paid";

  return {
    obligationCents,
    confirmedCents,
    reservedCents,
    outstandingCents,
    availableCents,
    obligationSignal,
    billStatusWrite: null,
  };
}

export function buildOperationEffect(bill, beforePayments, afterPayments, action) {
  const before = deriveBillEffect(bill, beforePayments);
  const after = deriveBillEffect(bill, afterPayments);
  const balanceDeltaCents = after.outstandingCents - before.outstandingCents;
  const operationMarksPaid =
    action === "provider_completed" &&
    before.outstandingCents > 0 &&
    after.outstandingCents === 0;
  return {
    ...after,
    outstandingBeforeCents: before.outstandingCents,
    outstandingAfterCents: after.outstandingCents,
    reservedBeforeCents: before.reservedCents,
    reservedAfterCents: after.reservedCents,
    balanceDeltaCents,
    operationMarksPaid,
    operationReducesOutstanding: balanceDeltaCents < 0,
    billStatusWrite: null,
  };
}
