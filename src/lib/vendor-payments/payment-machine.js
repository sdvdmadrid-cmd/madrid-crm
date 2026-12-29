import { randomUUID } from "node:crypto";
import { paymentError } from "./errors.js";
import { parseStrictMoneyToCents } from "./money.js";
import {
  TRANSITIONS,
  transitionBlock,
} from "./states.js";
import {
  approvalPolicyFrom,
  assertHumanApprover,
  assertHumanCreator,
  assertHumanReader,
  assertScopeId,
  assertSeparateApprover,
  assertSystemActor,
} from "./authorization.js";
import {
  assertBillPayable,
  assertBoundedText,
  assertClientClaims,
  assertCurrency,
  assertExpectedVersion,
  assertIdempotencyKey,
  assertStableObligation,
  assertTimestamp,
  assertVendorRecord,
  rejectUntrustedCommand,
} from "./payment-validation.js";
import { buildOperationEffect, deriveBillEffect } from "./balance.js";
import { isSealedProviderEvent } from "./provider-event.js";
import { PROVIDER_EVENT_ACTIONS } from "./states.js";

const EXTERNAL_REQUIRED = new Set([
  "provider_accepted",
  "provider_processing",
  "provider_completed",
  "provider_failed",
  "provider_reversed",
]);

export function createPaymentLedger() {
  return {
    version: 0,
    payments: {},
    idempotencyIndex: {},
    externalTransactionIndex: {},
    providerEventIndex: {},
  };
}

function assertLedger(ledger) {
  if (
    !ledger ||
    typeof ledger !== "object" ||
    !Number.isInteger(ledger.version) ||
    ledger.version < 0 ||
    !ledger.payments ||
    !ledger.idempotencyIndex ||
    !ledger.externalTransactionIndex ||
    !ledger.providerEventIndex
  ) {
    throw paymentError("LEDGER_INVALID", "Payment ledger is invalid.");
  }
}

function publicPayment(payment) {
  return {
    ...payment,
    failure: payment.failure ? { ...payment.failure } : null,
    history: payment.history.map((entry) => ({ ...entry })),
    appliedEventIds: [...payment.appliedEventIds],
  };
}

function billPayments(ledger, tenantId, billId) {
  return Object.values(ledger.payments).filter(
    (payment) => payment.tenantId === tenantId && payment.billId === billId,
  );
}

function requireBill(bill, actor) {
  if (!bill || typeof bill !== "object" || Array.isArray(bill)) {
    throw paymentError("BILL_REQUIRED", "Bill is required.");
  }
  const id = assertScopeId(bill.id, "BILL_INVALID", "Bill");
  const tenantId = assertScopeId(bill.tenantId, "TENANT_REQUIRED", "Tenant");
  const vendorId = assertScopeId(bill.vendorId, "VENDOR_MISMATCH", "Vendor");
  if (tenantId !== actor.tenantId) {
    throw paymentError("TENANT_MISMATCH", "Tenant mismatch.");
  }
  return { ...bill, id, tenantId, vendorId };
}

function requireVendor(vendor, bill, actor) {
  if (!vendor || typeof vendor !== "object" || Array.isArray(vendor)) {
    throw paymentError("VENDOR_MISMATCH", "Vendor does not match the bill.");
  }
  const id = assertScopeId(vendor.id, "VENDOR_MISMATCH", "Vendor");
  const tenantId = assertScopeId(vendor.tenantId, "TENANT_REQUIRED", "Tenant");
  if (tenantId !== actor.tenantId || id !== bill.vendorId) {
    throw paymentError("VENDOR_MISMATCH", "Vendor does not match the bill.");
  }
  return { ...vendor, id, tenantId };
}

function requirePayment(ledger, actor, paymentId) {
  const id = assertScopeId(paymentId, "PAYMENT_ID_INVALID", "Payment");
  const payment = ledger.payments[id];
  if (!payment || payment.tenantId !== actor.tenantId) {
    throw paymentError("NOT_FOUND", "Payment not found.");
  }
  return payment;
}

