import { serializeInvoiceTaxFields } from "./invoice-tax.js";
import { customerDocumentServices } from "./trade-estimate-pricing.js";
import { customerDocumentPretaxTotal } from "./estimate-stored-totals.js";

const ALLOWED_PAYMENT_METHODS = new Set([
  "bank_transfer",
  "credit_card",
  "debit_card",
  "cash",
  "check",
  "zelle",
  "venmo",
  "paypal",
  "other",
]);

const REFERENCE_REQUIRED_METHODS = new Set([
  "bank_transfer",
  "credit_card",
  "debit_card",
  "check",
  "zelle",
  "venmo",
  "paypal",
]);

const NOTES_REQUIRED_METHODS = new Set(["cash", "other"]);

export function normalizeMoney(value) {
  const normalized = String(value ?? "")
    .replace(/[^0-9.-]/g, "")
    .trim();
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Number(parsed.toFixed(2)));
}

export function normalizePaymentMethod(value) {
  const method = String(value || "")
    .trim()
    .toLowerCase();
  if (ALLOWED_PAYMENT_METHODS.has(method)) return method;
  return "other";
}

export function sanitizePaymentEntry(value = {}) {
  const amount = normalizeMoney(value.amount);
  const date = String(value.date || "").trim();

  return {
    amount,
    method: normalizePaymentMethod(value.method),
    reference: String(value.reference || "")
      .trim()
      .slice(0, 120),
    notes: String(value.notes || "")
      .trim()
      .slice(0, 500),
    date,
    createdAt: new Date().toISOString(),
    ...sanitizeReturnFields(value, amount),
  };
}

/** Only card payments with a refund or dispute carry these fields. */
function sanitizeReturnFields(value, amount) {
  const refundedAmount = Math.min(normalizeMoney(value.refundedAmount), amount);
  const disputeLostAmount = Math.min(
    normalizeMoney(value.disputeLostAmount),
    normalizeMoney(amount - refundedAmount),
  );
  const disputed = normalizeMoney(value.openDispute?.amount);
  const recovery = sanitizeRecovery(value.disputeRecovery);
  return {
    ...(recovery ? { disputeRecovery: recovery } : {}),
    ...(refundedAmount > 0 ? { refundedAmount } : {}),
    ...(disputeLostAmount > 0 ? { disputeLostAmount } : {}),
    ...(disputed > 0
      ? {
          openDispute: {
            amount: disputed,
            dueBy: String(value.openDispute.dueBy || "").slice(0, 40),
          },
        }
      : {}),
  };
}

const RECOVERY_RESULTS = ["taken", "owed", "review", "mistaken"];

/** What was, or still has to be, taken from the contractor after a dispute. */
function sanitizeRecovery(value) {
  const entries = RECOVERY_RESULTS.map((key) => [key, normalizeMoney(value?.[key])]);
  return entries.some(([, amount]) => amount > 0) ? Object.fromEntries(entries) : null;
}

export function validatePaymentInput(value = {}, options = {}) {
  const payment = sanitizePaymentEntry(value);
  const maxAmount = Number(options.maxAmount || 0);

  if (!(payment.amount > 0)) {
    return {
      valid: false,
      error: "Payment amount must be greater than 0",
      payment,
    };
  }

  if (
    Number.isFinite(maxAmount) &&
    maxAmount > 0 &&
    payment.amount > maxAmount
  ) {
    return {
      valid: false,
      error: `Payment amount exceeds remaining balance (${maxAmount.toFixed(2)})`,
      payment,
    };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(payment.date)) {
    return {
      valid: false,
      error: "Payment date is required in YYYY-MM-DD format",
      payment,
    };
  }

  if (REFERENCE_REQUIRED_METHODS.has(payment.method) && !payment.reference) {
    return {
      valid: false,
      error: "Reference is required for this payment method",
      payment,
    };
  }

  if (NOTES_REQUIRED_METHODS.has(payment.method) && !payment.notes) {
    return {
      valid: false,
      error: "Notes are required for this payment method",
      payment,
    };
  }

  return { valid: true, payment };
}

export function sanitizePaymentList(values = []) {
  if (!Array.isArray(values)) return [];
  return values
    .map((item) => sanitizePaymentEntry(item))
    .filter((item) => item.amount > 0);
}

/** API/UI invoice shape from Supabase row */
export function serializeInvoiceRow(doc = {}) {
  const amount = Number(
    doc.amount ?? (Number(doc.total_cents || 0) / 100 || 0),
  );
  const taxFields = serializeInvoiceTaxFields(doc);
  const base = {
    _id: doc.id,
    id: doc.id,
    tenantId: doc.tenant_id || "",
    userId: doc.user_id || null,
    invoiceNumber: doc.invoice_number || "",
    invoiceTitle: doc.invoice_title || "",
    quoteId: doc.quote_id || null,
    quoteNumber: doc.quote_number || "",
    jobId: doc.job_id || "",
    clientId: doc.client_id || "",
    clientName: doc.client_name || "",
    clientEmail: doc.client_email || "",
    clientPhone: doc.client_phone || "",
    clientAddress: doc.client_address || "",
    propertyAddress: doc.property_address || "",
    amount: amount ? String(amount) : "",
    dueDate: doc.due_date ? String(doc.due_date).slice(0, 10) : "",
    lineItems: customerDocumentServices(
      Array.isArray(doc.items) ? doc.items : [],
      customerDocumentPretaxTotal(taxFields.subtotal, taxFields.tax, amount),
    ),
    notes: doc.notes || "",
    preferredPaymentMethod: normalizePaymentMethod(doc.preferred_payment_method),
    payments: Array.isArray(doc.payments) ? doc.payments : [],
    paidAmount: Number(doc.paid_amount || 0),
    balanceDue: Number(doc.balance_due || 0),
    status: doc.status || "Unpaid",
    createdAt: doc.created_at || null,
    updatedAt: doc.updated_at || null,
    ...taxFields,
  };

  const paymentState = computeInvoicePaymentState(base);
  return {
    ...base,
    ...paymentState,
    status: resolveInvoiceStatus({ ...base, ...paymentState }),
  };
}

