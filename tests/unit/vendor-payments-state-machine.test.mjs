import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PAYMENT_ACTIONS,
  PAYMENT_STATUSES,
  VendorPaymentError,
  applyVerifiedProviderEvent,
  assertExternalTransactionId,
  assertScopeId,
  approvePayment,
  cancelPayment,
  centsToDecimal,
  createPaymentLedger,
  createPaymentRequest,
  deriveBillEffect,
  evaluateSubmissionEligibility,
  getPaymentForTenant,
  isSealedProviderEvent,
  isTransitionAllowed,
  listPaymentsForBill,
  parseStrictMoneyToCents,
  reconcilePayment,
  rejectPayment,
  sealVerifiedProviderEvent,
  submitPayment,
} from "../../src/lib/vendor-payments/index.js";

const NOW = "2026-12-11T15:04:00.000Z";

const actorA = { userId: "user-owner-a", tenantId: "tenant-a", role: "owner" };
const adminA = { userId: "user-admin-a", tenantId: "tenant-a", role: "admin" };
const workerA = { userId: "user-worker-a", tenantId: "tenant-a", role: "worker" };
const viewerA = { userId: "user-viewer-a", tenantId: "tenant-a", role: "viewer" };
const contractorA = { userId: "user-contractor-a", tenantId: "tenant-a", role: "contractor" };
const superA = { userId: "user-super-a", tenantId: "tenant-a", role: "super_admin" };
const actorB = { userId: "user-owner-b", tenantId: "tenant-b", role: "owner" };
const systemA = { userId: "vendor-payments-system", tenantId: "tenant-a", source: "system" };

function bill(overrides = {}) {
  return {
    id: "bill-1",
    tenantId: "tenant-a",
    vendorId: "vendor-1",
    amountDue: "100.00",
    status: "open",
    currency: "USD",
    ...overrides,
  };
}

function vendor(overrides = {}) {
  return {
    id: "vendor-1",
    tenantId: "tenant-a",
    archived: false,
    ...overrides,
  };
}

function expectCode(run, codes) {
  const accepted = Array.isArray(codes) ? codes : [codes];
  assert.throws(run, (error) => {
    assert.ok(error instanceof VendorPaymentError, error && error.message);
    assert.ok(accepted.includes(error.code), `${error.code}: ${error.message}`);
    return true;
  });
}

function request(ledger, overrides = {}) {
  const currentBill = overrides.bill || bill();
  const currentVendor = overrides.vendor || vendor();
  const currentActor = overrides.actor || actorA;
  return createPaymentRequest(ledger, {
    actor: currentActor,
    bill: currentBill,
    vendor: currentVendor,
    amount: overrides.amount || "100.00",
    idempotencyKey: overrides.idempotencyKey || "idem-0001",
    id: overrides.id || "pay-1",
    now: overrides.now || NOW,
    notes: overrides.notes,
    clientTenantId: overrides.clientTenantId,
    clientAmount: overrides.clientAmount,
    claimedBillAmount: overrides.claimedBillAmount,
    expectedVersion: overrides.expectedVersion,
    billId: overrides.billId,
    vendorId: overrides.vendorId,
  });
}

function providerEvent(type, id, overrides = {}) {
  return sealVerifiedProviderEvent({
    id,
    type,
    provider: "sandbox",
    verified: true,
    externalTransactionId: "ext-pay-1",
    ...overrides,
  });
}

function applyEvent(ledger, paymentId, event, overrides = {}) {
  return applyVerifiedProviderEvent(ledger, {
    actor: overrides.actor || systemA,
    bill: overrides.bill || bill(),
    vendor: overrides.vendor || vendor(),
    paymentId,
    now: overrides.now || NOW,
    expectedVersion: overrides.expectedVersion,
    event,
  });
}

function reach(status) {
  let result = request(createPaymentLedger());
  const paymentId = "pay-1";
  const context = { bill: bill(), vendor: vendor() };

  const command = () => ({
    actor: actorA,
    bill: context.bill,
    vendor: context.vendor,
    paymentId,
    now: NOW,
  });

  const approve = () => {
    result = approvePayment(result.ledger, command());
  };
  const submit = () => {
    result = submitPayment(result.ledger, command());
  };
  const accept = () => {
    result = applyEvent(result.ledger, paymentId, providerEvent("accepted", "evt-accept"));
  };
  const process = () => {
    result = applyEvent(result.ledger, paymentId, providerEvent("processing", "evt-process"));
  };
  const complete = () => {
    result = applyEvent(
      result.ledger,
      paymentId,
      providerEvent("completed", "evt-complete", { confirmedAmount: "100.00" }),
    );
  };

  if (status === "created") return { ...context, ledger: result.ledger, paymentId, result };
  if (status === "rejected") {
    result = rejectPayment(result.ledger, { ...command(), rejectionReason: "Duplicate invoice" });
    return { ...context, ledger: result.ledger, paymentId, result };
  }
  if (status === "cancelled") {
    result = cancelPayment(result.ledger, { ...command(), cancellationReason: "Wrong vendor" });
    return { ...context, ledger: result.ledger, paymentId, result };
  }

  approve();
  if (status === "approved") return { ...context, ledger: result.ledger, paymentId, result };
  if (status === "submitted") {
    submit();
    return { ...context, ledger: result.ledger, paymentId, result };
  }
  if (status === "failed") {
    submit();
    result = applyEvent(
      result.ledger,
      paymentId,
      providerEvent("failed", "evt-fail", { failureMessage: "Bank rejected the transfer" }),
    );
    return { ...context, ledger: result.ledger, paymentId, result };
  }

  submit();
  accept();
  if (status === "accepted") return { ...context, ledger: result.ledger, paymentId, result };
  process();
  if (status === "processing") return { ...context, ledger: result.ledger, paymentId, result };
  complete();
  if (status === "completed") return { ...context, ledger: result.ledger, paymentId, result };
  result = applyEvent(result.ledger, paymentId, providerEvent("reversed", "evt-reverse"));
  assert.equal(status, "reversed");
  return { ...context, ledger: result.ledger, paymentId, result };
}

function applyAction(reached, action) {
  const command = {
    actor: actorA,
    bill: reached.bill,
    vendor: reached.vendor,
    paymentId: reached.paymentId,
    now: NOW,
    rejectionReason: "Not approved",
    cancellationReason: "Stop",
  };
  if (action === "approve") return approvePayment(reached.ledger, command);
  if (action === "reject") return rejectPayment(reached.ledger, command);
  if (action === "cancel") return cancelPayment(reached.ledger, command);
  if (action === "submit") return submitPayment(reached.ledger, command);
  if (action === "reconcile") {
    return reconcilePayment(reached.ledger, { ...command, statementAmount: "100.00" });
  }
  const typeByAction = {
    provider_accepted: "accepted",
    provider_processing: "processing",
    provider_completed: "completed",
    provider_failed: "failed",
    provider_reversed: "reversed",
    provider_cancelled: "cancelled",
  };
  return applyEvent(
    reached.ledger,
    reached.paymentId,
    providerEvent(typeByAction[action], `evt-${action}`, {
      confirmedAmount: "100.00",
      failureMessage: "declined",
    }),
  );
}