function appendHistory(payment, entry) {
  return {
    ...payment,
    history: [
      ...payment.history,
      {
        sequence: payment.history.length + 1,
        requestedAmountCents: payment.requestedAmountCents,
        confirmedAmountCents: entry.confirmedAmountCents ?? payment.confirmedAmountCents,
        note: entry.note ?? "",
        eventId: entry.eventId ?? null,
        ...entry,
      },
    ],
    appliedEventIds: entry.eventId
      ? [...payment.appliedEventIds, entry.eventId]
      : [...payment.appliedEventIds],
  };
}

function storePayment(ledger, payment, extras = {}) {
  const idempotencyIndex = {
    ...ledger.idempotencyIndex,
    [`${payment.tenantId}:${payment.idempotencyKey}`]: payment.id,
  };
  const externalTransactionIndex = { ...ledger.externalTransactionIndex };
  if (extras.externalTransactionId) {
    const key = `${payment.tenantId}:${extras.externalTransactionId}`;
    const existing = externalTransactionIndex[key];
    if (existing && existing !== payment.id) {
      throw paymentError(
        "DUPLICATE_EXTERNAL_TRANSACTION",
        "External transaction is already recorded.",
      );
    }
    externalTransactionIndex[key] = payment.id;
  }
  const providerEventIndex = { ...ledger.providerEventIndex };
  if (extras.providerEventId) {
    const key = `${payment.tenantId}:${extras.providerEventId}`;
    const existing = providerEventIndex[key];
    if (existing && existing !== payment.id) {
      throw paymentError("DUPLICATE_PROVIDER_EVENT", "Provider event is already recorded.");
    }
    providerEventIndex[key] = payment.id;
  }
  return {
    version: ledger.version + 1,
    payments: { ...ledger.payments, [payment.id]: payment },
    idempotencyIndex,
    externalTransactionIndex,
    providerEventIndex,
  };
}

function replay(ledger, bill, payment) {
  const payments = billPayments(ledger, payment.tenantId, payment.billId);
  return {
    ledger,
    payment: publicPayment(payment),
    effect: buildOperationEffect(bill, payments, payments, "replay"),
    idempotentReplay: true,
    duplicateEvent: false,
  };
}

function assertNoBalanceChange(effect) {
  if (
    effect.balanceDeltaCents !== 0 ||
    effect.operationMarksPaid ||
    effect.operationReducesOutstanding ||
    effect.billStatusWrite !== null
  ) {
    throw paymentError("BALANCE_INVARIANT", "This action cannot change the bill balance.");
  }
}

function linkedRecords(ledger, command, actor, payment) {
  const bill = requireBill(command.bill, actor);
  const vendor = requireVendor(command.vendor, bill, actor);
  if (bill.id !== payment.billId || vendor.id !== payment.vendorId) {
    throw paymentError("VENDOR_MISMATCH", "Vendor does not match the payment.");
  }
  if (vendor.archived != null && vendor.archived !== false && vendor.archived !== true) {
    throw paymentError("VENDOR_INVALID", "Vendor archive flag is invalid.");
  }
  const obligationCents = parseStrictMoneyToCents(bill.amountDue);
  if (obligationCents !== payment.billObligationCents) {
    throw paymentError("AMOUNT_TAMPERED", "Bill amount does not match the recorded obligation.");
  }
  assertCurrency(bill, command);
  assertClientClaims(command, {
    amountCents: payment.requestedAmountCents,
    obligationCents,
    tenantId: actor.tenantId,
  });
  if (command.amount != null) {
    const claimed = parseStrictMoneyToCents(command.amount);
    if (claimed !== payment.requestedAmountCents) {
      throw paymentError("AMOUNT_TAMPERED", "Payment amount does not match the trusted amount.");
    }
  }
  if (command.billId != null && command.billId !== payment.billId) {
    throw paymentError("BILL_MISMATCH", "Bill does not match the payment.");
  }
  if (command.vendorId != null && command.vendorId !== payment.vendorId) {
    throw paymentError("VENDOR_MISMATCH", "Vendor does not match the payment.");
  }
  assertStableObligation(billPayments(ledger, actor.tenantId, payment.billId), obligationCents);
  return { bill, vendor };
}

