import { paymentError } from "./errors.js";
import { parseStrictMoneyToCents } from "./money.js";

const UNTRUSTED_KEYS = [
  "tenantId",
  "policy",
  "separateApproverRequired",
  "verified",
  "markPaid",
  "billStatus",
  "status",
  "providerPermitsCancel",
  "confirmedAmount",
  "provider",
  "externalTransactionId",
];

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9:_-]{8,128}$/;

export function rejectUntrustedCommand(command) {
  if (!command || typeof command !== "object" || Array.isArray(command)) {
    throw paymentError("COMMAND_INVALID", "Payment command is invalid.");
  }
  for (const key of UNTRUSTED_KEYS) {
    if (Object.prototype.hasOwnProperty.call(command, key)) {
      throw paymentError(
        "UNTRUSTED_SCOPE",
        "Payment scope, policy, and status cannot be taken from the request.",
      );
    }
  }
}

export function assertTimestamp(value) {
  if (value == null) return new Date().toISOString();
  if (typeof value !== "string" || !TIMESTAMP.test(value) || Number.isNaN(Date.parse(value))) {
    throw paymentError("TIMESTAMP_INVALID", "Timestamp must be an ISO-8601 UTC string.");
  }
  return value;
}

export function assertBoundedText(value, { required, max, code, label }) {
  if (value == null || value === "") {
    if (required) throw paymentError(code, `${label} is required.`);
    return "";
  }
  if (typeof value !== "string") throw paymentError(code, `${label} is invalid.`);
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) throw paymentError(code, `${label} is required.`);
    return "";
  }
  if (trimmed.length > max) throw paymentError(code, `${label} is too long.`);
  return trimmed;
}

export function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_KEY.test(value.trim())) {
    throw paymentError("IDEMPOTENCY_KEY_INVALID", "Idempotency key is invalid.");
  }
  return value.trim();
}

export function assertCurrency(bill, command) {
  const billCurrency = bill?.currency == null ? "USD" : bill.currency;
  const requested = command?.currency == null ? billCurrency : command.currency;
  if (billCurrency !== "USD" || requested !== "USD") {
    throw paymentError("CURRENCY_UNSUPPORTED", "Only USD payments are supported.");
  }
  return "USD";
}

export function assertExpectedVersion(ledger, expectedVersion) {
  if (expectedVersion == null) return;
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
    throw paymentError("VERSION_INVALID", "Payment ledger version is invalid.");
  }
  if (expectedVersion !== ledger.version) {
    throw paymentError(
      "CONCURRENT_MODIFICATION",
      "Payment ledger changed before this request was saved.",
    );
  }
}

export function assertClientClaims(command, { amountCents, obligationCents, tenantId }) {
  if (command.clientTenantId != null) {
    const claimed = String(command.clientTenantId).trim();
    if (claimed !== tenantId) {
      throw paymentError("TENANT_MISMATCH", "Tenant mismatch.");
    }
  }
  if (command.clientAmount != null) {
    const claimed = parseStrictMoneyToCents(command.clientAmount);
    if (claimed !== amountCents) {
      throw paymentError("AMOUNT_TAMPERED", "Payment amount does not match the trusted amount.");
    }
  }
  if (command.claimedBillAmount != null) {
    const claimed = parseStrictMoneyToCents(command.claimedBillAmount);
    if (claimed !== obligationCents) {
      throw paymentError("AMOUNT_TAMPERED", "Bill amount does not match the trusted bill.");
    }
  }
}

export function assertBillPayable(bill) {
  const status = String(bill?.status || "").trim().toLowerCase();
  if (status !== "open" && status !== "overdue") {
    throw paymentError("BILL_NOT_PAYABLE", "This bill cannot accept a payment.");
  }
}

export function assertVendorRecord(vendor, bill, actor) {
  if (!vendor || typeof vendor !== "object") {
    throw paymentError("VENDOR_MISMATCH", "Vendor does not match the bill.");
  }
  if (vendor.tenantId !== actor.tenantId || vendor.id !== bill.vendorId) {
    throw paymentError("VENDOR_MISMATCH", "Vendor does not match the bill.");
  }
  if (vendor.archived === true) {
    throw paymentError("VENDOR_ARCHIVED", "Archived vendors cannot be paid.");
  }
  if (vendor.archived != null && vendor.archived !== false) {
    throw paymentError("VENDOR_INVALID", "Vendor archive flag is invalid.");
  }
}

export function assertStableObligation(payments, obligationCents) {
  for (const payment of payments) {
    if (payment.billObligationCents !== obligationCents) {
      throw paymentError(
        "AMOUNT_TAMPERED",
        "Bill amount does not match the recorded obligation.",
      );
    }
  }
  return obligationCents;
}