describe("vendor payment money", () => {
  it("parses canonical amounts into cents and rejects ambiguous input", () => {
    assert.equal(parseStrictMoneyToCents("10.00"), 1000);
    assert.equal(parseStrictMoneyToCents("10.1"), 1010);
    assert.equal(parseStrictMoneyToCents("10.10"), 1010);
    assert.equal(parseStrictMoneyToCents(10.1), 1010);
    assert.equal(parseStrictMoneyToCents("0.01"), 1);
    assert.equal(parseStrictMoneyToCents("0.00", { allowZero: true }), 0);
    assert.equal(centsToDecimal(3450), "34.50");
    for (const value of ["", "0", "-1", "10.001", "1,000.00", 10.005, null, "USD 10"]) {
      expectCode(() => parseStrictMoneyToCents(value), "AMOUNT_INVALID");
    }
    expectCode(() => parseStrictMoneyToCents("10000000000.00"), "AMOUNT_INVALID");
  });
});

describe("vendor payment state machine", () => {
  it("does not mutate the ledger or the bill when a request is created", () => {
    const ledger = createPaymentLedger();
    const beforeLedger = structuredClone(ledger);
    const currentBill = bill();
    const beforeBill = structuredClone(currentBill);
    const created = request(ledger, { bill: currentBill, notes: "Mulch invoice" });

    assert.deepEqual(ledger, beforeLedger);
    assert.deepEqual(currentBill, beforeBill);
    assert.equal(created.payment.status, "created");
    assert.equal(created.payment.confirmedAmountCents, null);
    assert.equal(created.effect.billStatusWrite, null);
    assert.equal(created.effect.operationMarksPaid, false);
    assert.equal(created.effect.balanceDeltaCents, 0);
    assert.equal(created.effect.outstandingCents, 10000);
    assert.equal(created.effect.reservedCents, 10000);
    assert.equal(created.effect.obligationSignal, "unpaid");
    assert.equal(created.payment.history[0].action, "create");
    assert.equal(created.payment.history[0].tenantId, "tenant-a");
    assert.equal(created.payment.createdBy, actorA.userId);
  });

  for (const [from, action, to, delta, marksPaid] of [
    ["created", "approve", "approved", 0, false],
    ["created", "reject", "rejected", 0, false],
    ["created", "cancel", "cancelled", 0, false],
    ["approved", "submit", "submitted", 0, false],
    ["approved", "cancel", "cancelled", 0, false],
    ["submitted", "provider_accepted", "accepted", 0, false],
    ["submitted", "provider_failed", "failed", 0, false],
    ["submitted", "provider_cancelled", "cancelled", 0, false],
    ["submitted", "cancel", "cancelled", 0, false],
    ["accepted", "provider_processing", "processing", 0, false],
    ["accepted", "provider_failed", "failed", 0, false],
    ["accepted", "provider_cancelled", "cancelled", 0, false],
    ["processing", "provider_completed", "completed", -10000, true],
    ["processing", "provider_failed", "failed", 0, false],
    ["processing", "provider_cancelled", "cancelled", 0, false],
    ["completed", "provider_reversed", "reversed", 10000, false],
    ["completed", "reconcile", "completed", 0, false],
  ]) {
    it(`allows ${action} from ${from} to ${to}`, () => {
      const reached = reach(from);
      const beforeBill = structuredClone(reached.bill);
      const moved = applyAction(reached, action);
      assert.equal(moved.payment.status, to);
      assert.equal(moved.effect.balanceDeltaCents, delta);
      assert.equal(moved.effect.operationMarksPaid, marksPaid);
      assert.equal(moved.effect.billStatusWrite, null);
      assert.deepEqual(reached.bill, beforeBill);
      assert.equal(moved.payment.history.at(-1).fromStatus, from);
      assert.equal(moved.payment.history.at(-1).toStatus, to);
      assert.equal(moved.payment.history.at(-1).tenantId, "tenant-a");
      if (to !== "completed") {
        assert.notEqual(moved.payment.status, "completed");
      }
    });
  }

  for (const status of PAYMENT_STATUSES) {
    for (const action of PAYMENT_ACTIONS) {
      if (isTransitionAllowed(status, action)) continue;
      it(`rejects ${action} from ${status}`, () => {
        const reached = reach(status);
        const version = reached.ledger.version;
        expectCode(() => applyAction(reached, action), [
          "INVALID_TRANSITION",
          "DUPLICATE_SUBMISSION",
          "SUBMISSION_NOT_ELIGIBLE",
        ]);
        assert.equal(reached.ledger.version, version);
        assert.equal(reached.ledger.payments["pay-1"].status, status);
      });
    }
  }

  it("keeps approval and submission from marking a bill paid", () => {
    const created = request(createPaymentLedger());
    const currentBill = bill();
    const approved = approvePayment(created.ledger, {
      actor: actorA,
      bill: currentBill,
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    const submitted = submitPayment(approved.ledger, {
      actor: actorA,
      bill: currentBill,
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    assert.equal(currentBill.status, "open");
    assert.equal(approved.effect.operationMarksPaid, false);
    assert.equal(submitted.effect.operationMarksPaid, false);
    assert.equal(submitted.effect.outstandingCents, 10000);
    assert.equal(submitted.payment.confirmedAmountCents, null);
    assert.deepEqual(
      submitted.payment.history.map((entry) => entry.action),
      ["create", "approve", "submit"],
    );
  });
});

describe("vendor payment integrity", () => {
  it("replays the same idempotency key and rejects a different payload", () => {
    const created = request(createPaymentLedger(), { notes: "first" });
    const replayed = request(created.ledger, {
      notes: "retry comment",
      expectedVersion: 0,
      clientTenantId: "tenant-a",
      clientAmount: "100.00",
    });
    assert.equal(replayed.idempotentReplay, true);
    assert.equal(replayed.ledger, created.ledger);
    assert.equal(replayed.payment.id, "pay-1");
    assert.equal(replayed.effect.operationMarksPaid, false);
    assert.equal(Object.keys(created.ledger.payments).length, 1);

    expectCode(
      () => request(created.ledger, { amount: "90.00" }),
      "IDEMPOTENCY_CONFLICT",
    );
    expectCode(
      () => request(created.ledger, { bill: bill({ id: "bill-2" }) }),
      "IDEMPOTENCY_CONFLICT",
    );
    assert.equal(created.ledger.version, 1);
  });

  it("keeps idempotency keys inside the tenant", () => {
    const created = request(createPaymentLedger());
    const other = request(created.ledger, {
      actor: actorB,
      bill: bill({ tenantId: "tenant-b" }),
      vendor: vendor({ tenantId: "tenant-b" }),
      id: "pay-b",
    });
    assert.equal(other.payment.tenantId, "tenant-b");
    assert.equal(other.payment.idempotencyKey, "idem-0001");
    assert.notEqual(other.payment.id, created.payment.id);
    assert.equal(Object.keys(other.ledger.payments).length, 2);
  });

  it("rejects a second completion and replays the original event", () => {
    const processing = reach("processing");
    const event = providerEvent("completed", "evt-complete", { confirmedAmount: "100.00" });
    const completed = applyEvent(processing.ledger, "pay-1", event);
    assert.equal(completed.effect.operationMarksPaid, true);
    assert.equal(completed.effect.outstandingCents, 0);

    const duplicate = applyEvent(completed.ledger, "pay-1", event, { expectedVersion: 0 });
    assert.equal(duplicate.duplicateEvent, true);
    assert.equal(duplicate.idempotentReplay, true);
    assert.equal(duplicate.ledger, completed.ledger);
    assert.equal(duplicate.effect.balanceDeltaCents, 0);
    assert.equal(duplicate.effect.operationMarksPaid, false);
    assert.equal(duplicate.payment.history.length, completed.payment.history.length);

    const tampered = providerEvent("completed", "evt-complete", { confirmedAmount: "10.00" });
    expectCode(() => applyEvent(completed.ledger, "pay-1", tampered), "IDEMPOTENCY_CONFLICT");
    expectCode(
      () =>
        applyEvent(
          completed.ledger,
          "pay-1",
          providerEvent("completed", "evt-complete-2", { confirmedAmount: "100.00" }),
        ),
      "INVALID_TRANSITION",
    );
    assert.equal(completed.ledger.payments["pay-1"].confirmedAmountCents, 10000);
    assert.equal(deriveBillEffect(bill(), Object.values(completed.ledger.payments)).outstandingCents, 0);
  });

  it("reduces a partial confirmation only by the confirmed amount", () => {
    let result = request(createPaymentLedger(), { amount: "50.00" });
    result = approvePayment(result.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    result = submitPayment(result.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    result = applyEvent(result.ledger, "pay-1", providerEvent("accepted", "evt-a1"));
    result = applyEvent(result.ledger, "pay-1", providerEvent("processing", "evt-p1"));
    result = applyEvent(
      result.ledger,
      "pay-1",
      providerEvent("completed", "evt-c1", { confirmedAmount: "30.00" }),
    );

    assert.equal(result.payment.requestedAmountCents, 5000);
    assert.equal(result.payment.confirmedAmountCents, 3000);
    assert.equal(result.effect.balanceDeltaCents, -3000);
    assert.equal(result.effect.outstandingCents, 7000);
    assert.equal(result.effect.operationMarksPaid, false);
    assert.equal(result.effect.obligationSignal, "partially_paid");
    assert.equal(result.effect.billStatusWrite, null);
    assert.equal(centsToDecimal(result.effect.outstandingCents), "70.00");

    const remainder = request(result.ledger, {
      amount: "70.00",
      idempotencyKey: "idem-0002",
      id: "pay-2",
    });
    assert.equal(remainder.effect.outstandingCents, 7000);
    expectCode(
      () =>
        request(result.ledger, {
          amount: "70.01",
          idempotencyKey: "idem-0003",
          id: "pay-3",
        }),
      "AMOUNT_EXCEEDS_AVAILABLE",
    );
  });

  it("settles a bill only when confirmed payments cover the obligation", () => {
    let ledger = createPaymentLedger();
    const first = request(ledger, { amount: "40.00" });
    ledger = walkToCompleted(first.ledger, "pay-1", "40.00", "evt-a", "ext-a").ledger;
    let effect = deriveBillEffect(bill(), Object.values(ledger.payments));
    assert.equal(effect.outstandingCents, 6000);
    assert.equal(effect.obligationSignal, "partially_paid");

    const second = request(ledger, { amount: "60.00", idempotencyKey: "idem-0002", id: "pay-2" });
    const settled = walkToCompleted(second.ledger, "pay-2", "60.00", "evt-b", "ext-b");
    effect = settled.effect;
    assert.equal(effect.outstandingCents, 0);
    assert.equal(effect.operationMarksPaid, true);
    assert.equal(effect.obligationSignal, "paid");
    assert.equal(effect.billStatusWrite, null);
    assert.equal(bill().status, "open");
    expectCode(
      () => request(settled.ledger, { amount: "0.01", idempotencyKey: "idem-0003", id: "pay-3" }),
      "BILL_ALREADY_SETTLED",
    );
  });

  it("releases the balance after failure, rejection, and cancellation", () => {
    const failed = reach("failed");
    assert.equal(failed.ledger.payments["pay-1"].confirmedAmountCents, null);
    assert.equal(failed.ledger.payments["pay-1"].failure.message, "Bank rejected the transfer");
    assert.equal(deriveBillEffect(bill(), Object.values(failed.ledger.payments)).outstandingCents, 10000);
    assert.equal(deriveBillEffect(bill(), Object.values(failed.ledger.payments)).availableCents, 10000);

    const rejected = reach("rejected");
    assert.equal(rejected.ledger.payments["pay-1"].rejectionReason, "Duplicate invoice");
    assert.equal(
      rejected.ledger.payments["pay-1"].history.map((entry) => entry.action).join(","),
      "create,reject",
    );
    const replacement = request(rejected.ledger, { idempotencyKey: "idem-0002", id: "pay-2" });
    assert.equal(replacement.payment.status, "created");
    assert.equal(replacement.effect.outstandingCents, 10000);

    const cancelled = reach("cancelled");
    assert.equal(deriveBillEffect(bill(), Object.values(cancelled.ledger.payments)).reservedCents, 0);
    assert.equal(deriveBillEffect(bill(), Object.values(cancelled.ledger.payments)).outstandingCents, 10000);
  });

  it("ignores a confirmed amount on a failure event", () => {
    const processing = reach("processing");
    const failed = applyEvent(
      processing.ledger,
      "pay-1",
      providerEvent("failed", "evt-fail-amount", {
        confirmedAmount: "100.00",
        failureMessage: "Returned",
      }),
    );
    assert.equal(failed.payment.status, "failed");
    assert.equal(failed.payment.confirmedAmountCents, null);
    assert.equal(failed.effect.balanceDeltaCents, 0);
    assert.equal(failed.effect.outstandingCents, 10000);
    assert.equal(failed.effect.operationMarksPaid, false);
  });

  it("restores a reversed payment and allows the bill to be paid again", () => {
    const reversed = reach("reversed");
    const effect = deriveBillEffect(bill(), Object.values(reversed.ledger.payments));
    assert.equal(effect.outstandingCents, 10000);
    assert.equal(effect.confirmedCents, 0);
    assert.equal(effect.obligationSignal, "unpaid");
    const again = request(reversed.ledger, { idempotencyKey: "idem-0002", id: "pay-2" });
    assert.equal(again.payment.status, "created");
    assert.equal(again.effect.availableCents, 0);
  });

  it("does not let overlapping in-flight requests exceed the bill", () => {
    const first = request(createPaymentLedger(), { amount: "60.00" });
    const second = request(first.ledger, { amount: "40.00", idempotencyKey: "idem-0002", id: "pay-2" });
    assert.equal(second.effect.reservedCents, 10000);
    assert.equal(second.effect.availableCents, 0);
    expectCode(
      () => request(second.ledger, { amount: "0.01", idempotencyKey: "idem-0003", id: "pay-3" }),
      "AMOUNT_EXCEEDS_AVAILABLE",
    );
    expectCode(
      () => request(createPaymentLedger(), { amount: "100.01" }),
      "AMOUNT_EXCEEDS_AVAILABLE",
    );
  });

  it("rejects a stale ledger version for a second concurrent request", () => {
    const ledger = createPaymentLedger();
    const first = request(ledger, { amount: "40.00", expectedVersion: 0 });
    expectCode(
      () =>
        request(first.ledger, {
          amount: "40.00",
          idempotencyKey: "idem-0002",
          id: "pay-2",
          expectedVersion: 0,
        }),
      "CONCURRENT_MODIFICATION",
    );
    assert.equal(first.ledger.payments["pay-2"], undefined);
    assert.equal(first.ledger.version, 1);
    const sequential = request(first.ledger, {
      amount: "40.00",
      idempotencyKey: "idem-0002",
      id: "pay-2",
    });
    assert.equal(sequential.payment.id, "pay-2");
    assert.equal(sequential.effect.reservedCents, 8000);
  });

  it("tracks reserved and outstanding balances across a mixed lifecycle", () => {
    let ledger = createPaymentLedger();
    const largeBill = bill({ amountDue: "200.00" });
    let current = request(ledger, { amount: "80.00", bill: largeBill });
    assert.equal(current.effect.outstandingCents, 20000);
    assert.equal(current.effect.reservedCents, 8000);
    assert.equal(current.effect.availableCents, 12000);

    current = walkToCompleted(current.ledger, "pay-1", "80.00", "evt-mix", "ext-mix", largeBill);
    assert.equal(current.effect.outstandingCents, 12000);
    assert.equal(current.effect.reservedCents, 0);
    assert.equal(current.effect.balanceDeltaCents, -8000);
    ledger = current.ledger;

    const doomed = request(ledger, {
      amount: "50.00",
      idempotencyKey: "idem-0002",
      id: "pay-2",
      bill: largeBill,
    });
    const failed = applyEvent(
      submitApproved(doomed.ledger, "pay-2", largeBill).ledger,
      "pay-2",
      providerEvent("failed", "evt-mix-fail", {
        externalTransactionId: "ext-mix-fail",
        failureMessage: "Account closed",
      }),
      { bill: largeBill },
    );
    assert.equal(failed.effect.outstandingCents, 12000);
    assert.equal(failed.effect.balanceDeltaCents, 0);

    const rejected = request(failed.ledger, {
      amount: "30.00",
      idempotencyKey: "idem-0003",
      id: "pay-3",
      bill: largeBill,
    });
    const rejection = rejectPayment(rejected.ledger, {
      actor: actorA,
      bill: largeBill,
      vendor: vendor(),
      paymentId: "pay-3",
      now: NOW,
      rejectionReason: "Wrong amount",
    });
    assert.equal(rejection.effect.outstandingCents, 12000);
    assert.equal(rejection.effect.reservedCents, 0);

    const finalRequest = request(rejection.ledger, {
      amount: "120.00",
      idempotencyKey: "idem-0004",
      id: "pay-4",
      bill: largeBill,
    });
    const settled = walkToCompleted(
      finalRequest.ledger,
      "pay-4",
      "120.00",
      "evt-mix-final",
      "ext-mix-final",
      largeBill,
    );
    assert.equal(settled.effect.outstandingCents, 0);
    assert.equal(settled.effect.confirmedCents, 20000);
    assert.equal(settled.effect.operationMarksPaid, true);
  });
});

describe("vendor payment reconciliation", () => {
  it("records a match, a mismatch, and a repeated match without moving the balance", () => {
    const completed = reach("completed");
    const matched = reconcilePayment(completed.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
      statementAmount: "100.00",
    });
    assert.equal(matched.payment.status, "completed");
    assert.equal(matched.payment.reconciliationStatus, "reconciled");
    assert.equal(matched.effect.balanceDeltaCents, 0);
    assert.equal(matched.effect.outstandingCents, 0);
    assert.equal(matched.effect.operationMarksPaid, false);

    const again = reconcilePayment(matched.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
      statementAmount: "100.00",
    });
    assert.equal(again.idempotentReplay, true);
    assert.equal(again.ledger, matched.ledger);

    expectCode(
      () =>
        reconcilePayment(matched.ledger, {
          actor: actorA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
          statementAmount: "90.00",
        }),
      "RECONCILIATION_INVALID",
    );

    const pending = reach("completed");
    const mismatch = reconcilePayment(pending.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
      statementAmount: "90.00",
    });
    assert.equal(mismatch.payment.reconciliationStatus, "mismatch");
    assert.equal(mismatch.payment.reconciliationMismatchCents, -1000);
    assert.equal(mismatch.effect.outstandingCents, 0);
    assert.equal(mismatch.payment.confirmedAmountCents, 10000);

    const repaired = reconcilePayment(mismatch.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
      statementAmount: "100.00",
    });
    assert.equal(repaired.payment.reconciliationStatus, "reconciled");
    assert.equal(repaired.effect.balanceDeltaCents, 0);
  });

  it("rejects reconciliation before completion", () => {
    expectCode(
      () =>
        reconcilePayment(reach("approved").ledger, {
          actor: actorA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
          statementAmount: "100.00",
        }),
      "INVALID_TRANSITION",
    );
  });
});

describe("vendor payment security", () => {
  it("rejects untrusted scope, status, and amount fields", () => {
    const ledger = createPaymentLedger();
    for (const field of [
      "tenantId",
      "policy",
      "separateApproverRequired",
      "verified",
      "markPaid",
      "billStatus",
      "status",
      "confirmedAmount",
      "provider",
    ]) {
      expectCode(
        () =>
          createPaymentRequest(ledger, {
            actor: actorA,
            bill: bill(),
            vendor: vendor(),
            amount: "10.00",
            idempotencyKey: "idem-0099",
            id: "pay-x",
            now: NOW,
            [field]: field === "markPaid" ? true : "paid",
          }),
        "UNTRUSTED_SCOPE",
      );
    }
    assert.equal(ledger.version, 0);

    const created = request(createPaymentLedger());
    expectCode(
      () =>
        approvePayment(
          created.ledger,
          {
            actor: actorA,
            bill: bill(),
            vendor: vendor(),
            paymentId: "pay-1",
            now: NOW,
            markPaid: true,
          },
          { separateApproverRequired: false },
        ),
      "UNTRUSTED_SCOPE",
    );
    assert.equal(created.ledger.payments["pay-1"].status, "created");
    expectCode(
      () => request(createPaymentLedger(), { clientTenantId: "tenant-b" }),
      "TENANT_MISMATCH",
    );
    expectCode(
      () => request(createPaymentLedger(), { claimedBillAmount: "1.00" }),
      "AMOUNT_TAMPERED",
    );
    expectCode(
      () => request(createPaymentLedger(), { amount: "25.00", clientAmount: "10.00" }),
      "AMOUNT_TAMPERED",
    );
    expectCode(
      () =>
        approvePayment(created.ledger, {
          actor: actorA,
          bill: bill({ amountDue: "1.00" }),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
        }),
      "AMOUNT_TAMPERED",
    );
    expectCode(
      () =>
        approvePayment(created.ledger, {
          actor: actorA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
          amount: "1.00",
        }),
      "AMOUNT_TAMPERED",
    );
    assert.equal(created.ledger.payments["pay-1"].status, "created");
  });

  it("isolates tenants on read, write, and balance calculations", () => {
    const created = request(createPaymentLedger());
    expectCode(() => getPaymentForTenant(created.ledger, actorB, "pay-1"), "NOT_FOUND");
    expectCode(
      () =>
        approvePayment(created.ledger, {
          actor: actorB,
          bill: bill({ tenantId: "tenant-b" }),
          vendor: vendor({ tenantId: "tenant-b" }),
          paymentId: "pay-1",
          now: NOW,
        }),
      "NOT_FOUND",
    );
    const hidden = listPaymentsForBill(created.ledger, actorB, bill({ tenantId: "tenant-b" }));
    assert.deepEqual(hidden, []);
    const listed = listPaymentsForBill(created.ledger, actorB, bill({ tenantId: "tenant-b", id: "bill-9" }));
    assert.deepEqual(listed, []);
    assert.equal(listPaymentsForBill(created.ledger, actorA, bill()).length, 1);
    expectCode(
      () =>
        request(created.ledger, {
          actor: actorA,
          bill: bill({ tenantId: "tenant-b" }),
          id: "pay-cross",
          idempotencyKey: "idem-0008",
        }),
      "TENANT_MISMATCH",
    );
    expectCode(
      () =>
        request(created.ledger, {
          actor: actorB,
          bill: bill({ tenantId: "tenant-b" }),
          vendor: vendor({ tenantId: "tenant-b" }),
          id: "pay-1",
          idempotencyKey: "idem-0008",
        }),
      "PAYMENT_ID_CONFLICT",
    );
    expectCode(
      () =>
        deriveBillEffect(bill(), [
          {
            ...created.payment,
            tenantId: "tenant-b",
          },
        ]),
      "TENANT_MISMATCH",
    );
    const error = (() => {
      try {
        getPaymentForTenant(created.ledger, actorB, "pay-1");
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    assert.equal(error.message, "Payment not found.");
    assert.equal(error.details, undefined);
  });

  it("enforces creator, approver, and system roles", () => {
    expectCode(() => request(createPaymentLedger(), { actor: viewerA }), "FORBIDDEN");
    expectCode(
      () => request(createPaymentLedger(), { actor: { userId: "user-x", tenantId: "tenant-a", role: "billing" } }),
      "FORBIDDEN",
    );
    expectCode(() => request(createPaymentLedger(), { actor: systemA }), "FORBIDDEN");
    const workerRequest = request(createPaymentLedger(), { actor: workerA });
    expectCode(
      () =>
        approvePayment(workerRequest.ledger, {
          actor: workerA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
        }),
      "FORBIDDEN",
    );
    const contractorRequest = request(createPaymentLedger(), { actor: contractorA, id: "pay-c", idempotencyKey: "idem-0004" });
    expectCode(
      () =>
        approvePayment(contractorRequest.ledger, {
          actor: contractorA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-c",
          now: NOW,
        }),
      "FORBIDDEN",
    );

    const own = request(createPaymentLedger());
    const selfApproved = approvePayment(own.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    assert.equal(selfApproved.payment.approvedBy, actorA.userId);

    expectCode(
      () =>
        approvePayment(
          own.ledger,
          {
            actor: actorA,
            bill: bill(),
            vendor: vendor(),
            paymentId: "pay-1",
            now: NOW,
            separateApproverRequired: false,
          },
          { separateApproverRequired: true },
        ),
      "UNTRUSTED_SCOPE",
    );
    expectCode(
      () =>
        approvePayment(
          own.ledger,
          {
            actor: actorA,
            bill: bill(),
            vendor: vendor(),
            paymentId: "pay-1",
            now: NOW,
          },
          { separateApproverRequired: true },
        ),
      "SELF_APPROVAL_DENIED",
    );
    assert.equal(own.ledger.payments["pay-1"].status, "created");
    const delegated = approvePayment(
      own.ledger,
      {
        actor: adminA,
        bill: bill(),
        vendor: vendor(),
        paymentId: "pay-1",
        now: NOW,
      },
      { separateApproverRequired: true },
    );
    assert.equal(delegated.payment.status, "approved");
    assert.equal(delegated.payment.approvedBy, adminA.userId);

    const superApproved = approvePayment(request(createPaymentLedger(), { id: "pay-s", idempotencyKey: "idem-0005" }).ledger, {
      actor: superA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-s",
      now: NOW,
    });
    assert.equal(superApproved.payment.status, "approved");
  });

  it("accepts a completion only from a sealed system event", () => {
    const processing = reach("processing");
    expectCode(
      () =>
        applyVerifiedProviderEvent(processing.ledger, {
          actor: systemA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
          event: { verified: true, type: "completed", id: "evt-plain", provider: "sandbox" },
        }),
      "EVENT_NOT_VERIFIED",
    );
    const sealed = providerEvent("completed", "evt-seal", { confirmedAmount: "100.00" });
    assert.equal(isSealedProviderEvent(sealed), true);
    assert.equal(isSealedProviderEvent(structuredClone(sealed)), false);
    assert.equal(isSealedProviderEvent(JSON.parse(JSON.stringify(sealed))), false);
    assert.equal(isSealedProviderEvent({ ...sealed }), false);
    expectCode(
      () => applyEvent(processing.ledger, "pay-1", structuredClone(sealed)),
      "EVENT_NOT_VERIFIED",
    );
    expectCode(
      () => applyEvent(processing.ledger, "pay-1", sealed, { actor: actorA }),
      "EVENT_ACTOR_INVALID",
    );
    expectCode(() => sealVerifiedProviderEvent({ ...sealed, verified: false, id: "evt-no" }), "EVENT_NOT_VERIFIED");
    const completed = applyEvent(processing.ledger, "pay-1", sealed);
    assert.equal(completed.payment.status, "completed");
    assert.equal(processing.ledger.payments["pay-1"].status, "processing");
  });

  it("rejects the same external transaction on a second payment", () => {
    const first = request(createPaymentLedger(), { amount: "40.00" });
    const accepted = applyEvent(
      submitApproved(first.ledger, "pay-1", bill()).ledger,
      "pay-1",
      providerEvent("accepted", "evt-ext-1", { externalTransactionId: "ext-shared" }),
    );
    const second = request(accepted.ledger, { amount: "40.00", idempotencyKey: "idem-0002", id: "pay-2" });
    const secondSubmitted = submitApproved(second.ledger, "pay-2", bill());
    expectCode(
      () =>
        applyEvent(
          secondSubmitted.ledger,
          "pay-2",
          providerEvent("accepted", "evt-ext-2", { externalTransactionId: "ext-shared" }),
        ),
      "DUPLICATE_EXTERNAL_TRANSACTION",
    );
    assert.equal(secondSubmitted.ledger.payments["pay-1"].status, "accepted");
    assert.equal(secondSubmitted.ledger.payments["pay-2"].status, "submitted");
  });

  it("does not widen cancellation from a client flag", () => {
    const processing = reach("processing");
    expectCode(
      () =>
        cancelPayment(processing.ledger, {
          actor: actorA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
          providerPermitsCancel: true,
        }),
      "UNTRUSTED_SCOPE",
    );
    expectCode(
      () =>
        cancelPayment(processing.ledger, {
          actor: actorA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
        }),
      "INVALID_TRANSITION",
    );
    const cancelled = applyEvent(
      processing.ledger,
      "pay-1",
      providerEvent("cancelled", "evt-provider-cancel", { externalTransactionId: "ext-pay-1" }),
    );
    assert.equal(cancelled.payment.status, "cancelled");
    assert.equal(cancelled.effect.balanceDeltaCents, 0);
    assert.equal(cancelled.effect.outstandingCents, 10000);
  });
});

describe("vendor payment eligibility", () => {
  it("submits only an approved payable bill and rejects a second submit", () => {
    const created = request(createPaymentLedger());
    const early = evaluateSubmissionEligibility(created.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    assert.equal(early.eligible, false);
    assert.deepEqual(early.reasons, ["PAYMENT_NOT_APPROVED"]);

    const approved = approvePayment(created.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    const ready = evaluateSubmissionEligibility(approved.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    assert.equal(ready.eligible, true);
    const submitted = submitPayment(approved.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    expectCode(
      () =>
        submitPayment(submitted.ledger, {
          actor: actorA,
          bill: bill(),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
        }),
      "DUPLICATE_SUBMISSION",
    );
    assert.equal(submitted.ledger.payments["pay-1"].status, "submitted");

    expectCode(
      () =>
        submitPayment(approved.ledger, {
          actor: actorA,
          bill: bill({ status: "cancelled" }),
          vendor: vendor(),
          paymentId: "pay-1",
          now: NOW,
        }),
      "SUBMISSION_NOT_ELIGIBLE",
    );
    assert.equal(approved.ledger.payments["pay-1"].status, "approved");
  });

  it("blocks payments for paid, cancelled, archived, and overdue-ineligible records", () => {
    expectCode(() => request(createPaymentLedger(), { bill: bill({ status: "paid" }) }), "BILL_NOT_PAYABLE");
    expectCode(
      () => request(createPaymentLedger(), { bill: bill({ status: "cancelled" }) }),
      "BILL_NOT_PAYABLE",
    );
    expectCode(
      () => request(createPaymentLedger(), { vendor: vendor({ archived: true }) }),
      "VENDOR_ARCHIVED",
    );
    const overdue = request(createPaymentLedger(), { bill: bill({ status: "overdue" }) });
    assert.equal(overdue.payment.status, "created");
    assert.equal(overdue.effect.operationMarksPaid, false);
    expectCode(() => request(createPaymentLedger(), { idempotencyKey: "short" }), "IDEMPOTENCY_KEY_INVALID");
  });

  it("has no network, database, Stripe, or legacy bill-pay dependency", () => {
    const sourceDir = join(dirname(fileURLToPath(import.meta.url)), "../../src/lib/vendor-payments");
    const files = readdirSync(sourceDir).filter((name) => name.endsWith(".js"));
    assert.ok(files.length >= 8);
    const banned = /supabase|stripe|melio|plaid|bills-expenses|bill-payments|server-only|fetch\s*\(|node:http|XMLHttpRequest/i;
    for (const name of files) {
      const source = readFileSync(join(sourceDir, name), "utf8");
      assert.equal(banned.test(source), false, name);
    }
  });
});

describe("vendor payment identifiers", () => {
  it("keeps provider transaction ids separate from internal ids", () => {
    const externalId = `gw:${"a".repeat(78)}`;
    assert.equal(externalId.length, 81);
    assert.equal(assertExternalTransactionId(`  ${externalId}  `), externalId);
    expectCode(
      () => assertScopeId(externalId, "PAYMENT_ID_INVALID", "Payment"),
      "PAYMENT_ID_INVALID",
    );
    expectCode(() => assertScopeId("null", "TENANT_REQUIRED", "Tenant"), "TENANT_REQUIRED");
    for (const sentinel of ["null", "NULL", " undefined ", "Undefined"]) {
      expectCode(() => assertExternalTransactionId(sentinel), "EXTERNAL_ID_INVALID");
    }
    expectCode(() => assertExternalTransactionId("bad id"), "EXTERNAL_ID_INVALID");
    expectCode(() => assertExternalTransactionId("a".repeat(201)), "EXTERNAL_ID_INVALID");

    const created = request(createPaymentLedger(), { amount: "40.00" });
    const submitted = submitApproved(created.ledger, "pay-1", bill());
    const accepted = applyEvent(
      submitted.ledger,
      "pay-1",
      providerEvent("accepted", "evt-long-ext", { externalTransactionId: externalId }),
    );
    assert.equal(accepted.payment.status, "accepted");
    assert.equal(accepted.payment.externalTransactionId, externalId);
    assert.equal(accepted.effect.balanceDeltaCents, 0);
    assert.equal(accepted.effect.operationMarksPaid, false);
  });
});

describe("vendor payment reversals and provider events", () => {
  it("reverses one of two completed payments and leaves the other confirmed", () => {
    let ledger = createPaymentLedger();
    const first = request(ledger, { amount: "40.00" });
    ledger = walkToCompleted(first.ledger, "pay-1", "40.00", "evt-two-a", "ext-two-a").ledger;
    const second = request(ledger, { amount: "60.00", idempotencyKey: "idem-0002", id: "pay-2" });
    const settled = walkToCompleted(second.ledger, "pay-2", "60.00", "evt-two-b", "ext-two-b");
    assert.equal(settled.effect.outstandingCents, 0);
    assert.equal(settled.effect.obligationSignal, "paid");

    const reversed = applyEvent(
      settled.ledger,
      "pay-1",
      providerEvent("reversed", "evt-two-a-reverse", { externalTransactionId: "ext-two-a" }),
    );
    assert.equal(reversed.payment.status, "reversed");
    assert.equal(reversed.payment.reversedAmountCents, 4000);
    assert.equal(reversed.payment.confirmedAmountCents, 4000);
    assert.equal(reversed.effect.balanceDeltaCents, 4000);
    assert.equal(reversed.effect.outstandingCents, 4000);
    assert.equal(reversed.effect.confirmedCents, 6000);
    assert.equal(reversed.effect.reservedCents, 0);
    assert.equal(reversed.effect.operationMarksPaid, false);
    assert.equal(reversed.effect.obligationSignal, "partially_paid");
    assert.equal(reversed.effect.billStatusWrite, null);
    assert.equal(reversed.ledger.payments["pay-2"].status, "completed");
    assert.equal(reversed.ledger.payments["pay-2"].confirmedAmountCents, 6000);
  });

  it("restores only the confirmed amount when a partial payment is reversed", () => {
    let result = request(createPaymentLedger(), { amount: "50.00" });
    result = approvePayment(result.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    result = submitPayment(result.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    result = applyEvent(result.ledger, "pay-1", providerEvent("accepted", "evt-part-a"));
    result = applyEvent(result.ledger, "pay-1", providerEvent("processing", "evt-part-p"));
    result = applyEvent(
      result.ledger,
      "pay-1",
      providerEvent("completed", "evt-part-c", { confirmedAmount: "30.00" }),
    );
    assert.equal(result.effect.outstandingCents, 7000);
    assert.equal(result.effect.obligationSignal, "partially_paid");

    const reversed = applyEvent(result.ledger, "pay-1", providerEvent("reversed", "evt-part-r"));
    assert.equal(reversed.payment.status, "reversed");
    assert.equal(reversed.payment.confirmedAmountCents, 3000);
    assert.equal(reversed.payment.reversedAmountCents, 3000);
    assert.equal(reversed.effect.balanceDeltaCents, 3000);
    assert.equal(reversed.effect.outstandingCents, 10000);
    assert.equal(reversed.effect.confirmedCents, 0);
    assert.equal(reversed.effect.reservedCents, 0);
    assert.equal(reversed.effect.availableCents, 10000);
    assert.equal(reversed.effect.operationMarksPaid, false);
    assert.equal(reversed.effect.obligationSignal, "unpaid");
    assert.equal(reversed.effect.billStatusWrite, null);
  });

  it("rejects a confirmed amount above the request and leaves the payment processing", () => {
    const processing = reach("processing");
    const version = processing.ledger.version;
    expectCode(
      () =>
        applyEvent(
          processing.ledger,
          "pay-1",
          providerEvent("completed", "evt-over-amount", { confirmedAmount: "100.01" }),
        ),
      "EVENT_AMOUNT_INVALID",
    );
    assert.equal(processing.ledger.version, version);
    assert.equal(processing.ledger.payments["pay-1"].status, "processing");
    assert.equal(processing.ledger.payments["pay-1"].confirmedAmountCents, null);
  });

  it("rejects a missing or mismatched external transaction id", () => {
    const submitted = reach("submitted");
    const submittedVersion = submitted.ledger.version;
    expectCode(
      () =>
        applyEvent(
          submitted.ledger,
          "pay-1",
          providerEvent("accepted", "evt-no-ext", { externalTransactionId: undefined }),
        ),
      "EXTERNAL_ID_REQUIRED",
    );
    assert.equal(submitted.ledger.version, submittedVersion);
    assert.equal(submitted.ledger.payments["pay-1"].status, "submitted");
    assert.equal(submitted.ledger.payments["pay-1"].externalTransactionId, null);

    const accepted = reach("accepted");
    const acceptedVersion = accepted.ledger.version;
    expectCode(
      () =>
        applyEvent(
          accepted.ledger,
          "pay-1",
          providerEvent("processing", "evt-bad-ext", { externalTransactionId: "ext-other" }),
        ),
      "EXTERNAL_ID_MISMATCH",
    );
    assert.equal(accepted.ledger.version, acceptedVersion);
    assert.equal(accepted.ledger.payments["pay-1"].status, "accepted");
    assert.equal(accepted.ledger.payments["pay-1"].externalTransactionId, "ext-pay-1");
  });

  it("rejects a provider mismatch", () => {
    const accepted = reach("accepted");
    const version = accepted.ledger.version;
    expectCode(
      () =>
        applyEvent(
          accepted.ledger,
          "pay-1",
          providerEvent("processing", "evt-other-provider", { provider: "other-bank" }),
        ),
      "PROVIDER_MISMATCH",
    );
    assert.equal(accepted.ledger.version, version);
    assert.equal(accepted.ledger.payments["pay-1"].status, "accepted");
    assert.equal(accepted.ledger.payments["pay-1"].provider, "sandbox");
  });

  it("rejects a provider event for another tenant", () => {
    const processing = reach("processing");
    const version = processing.ledger.version;
    expectCode(
      () =>
        applyEvent(
          processing.ledger,
          "pay-1",
          providerEvent("completed", "evt-wrong-tenant", {
            tenantId: "tenant-b",
            confirmedAmount: "100.00",
          }),
        ),
      "TENANT_MISMATCH",
    );
    assert.equal(processing.ledger.version, version);
    assert.equal(processing.ledger.payments["pay-1"].status, "processing");
    assert.equal(processing.ledger.payments["pay-1"].confirmedAmountCents, null);
  });

  it("rejects a provider event that was already applied to another payment", () => {
    const first = request(createPaymentLedger(), { amount: "40.00" });
    const firstSubmitted = submitApproved(first.ledger, "pay-1", bill());
    const accepted = applyEvent(
      firstSubmitted.ledger,
      "pay-1",
      providerEvent("accepted", "evt-shared", { externalTransactionId: "ext-shared-1" }),
    );
    const second = request(accepted.ledger, {
      amount: "40.00",
      idempotencyKey: "idem-0002",
      id: "pay-2",
    });
    const secondSubmitted = submitApproved(second.ledger, "pay-2", bill());
    const version = secondSubmitted.ledger.version;
    expectCode(
      () =>
        applyEvent(
          secondSubmitted.ledger,
          "pay-2",
          providerEvent("accepted", "evt-shared", { externalTransactionId: "ext-shared-2" }),
        ),
      "DUPLICATE_PROVIDER_EVENT",
    );
    assert.equal(secondSubmitted.ledger.version, version);
    assert.equal(secondSubmitted.ledger.payments["pay-1"].status, "accepted");
    assert.equal(secondSubmitted.ledger.payments["pay-2"].status, "submitted");
  });
});

describe("vendor payment audit timestamps", () => {
  const later = "2026-12-11T16:04:00.000Z";
  const laterStill = "2026-12-11T17:04:00.000Z";

  it("rejects an invalid completion and leaves the audit timestamps empty", () => {
    const created = reach("created");
    expectCode(
      () =>
        applyEvent(
          created.ledger,
          "pay-1",
          providerEvent("completed", "evt-too-soon", { confirmedAmount: "100.00" }),
          { now: later },
        ),
      "INVALID_TRANSITION",
    );
    const payment = created.ledger.payments["pay-1"];
    assert.equal(payment.status, "created");
    assert.equal(payment.completedAt, null);
    assert.equal(payment.reversedAt, null);
    assert.equal(payment.reconciledAt, null);
    assert.equal(created.ledger.version, 1);
  });

  it("preserves the original completion timestamp for a duplicate or second completion", () => {
    const completed = reach("completed");
    assert.equal(completed.ledger.payments["pay-1"].completedAt, NOW);
    const duplicate = applyEvent(
      completed.ledger,
      "pay-1",
      providerEvent("completed", "evt-complete", { confirmedAmount: "100.00" }),
      { now: later },
    );
    assert.equal(duplicate.duplicateEvent, true);
    assert.equal(duplicate.idempotentReplay, true);
    assert.equal(duplicate.payment.completedAt, NOW);
    assert.equal(duplicate.ledger, completed.ledger);

    expectCode(
      () =>
        applyEvent(
          completed.ledger,
          "pay-1",
          providerEvent("completed", "evt-complete-2", { confirmedAmount: "100.00" }),
          { now: laterStill },
        ),
      "INVALID_TRANSITION",
    );
    assert.equal(completed.ledger.payments["pay-1"].completedAt, NOW);
    assert.equal(completed.ledger.payments["pay-1"].confirmedAmountCents, 10000);
  });

  it("preserves the original reversal timestamp and rejects a repeated reversal", () => {
    const completed = reach("completed");
    const reversed = applyEvent(
      completed.ledger,
      "pay-1",
      providerEvent("reversed", "evt-reverse"),
      { now: later },
    );
    assert.equal(reversed.payment.reversedAt, later);
    assert.equal(reversed.payment.reversedAmountCents, reversed.payment.confirmedAmountCents);
    assert.equal(reversed.payment.reconciledAt, null);

    const replay = applyEvent(
      reversed.ledger,
      "pay-1",
      providerEvent("reversed", "evt-reverse"),
      { now: laterStill },
    );
    assert.equal(replay.idempotentReplay, true);
    assert.equal(replay.payment.reversedAt, later);
    assert.equal(replay.ledger, reversed.ledger);

    expectCode(
      () =>
        applyEvent(
          reversed.ledger,
          "pay-1",
          providerEvent("reversed", "evt-reverse-2"),
          { now: laterStill },
        ),
      "INVALID_TRANSITION",
    );
    assert.equal(reversed.ledger.payments["pay-1"].reversedAt, later);
    assert.equal(reversed.ledger.payments["pay-1"].status, "reversed");
  });

  it("reverses only the confirmed part of a partial payment and does not rewrite that timestamp", () => {
    let result = request(createPaymentLedger(), { amount: "50.00" });
    result = approvePayment(result.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    result = submitPayment(result.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    result = applyEvent(result.ledger, "pay-1", providerEvent("accepted", "evt-stamp-a"));
    result = applyEvent(result.ledger, "pay-1", providerEvent("processing", "evt-stamp-p"));
    result = applyEvent(
      result.ledger,
      "pay-1",
      providerEvent("completed", "evt-stamp-c", { confirmedAmount: "30.00" }),
      { now: later },
    );
    assert.equal(result.payment.completedAt, later);
    assert.equal(result.payment.confirmedAmountCents, 3000);
    assert.equal(result.payment.requestedAmountCents, 5000);

    const reversed = applyEvent(
      result.ledger,
      "pay-1",
      providerEvent("reversed", "evt-stamp-r"),
      { now: laterStill },
    );
    assert.equal(reversed.payment.reversedAmountCents, 3000);
    assert.equal(reversed.payment.confirmedAmountCents, 3000);
    assert.equal(reversed.payment.completedAt, later);
    assert.equal(reversed.payment.reversedAt, laterStill);
    assert.equal(reversed.effect.balanceDeltaCents, 3000);

    const replay = applyEvent(
      reversed.ledger,
      "pay-1",
      providerEvent("reversed", "evt-stamp-r"),
      { now: "2026-12-11T18:04:00.000Z" },
    );
    assert.equal(replay.payment.reversedAt, laterStill);
    assert.equal(replay.payment.completedAt, later);
    assert.equal(replay.ledger, reversed.ledger);
  });

  it("preserves completed and reconciled timestamps across a repeated match", () => {
    const completed = reach("completed");
    const matched = reconcilePayment(completed.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: later,
      statementAmount: "100.00",
    });
    assert.equal(matched.payment.status, "completed");
    assert.equal(matched.payment.completedAt, NOW);
    assert.equal(matched.payment.reconciledAt, later);

    const again = reconcilePayment(matched.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: laterStill,
      statementAmount: "100.00",
    });
    assert.equal(again.idempotentReplay, true);
    assert.equal(again.payment.completedAt, NOW);
    assert.equal(again.payment.reconciledAt, later);
    assert.equal(again.ledger, matched.ledger);

    const pending = reach("completed");
    const mismatch = reconcilePayment(pending.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: later,
      statementAmount: "90.00",
    });
    assert.equal(mismatch.payment.reconciliationStatus, "mismatch");
    assert.equal(mismatch.payment.reconciledAt, null);
    assert.equal(mismatch.payment.completedAt, NOW);
    assert.equal(mismatch.payment.reconciliationMismatchCents, -1000);
  });
});

describe("vendor payment role matrix", () => {
  function operate(actor, ledger, paymentId, action) {
    const command = {
      actor,
      bill: bill(),
      vendor: vendor(),
      paymentId,
      now: NOW,
      rejectionReason: "No",
      cancellationReason: "Stop",
      statementAmount: "100.00",
    };
    if (action === "read") return getPaymentForTenant(ledger, actor, paymentId);
    if (action === "list") return listPaymentsForBill(ledger, actor, bill());
    if (action === "create") {
      return request(ledger, { actor, idempotencyKey: "idem-role-1", id: "pay-role" });
    }
    if (action === "approve") return approvePayment(ledger, command);
    if (action === "reject") return rejectPayment(ledger, command);
    if (action === "cancel") return cancelPayment(ledger, command);
    if (action === "submit") return submitPayment(ledger, command);
    if (action === "reconcile") return reconcilePayment(ledger, command);
    throw new Error(`Unknown action ${action}`);
  }

  it("denies a viewer every read and payment operation", () => {
    const created = request(createPaymentLedger());
    for (const action of ["read", "list", "create", "approve", "reject", "cancel", "submit", "reconcile"]) {
      expectCode(() => operate(viewerA, created.ledger, "pay-1", action), "FORBIDDEN");
    }
    assert.equal(created.ledger.payments["pay-1"].status, "created");
    assert.equal(created.ledger.version, 1);
  });

  it("lets a worker read and create, and denies authorization", () => {
    const created = request(createPaymentLedger());
    const read = operate(workerA, created.ledger, "pay-1", "read");
    assert.equal(read.id, "pay-1");
    assert.equal(read.tenantId, "tenant-a");
    const listed = operate(workerA, created.ledger, "pay-1", "list");
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, "pay-1");

    const workerLedger = createPaymentLedger();
    const workerCreated = operate(workerA, workerLedger, "pay-role", "create");
    assert.equal(workerCreated.payment.status, "created");
    assert.equal(workerCreated.payment.createdBy, workerA.userId);
    assert.equal(workerCreated.effect.operationMarksPaid, false);

    const approved = approvePayment(created.ledger, {
      actor: actorA,
      bill: bill(),
      vendor: vendor(),
      paymentId: "pay-1",
      now: NOW,
    });
    const completed = walkToCompleted(
      request(createPaymentLedger(), { amount: "100.00", idempotencyKey: "idem-0091", id: "pay-9" }).ledger,
      "pay-9",
      "100.00",
      "evt-role",
      "ext-role",
    );
    const denied = [
      ["approve", created.ledger, "pay-1"],
      ["reject", created.ledger, "pay-1"],
      ["cancel", created.ledger, "pay-1"],
      ["submit", approved.ledger, "pay-1"],
      ["reconcile", completed.ledger, "pay-9"],
    ];
    for (const [action, ledger, paymentId] of denied) {
      const version = ledger.version;
      const status = ledger.payments[paymentId].status;
      expectCode(() => operate(workerA, ledger, paymentId, action), "FORBIDDEN");
      assert.equal(ledger.version, version);
      assert.equal(ledger.payments[paymentId].status, status);
    }
  });

  it("lets an admin read, create, approve, reject, cancel, submit, and reconcile", () => {
    const created = request(createPaymentLedger(), {
      actor: adminA,
      idempotencyKey: "idem-admin-1",
      id: "pay-admin",
    });
    assert.equal(operate(adminA, created.ledger, "pay-admin", "read").createdBy, adminA.userId);
    assert.equal(operate(adminA, created.ledger, "pay-admin", "list").length, 1);

    const approved = operate(adminA, created.ledger, "pay-admin", "approve");
    assert.equal(approved.payment.status, "approved");
    assert.equal(approved.payment.approvedBy, adminA.userId);
    assert.equal(approved.effect.operationMarksPaid, false);

    const submitted = operate(adminA, approved.ledger, "pay-admin", "submit");
    assert.equal(submitted.payment.status, "submitted");
    assert.equal(submitted.effect.balanceDeltaCents, 0);

    const rejected = operate(
      adminA,
      request(createPaymentLedger(), { actor: adminA, idempotencyKey: "idem-admin-2", id: "pay-admin-2" }).ledger,
      "pay-admin-2",
      "reject",
    );
    assert.equal(rejected.payment.status, "rejected");
    assert.equal(rejected.effect.outstandingCents, 10000);
    assert.equal(rejected.effect.reservedCents, 0);

    const cancelled = operate(
      adminA,
      request(createPaymentLedger(), { actor: adminA, idempotencyKey: "idem-admin-3", id: "pay-admin-3" }).ledger,
      "pay-admin-3",
      "cancel",
    );
    assert.equal(cancelled.payment.status, "cancelled");
    assert.equal(cancelled.effect.outstandingCents, 10000);
    assert.equal(cancelled.effect.reservedCents, 0);

    const settled = walkToCompleted(
      request(createPaymentLedger(), { idempotencyKey: "idem-admin-4", id: "pay-admin-4" }).ledger,
      "pay-admin-4",
      "100.00",
      "evt-admin",
      "ext-admin",
    );
    const reconciled = operate(adminA, settled.ledger, "pay-admin-4", "reconcile");
    assert.equal(reconciled.payment.status, "completed");
    assert.equal(reconciled.payment.reconciliationStatus, "reconciled");
    assert.equal(reconciled.effect.balanceDeltaCents, 0);
    assert.equal(reconciled.effect.operationMarksPaid, false);
  });
});

function submitApproved(ledger, paymentId, currentBill) {
  const approved = approvePayment(ledger, {
    actor: actorA,
    bill: currentBill,
    vendor: vendor(),
    paymentId,
    now: NOW,
  });
  return submitPayment(approved.ledger, {
    actor: actorA,
    bill: currentBill,
    vendor: vendor(),
    paymentId,
    now: NOW,
  });
}

function walkToCompleted(ledger, paymentId, amount, eventPrefix, externalId, currentBill = bill()) {
  const submitted = submitApproved(ledger, paymentId, currentBill);
  const accepted = applyEvent(
    submitted.ledger,
    paymentId,
    providerEvent("accepted", `${eventPrefix}-a`, { externalTransactionId: externalId }),
    { bill: currentBill },
  );
  const processing = applyEvent(
    accepted.ledger,
    paymentId,
    providerEvent("processing", `${eventPrefix}-p`, { externalTransactionId: externalId }),
    { bill: currentBill },
  );
  return applyEvent(
    processing.ledger,
    paymentId,
    providerEvent("completed", `${eventPrefix}-c`, {
      externalTransactionId: externalId,
      confirmedAmount: amount,
    }),
    { bill: currentBill },
  );
}