function blockTransition(status, action) {
  const block = transitionBlock(status, action);
  if (block === "DUPLICATE_SUBMISSION") {
    throw paymentError("DUPLICATE_SUBMISSION", "This payment has already been submitted.");
  }
  if (block === "INVALID_TRANSITION") {
    throw paymentError(
      "INVALID_TRANSITION",
      "This payment action is not allowed from the current status.",
    );
  }
}

export function createPaymentRequest(ledger, command) {
  assertLedger(ledger);
  rejectUntrustedCommand(command);
  const actor = assertHumanCreator(command.actor);
  const now = assertTimestamp(command.now);
  const bill = requireBill(command.bill, actor);
  const vendor = requireVendor(command.vendor, bill, actor);
  assertVendorRecord(vendor, bill, actor);
  assertBillPayable(bill);
  const currency = assertCurrency(bill, command);
  const amountCents = parseStrictMoneyToCents(command.amount);
  const obligationCents = parseStrictMoneyToCents(bill.amountDue);
  assertClientClaims(command, { amountCents, obligationCents, tenantId: actor.tenantId });
  if (command.billId != null && command.billId !== bill.id) {
    throw paymentError("BILL_MISMATCH", "Bill does not match the payment.");
  }
  if (command.vendorId != null && command.vendorId !== vendor.id) {
    throw paymentError("VENDOR_MISMATCH", "Vendor does not match the payment.");
  }
  const idempotencyKey = assertIdempotencyKey(command.idempotencyKey);
  const notes = assertBoundedText(command.notes, {
    required: false,
    max: 500,
    code: "NOTES_INVALID",
    label: "Notes",
  });

  const existingId = ledger.idempotencyIndex[`${actor.tenantId}:${idempotencyKey}`];
  if (existingId) {
    const existing = ledger.payments[existingId];
    const same =
      existing &&
      existing.tenantId === actor.tenantId &&
      existing.billId === bill.id &&
      existing.vendorId === vendor.id &&
      existing.requestedAmountCents === amountCents &&
      existing.billObligationCents === obligationCents &&
      existing.currency === currency;
    if (!same) {
      throw paymentError(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key was already used for a different payment.",
      );
    }
    return replay(ledger, bill, existing);
  }

  assertExpectedVersion(ledger, command.expectedVersion);
  const existingPayments = billPayments(ledger, actor.tenantId, bill.id);
  assertStableObligation(existingPayments, obligationCents);
  const current = deriveBillEffect(bill, existingPayments);
  if (current.outstandingCents === 0 && current.confirmedCents > 0) {
    throw paymentError("BILL_ALREADY_SETTLED", "This bill has already been settled.");
  }
  if (amountCents > current.availableCents) {
    throw paymentError(
      "AMOUNT_EXCEEDS_AVAILABLE",
      "Payment amount exceeds the available bill balance.",
    );
  }

  const id =
    command.id == null
      ? randomUUID()
      : assertScopeId(command.id, "PAYMENT_ID_INVALID", "Payment");
  if (ledger.payments[id]) {
    throw paymentError("PAYMENT_ID_CONFLICT", "Payment id already exists.");
  }

  const drafted = {
    id,
    tenantId: actor.tenantId,
    billId: bill.id,
    vendorId: vendor.id,
    billObligationCents: obligationCents,
    requestedAmountCents: amountCents,
    confirmedAmountCents: null,
    reversedAmountCents: null,
    currency,
    status: "created",
    reconciliationStatus: "not_applicable",
    reconciliationMismatchCents: null,
    idempotencyKey,
    provider: null,
    externalTransactionId: null,
    createdBy: actor.userId,
    approvedBy: null,
    rejectedBy: null,
    submittedBy: null,
    cancelledBy: null,
    rejectionReason: null,
    cancellationReason: null,
    failure: null,
    notes,
    history: [],
    appliedEventIds: [],
    createdAt: now,
    approvedAt: null,
    rejectedAt: null,
    submittedAt: null,
    acceptedAt: null,
    processingAt: null,
    completedAt: null,
    failedAt: null,
    cancelledAt: null,
    reversedAt: null,
    reconciledAt: null,
  };
  const payment = appendHistory(drafted, {
    at: now,
    action: "create",
    fromStatus: null,
    toStatus: "created",
    actorUserId: actor.userId,
    tenantId: actor.tenantId,
    confirmedAmountCents: null,
    note: notes,
  });
  const nextLedger = storePayment(ledger, payment);
  const effect = buildOperationEffect(
    bill,
    existingPayments,
    billPayments(nextLedger, actor.tenantId, bill.id),
    "create",
  );
  assertNoBalanceChange(effect);
  if (effect.reservedAfterCents - effect.reservedBeforeCents !== amountCents) {
    throw paymentError("BALANCE_INVARIANT", "Payment reservation does not match the request.");
  }
  return { ledger: nextLedger, payment: publicPayment(payment), effect, idempotentReplay: false };
}