export const MANUAL_INVOICE_STATUSES = new Set([
  "Draft",
  "Sent",
  "Viewed",
  "Cancelled",
]);

/** Decided by payments, refunds and disputes. Sending an invoice must not reset them. */
export const PAYMENT_INVOICE_STATUSES = new Set([
  "Paid",
  "Partial",
  "Refunded",
  "Partly refunded",
  "Disputed",
  "Dispute lost",
]);

export const COMPUTED_INVOICE_STATUSES = new Set([
  ...PAYMENT_INVOICE_STATUSES,
  "Overdue",
]);

/**
 * What the client still owes. Old rows can hold a zero balance although nothing
 * was paid, so zero is only trusted once a payment decided the status.
 */
export function invoiceBalance(invoice = {}) {
  const balance = normalizeMoney(invoice.balanceDue);
  if (balance > 0 || PAYMENT_INVOICE_STATUSES.has(invoice.status)) return balance;
  return normalizeMoney(invoice.amount);
}

/** Card checkouts are recorded with the Stripe session or payment id as reference. */
export function isStripeCardPayment(entry = {}) {
  return /^(cs|pi)_/.test(String(entry.reference || ""));
}

export function isInvoiceOverdue(invoice = {}, balanceDue = 0) {
  const amount = normalizeMoney(invoice.amount);
  if (!(amount > 0) || !(balanceDue > 0)) return false;
  const dueDate = String(invoice.dueDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return false;
  const due = new Date(`${dueDate}T23:59:59`);
  return Number.isFinite(due.getTime()) && due < new Date();
}

function resolvePaymentStatus({ amount, paidAmount, balanceDue, returns }) {
  if (returns.openDispute) return "Disputed";
  const returned = returns.refundedAmount + returns.disputeLostAmount;
  // Returning a double payment still leaves the invoice fully paid.
  if (returned > 0 && !(amount > 0 && paidAmount >= amount)) {
    if (returns.disputeLostAmount > 0) return "Dispute lost";
    return paidAmount > 0 ? "Partly refunded" : "Refunded";
  }
  if (amount > 0 && balanceDue <= 0) return "Paid";
  if (paidAmount > 0 && balanceDue > 0) return "Partial";
  return "";
}

/**
 * `paidAmount` is what the contractor still has. `balanceDue` is what was never
 * paid: money that went back to the client does not become owed again.
 */
export function computeInvoicePaymentState(invoice = {}) {
  const amount = normalizeMoney(invoice.amount);
  const payments = sanitizePaymentList(invoice.payments || []);
  const total = (read) =>
    Number(payments.reduce((sum, item) => sum + (read(item) || 0), 0).toFixed(2));

  const receivedAmount = total((item) => item.amount);
  const disputes = payments.map((item) => item.openDispute).filter(Boolean);
  const returns = {
    refundedAmount: total((item) => item.refundedAmount),
    disputeLostAmount: total((item) => item.disputeLostAmount),
    openDispute: disputes.length
      ? {
          amount: total((item) => item.openDispute?.amount),
          dueBy: disputes.map((item) => item.dueBy).filter(Boolean).sort()[0] || "",
        }
      : null,
    disputeRecovery: Object.fromEntries(
      RECOVERY_RESULTS.map((key) => [key, total((item) => item.disputeRecovery?.[key])]),
    ),
  };
  const paidAmount = normalizeMoney(
    receivedAmount - returns.refundedAmount - returns.disputeLostAmount,
  );
  const balanceDue = normalizeMoney(Math.max(0, amount - receivedAmount));

  return {
    payments,
    paidAmount,
    receivedAmount,
    ...returns,
    balanceDue,
    status:
      resolvePaymentStatus({ amount, paidAmount, balanceDue, returns }) || "Sent",
  };
}

/** Merge workflow status with payment-derived state for API/UI display. */
export function resolveInvoiceStatus(invoice = {}, options = {}) {
  const requested = String(
    options.requestedStatus ?? invoice.status ?? "Sent",
  ).trim();
  const amount = normalizeMoney(invoice.amount);
  const paymentState = computeInvoicePaymentState(invoice);
  const { receivedAmount, balanceDue } = paymentState;

  if (requested === "Cancelled" || invoice.status === "Cancelled") {
    return "Cancelled";
  }

  const paymentStatus = resolvePaymentStatus({
    ...paymentState,
    amount,
    returns: paymentState,
  });
  if (paymentStatus) return paymentStatus;

  if (isInvoiceOverdue(invoice, balanceDue)) return "Overdue";

  if (requested === "Draft" && receivedAmount <= 0) return "Draft";
  if (MANUAL_INVOICE_STATUSES.has(requested)) return requested;
  if (MANUAL_INVOICE_STATUSES.has(invoice.status)) return invoice.status;

  if (invoice.status === "Unpaid" || !invoice.status) return "Sent";
  return invoice.status || "Sent";
}
