import { computeInvoicePaymentState, normalizeMoney } from "./invoice-payments.js";

/** Stripe refuses USD card charges below this. */
export const MIN_CARD_CHARGE_CENTS = 50;

export const INVOICE_PAY_STATE = {
  PAYABLE: "payable",
  PARTIALLY_PAID: "partially_paid",
  PAID: "paid",
  REFUNDED: "refunded",
  PARTLY_REFUNDED: "partly_refunded",
  RETURNED: "returned",
  DISPUTED: "disputed",
  CONFIRMING: "confirming",
  CANCELLED: "cancelled",
  NOTHING_DUE: "nothing_due",
  TOO_SMALL: "too_small",
  UNAVAILABLE: "unavailable",
  NOT_FOUND: "not_found",
  INVALID: "invalid",
  EXPIRED: "expired",
};

export function isPayableState(state) {
  return (
    state === INVOICE_PAY_STATE.PAYABLE ||
    state === INVOICE_PAY_STATE.PARTIALLY_PAID
  );
}

export function isCancelledInvoice(invoice) {
  return /^(cancelled|canceled|void|voided)$/i.test(
    String(invoice?.status || "").trim(),
  );
}

/**
 * Amounts for the public page. The payments table is the ledger; the copies kept
 * on the invoice row are only allowed to raise the paid amount, so a mismatch can
 * never ask a client to pay the same money twice. Refunded or disputed money is
 * taken off what was paid, but it is not added to the balance.
 */
export function resolveInvoiceAmounts(invoice, ledger) {
  const total = normalizeMoney(invoice?.amount);
  const received = Math.max(
    normalizeMoney(ledger.receivedAmount),
    normalizeMoney(invoice?.paid_amount),
    computeInvoicePaymentState({ amount: total, payments: invoice?.payments })
      .receivedAmount,
  );
  const returned = normalizeMoney(ledger.refundedAmount + ledger.disputeLostAmount);
  const balanceCents = Math.max(
    0,
    Math.round(total * 100) - Math.round(received * 100),
  );
  return {
    total,
    amountPaid: normalizeMoney(received - returned),
    amountReturned: returned,
    disputeLost: ledger.disputeLostAmount > 0,
    disputed: Boolean(ledger.openDispute),
    balanceDue: balanceCents / 100,
    balanceCents,
  };
}

function settledState(amounts) {
  if (amounts.amountReturned > 0 && amounts.amountPaid < amounts.total) {
    if (amounts.disputeLost) return INVOICE_PAY_STATE.RETURNED;
    return amounts.amountPaid > 0
      ? INVOICE_PAY_STATE.PARTLY_REFUNDED
      : INVOICE_PAY_STATE.REFUNDED;
  }
  return amounts.amountPaid > 0
    ? INVOICE_PAY_STATE.PAID
    : INVOICE_PAY_STATE.NOTHING_DUE;
}

export function resolveInvoicePayState({
  invoice,
  amounts,
  cardPaymentsAvailable,
  awaitingConfirmation = false,
}) {
  if (!invoice) return INVOICE_PAY_STATE.NOT_FOUND;
  if (awaitingConfirmation) return INVOICE_PAY_STATE.CONFIRMING;
  if (isCancelledInvoice(invoice)) return INVOICE_PAY_STATE.CANCELLED;
  if (amounts.disputed) return INVOICE_PAY_STATE.DISPUTED;
  if (amounts.balanceCents <= 0) return settledState(amounts);
  if (!cardPaymentsAvailable) return INVOICE_PAY_STATE.UNAVAILABLE;
  if (amounts.balanceCents < MIN_CARD_CHARGE_CENTS) {
    return INVOICE_PAY_STATE.TOO_SMALL;
  }
  return amounts.amountPaid > 0
    ? INVOICE_PAY_STATE.PARTIALLY_PAID
    : INVOICE_PAY_STATE.PAYABLE;
}