function transitionHuman(ledger, command, { action, patch, requirePayable, requireActiveVendor }) {
  assertLedger(ledger);
  rejectUntrustedCommand(command);
  const actor = assertHumanApprover(command.actor);
  assertExpectedVersion(ledger, command.expectedVersion);
  const payment = requirePayment(ledger, actor, command.paymentId);
  const { bill, vendor } = linkedRecords(ledger, command, actor, payment);
  if (requirePayable) assertBillPayable(bill);
  if (requireActiveVendor && vendor.archived === true) {
    throw paymentError("VENDOR_ARCHIVED", "Archived vendors cannot be paid.");
  }
  blockTransition(payment.status, action);
  const now = assertTimestamp(command.now);
  const before = billPayments(ledger, actor.tenantId, payment.billId);
  const patchResult = patch({ actor, now, payment, command });
  const historyNote = patchResult.historyNote || "";
  const fields = { ...patchResult };
  delete fields.historyNote;
  const moved = {
    ...payment,
    ...fields,
    status: TRANSITIONS[payment.status][action],
  };
  const next = appendHistory(moved, {
    at: now,
    action,
    fromStatus: payment.status,
    toStatus: moved.status,
    actorUserId: actor.userId,
    tenantId: actor.tenantId,
    note: historyNote,
  });
  const nextLedger = storePayment(ledger, next);
  const effect = buildOperationEffect(
    bill,
    before,
    billPayments(nextLedger, actor.tenantId, payment.billId),
    action,
  );
  assertNoBalanceChange(effect);
  if (action === "reject" || action === "cancel") {
    if (effect.reservedBeforeCents - effect.reservedAfterCents !== payment.requestedAmountCents) {
      throw paymentError("BALANCE_INVARIANT", "Cancelling a payment did not release its reservation.");
    }
  }
  if (action === "approve" || action === "submit") {
    if (effect.reservedAfterCents !== effect.reservedBeforeCents) {
      throw paymentError("BALANCE_INVARIANT", "Approval changed the reserved amount.");
    }
  }
  return { ledger: nextLedger, payment: publicPayment(next), effect, idempotentReplay: false };
}

export function approvePayment(ledger, command, policy) {
  if (command?.policy != null || command?.separateApproverRequired != null) {
    throw paymentError(
      "UNTRUSTED_SCOPE",
      "Payment scope, policy, and status cannot be taken from the request.",
    );
  }
  approvalPolicyFrom(policy);
  return transitionHuman(ledger, command, {
    action: "approve",
    requirePayable: true,
    requireActiveVendor: true,
    patch({ actor, now, payment }) {
      assertSeparateApprover(actor, payment, policy);
      return { approvedBy: actor.userId, approvedAt: now };
    },
  });
}

export function rejectPayment(ledger, command) {
  rejectUntrustedCommand(command);
  const reason = assertBoundedText(command.rejectionReason, {
    required: true,
    max: 500,
    code: "REJECTION_REASON_REQUIRED",
    label: "Rejection reason",
  });
  return transitionHuman(ledger, command, {
    action: "reject",
    requirePayable: false,
    requireActiveVendor: false,
    patch({ actor, now }) {
      return {
        rejectedBy: actor.userId,
        rejectedAt: now,
        rejectionReason: reason,
        historyNote: reason,
      };
    },
  });
}

export function cancelPayment(ledger, command) {
  rejectUntrustedCommand(command);
  const reason = assertBoundedText(command.cancellationReason, {
    required: false,
    max: 500,
    code: "CANCELLATION_REASON_INVALID",
    label: "Cancellation reason",
  });
  return transitionHuman(ledger, command, {
    action: "cancel",
    requirePayable: false,
    requireActiveVendor: false,
    patch({ actor, now }) {
      return {
        cancelledBy: actor.userId,
        cancelledAt: now,
        cancellationReason: reason,
        historyNote: reason,
      };
    },
  });
}

export function evaluateSubmissionEligibility(ledger, command) {
  assertLedger(ledger);
  rejectUntrustedCommand(command);
  const actor = assertHumanApprover(command.actor);
  const payment = requirePayment(ledger, actor, command.paymentId);
  const { bill, vendor } = linkedRecords(ledger, command, actor, payment);
  const reasons = [];
  const submitBlock = transitionBlock(payment.status, "submit");
  if (submitBlock === "DUPLICATE_SUBMISSION") reasons.push("DUPLICATE_SUBMISSION");
  else if (payment.status !== "approved") reasons.push("PAYMENT_NOT_APPROVED");
  const billStatus = String(bill.status || "").trim().toLowerCase();
  if (billStatus !== "open" && billStatus !== "overdue") {
    reasons.push("BILL_NOT_PAYABLE");
  }
  if (vendor.archived === true) reasons.push("VENDOR_ARCHIVED");
  const others = billPayments(ledger, actor.tenantId, payment.billId).filter(
    (row) => row.id !== payment.id,
  );
  const room = deriveBillEffect(bill, others);
  if (room.outstandingCents === 0 && room.confirmedCents > 0) reasons.push("BILL_ALREADY_SETTLED");
  if (payment.requestedAmountCents > room.availableCents) reasons.push("AMOUNT_EXCEEDS_AVAILABLE");
  return { eligible: reasons.length === 0, reasons };
}

export function submitPayment(ledger, command) {
  const eligibility = evaluateSubmissionEligibility(ledger, command);
  if (eligibility.reasons.includes("DUPLICATE_SUBMISSION")) {
    throw paymentError("DUPLICATE_SUBMISSION", "This payment has already been submitted.");
  }
  if (!eligibility.eligible) {
    throw paymentError("SUBMISSION_NOT_ELIGIBLE", "Payment cannot be submitted.", {
      reasons: eligibility.reasons,
    });
  }
  return transitionHuman(ledger, command, {
    action: "submit",
    requirePayable: true,
    requireActiveVendor: true,
    patch({ actor, now }) {
      return { submittedBy: actor.userId, submittedAt: now };
    },
  });
}

function assertReplayMatches(payment, event) {
  if (event.provider !== payment.provider) {
    throw paymentError("IDEMPOTENCY_CONFLICT", "Provider event does not match the recorded event.");
  }
  if (
    event.externalTransactionId &&
    payment.externalTransactionId &&
    event.externalTransactionId !== payment.externalTransactionId
  ) {
    throw paymentError("IDEMPOTENCY_CONFLICT", "Provider event does not match the recorded event.");
  }
  if (event.type === "completed") {
    const confirmed = parseStrictMoneyToCents(event.confirmedAmount);
    if (confirmed !== payment.confirmedAmountCents) {
      throw paymentError("IDEMPOTENCY_CONFLICT", "Provider event does not match the recorded event.");
    }
  }
}

export function applyVerifiedProviderEvent(ledger, command) {
  assertLedger(ledger);
  rejectUntrustedCommand(command);
  if (!isSealedProviderEvent(command.event)) {
    throw paymentError("EVENT_NOT_VERIFIED", "Provider event is not verified.");
  }
  const actor = assertSystemActor(command.actor);
  const event = command.event;
  if (event.tenantId != null && event.tenantId !== actor.tenantId) {
    throw paymentError("TENANT_MISMATCH", "Tenant mismatch.");
  }
  const payment = requirePayment(ledger, actor, command.paymentId);
  const { bill } = linkedRecords(ledger, command, actor, payment);
  const action = PROVIDER_EVENT_ACTIONS[event.type];
  const eventOwner = ledger.providerEventIndex[`${actor.tenantId}:${event.id}`];
  if (eventOwner && eventOwner !== payment.id) {
    throw paymentError("DUPLICATE_PROVIDER_EVENT", "Provider event is already recorded.");
  }
  if (eventOwner === payment.id || payment.appliedEventIds.includes(event.id)) {
    assertReplayMatches(payment, event);
    const result = replay(ledger, bill, payment);
    return { ...result, duplicateEvent: true };
  }

  assertExpectedVersion(ledger, command.expectedVersion);
  blockTransition(payment.status, action);
  if (EXTERNAL_REQUIRED.has(action) && !event.externalTransactionId) {
    throw paymentError("EXTERNAL_ID_REQUIRED", "External transaction id is required.");
  }
  if (
    payment.externalTransactionId &&
    event.externalTransactionId &&
    event.externalTransactionId !== payment.externalTransactionId
  ) {
    throw paymentError("EXTERNAL_ID_MISMATCH", "External transaction id does not match.");
  }
  if (payment.provider && payment.provider !== event.provider) {
    throw paymentError("PROVIDER_MISMATCH", "Provider does not match the payment.");
  }

  let confirmedAmountCents = null;
  if (action === "provider_completed") {
    confirmedAmountCents = parseStrictMoneyToCents(event.confirmedAmount);
    if (confirmedAmountCents > payment.requestedAmountCents) {
      throw paymentError(
        "EVENT_AMOUNT_INVALID",
        "Confirmed amount cannot exceed the requested amount.",
      );
    }
  }

  let failure = payment.failure;
  if (action === "provider_failed") {
    const message = assertBoundedText(event.failureMessage, {
      required: true,
      max: 500,
      code: "FAILURE_INFO_REQUIRED",
      label: "Failure message",
    });
    const code = assertBoundedText(event.failureCode, {
      required: false,
      max: 80,
      code: "FAILURE_INFO_REQUIRED",
      label: "Failure code",
    });
    failure = { code, message };
  }

  const now = assertTimestamp(command.now);
  const before = billPayments(ledger, actor.tenantId, payment.billId);
  const stamp =
    action === "provider_accepted"
      ? { acceptedAt: now }
      : action === "provider_processing"
        ? { processingAt: now }
        : action === "provider_completed"
          ? {
              completedAt: now,
              confirmedAmountCents,
              reconciliationStatus: "pending",
            }
          : action === "provider_failed"
            ? { failedAt: now, failure }
            : action === "provider_reversed"
              ? {
                  reversedAt: now,
                  reversedAmountCents: payment.confirmedAmountCents,
                  reconciliationStatus: "not_applicable",
                  reconciliationMismatchCents: null,
                  reconciledAt: null,
                }
              : { cancelledAt: now, cancelledBy: actor.userId };

  const moved = {
    ...payment,
    ...stamp,
    provider: event.provider,
    externalTransactionId: event.externalTransactionId || payment.externalTransactionId,
    status: TRANSITIONS[payment.status][action],
  };
  const next = appendHistory(moved, {
    at: now,
    action,
    fromStatus: payment.status,
    toStatus: moved.status,
    actorUserId: actor.userId,
    tenantId: actor.tenantId,
    confirmedAmountCents,
    eventId: event.id,
    note: failure?.message || "",
  });
  const nextLedger = storePayment(ledger, next, {
    externalTransactionId: event.externalTransactionId || null,
    providerEventId: event.id,
  });
  const effect = buildOperationEffect(
    bill,
    before,
    billPayments(nextLedger, actor.tenantId, payment.billId),
    action,
  );

  if (action === "provider_completed") {
    if (effect.balanceDeltaCents !== -confirmedAmountCents || effect.billStatusWrite !== null) {
      throw paymentError("BALANCE_INVARIANT", "Completion did not reduce the balance by the confirmed amount.");
    }
  } else if (action === "provider_reversed") {
    if (
      effect.balanceDeltaCents !== payment.confirmedAmountCents ||
      effect.operationMarksPaid ||
      effect.billStatusWrite !== null
    ) {
      throw paymentError("BALANCE_INVARIANT", "Reversal did not restore the confirmed amount.");
    }
  } else {
    assertNoBalanceChange(effect);
  }

  return {
    ledger: nextLedger,
    payment: publicPayment(next),
    effect,
    idempotentReplay: false,
    duplicateEvent: false,
  };
}

export function reconcilePayment(ledger, command) {
  assertLedger(ledger);
  rejectUntrustedCommand(command);
  const actor = assertHumanApprover(command.actor);
  assertExpectedVersion(ledger, command.expectedVersion);
  const payment = requirePayment(ledger, actor, command.paymentId);
  const { bill } = linkedRecords(ledger, command, actor, payment);
  blockTransition(payment.status, "reconcile");
  const statementCents = parseStrictMoneyToCents(command.statementAmount, { allowZero: true });
  const mismatchCents = statementCents - payment.confirmedAmountCents;
  const outcome = mismatchCents === 0 ? "reconciled" : "mismatch";

  if (payment.reconciliationStatus === "reconciled" && outcome !== "reconciled") {
    throw paymentError(
      "RECONCILIATION_INVALID",
      "A reconciled payment cannot be changed to a mismatch.",
    );
  }
  if (
    payment.reconciliationStatus === outcome &&
    (outcome === "reconciled" || payment.reconciliationMismatchCents === mismatchCents)
  ) {
    const result = replay(ledger, bill, payment);
    return { ...result, duplicateEvent: false };
  }

  const now = assertTimestamp(command.now);
  const before = billPayments(ledger, actor.tenantId, payment.billId);
  const moved = {
    ...payment,
    reconciliationStatus: outcome,
    reconciliationMismatchCents: outcome === "mismatch" ? mismatchCents : 0,
    reconciledAt: outcome === "reconciled" ? now : payment.reconciledAt,
    status: "completed",
  };
  const next = appendHistory(moved, {
    at: now,
    action: "reconcile",
    fromStatus: "completed",
    toStatus: "completed",
    actorUserId: actor.userId,
    tenantId: actor.tenantId,
    note: outcome,
  });
  const nextLedger = storePayment(ledger, next);
  const effect = buildOperationEffect(
    bill,
    before,
    billPayments(nextLedger, actor.tenantId, payment.billId),
    "reconcile",
  );
  assertNoBalanceChange(effect);
  return { ledger: nextLedger, payment: publicPayment(next), effect, idempotentReplay: false };
}

export function getPaymentForTenant(ledger, actorInput, paymentId) {
  assertLedger(ledger);
  const actor = assertHumanReader(actorInput);
  return publicPayment(requirePayment(ledger, actor, paymentId));
}

export function listPaymentsForBill(ledger, actorInput, billInput) {
  assertLedger(ledger);
  const actor = assertHumanReader(actorInput);
  const bill = requireBill(billInput, actor);
  return billPayments(ledger, actor.tenantId, bill.id)
    .slice()
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
    .map(publicPayment);
}

export { deriveBillEffect };
