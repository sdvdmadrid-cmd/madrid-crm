/**
 * Vendor payment lifecycle.
 *
 * A bill balance changes only when a sealed provider event completes or
 * reverses a payment. Creating, approving, submitting, rejecting, failing,
 * or cancelling a request leaves the outstanding amount unchanged.
 *
 * Local cancel is allowed until the provider accepts the instruction.
 * After acceptance, cancellation exists only as a provider event.
 * Completion is reachable only from processing.
 */

export const PAYMENT_STATUSES = Object.freeze([
  "created",
  "approved",
  "rejected",
  "submitted",
  "accepted",
  "processing",
  "completed",
  "failed",
  "cancelled",
  "reversed",
]);

export const RECONCILIATION_STATUSES = Object.freeze([
  "not_applicable",
  "pending",
  "reconciled",
  "mismatch",
]);

export const PAYMENT_ACTIONS = Object.freeze([
  "approve",
  "reject",
  "cancel",
  "submit",
  "provider_accepted",
  "provider_processing",
  "provider_completed",
  "provider_failed",
  "provider_reversed",
  "provider_cancelled",
  "reconcile",
]);

export const IN_FLIGHT_STATUSES = Object.freeze([
  "created",
  "approved",
  "submitted",
  "accepted",
  "processing",
]);

export const PROVIDER_EVENT_ACTIONS = Object.freeze({
  accepted: "provider_accepted",
  processing: "provider_processing",
  completed: "provider_completed",
  failed: "provider_failed",
  reversed: "provider_reversed",
  cancelled: "provider_cancelled",
});

/** @type {Record<string, Record<string, string>>} */
export const TRANSITIONS = Object.freeze({
  created: Object.freeze({
    approve: "approved",
    reject: "rejected",
    cancel: "cancelled",
  }),
  approved: Object.freeze({
    submit: "submitted",
    cancel: "cancelled",
  }),
  submitted: Object.freeze({
    provider_accepted: "accepted",
    provider_failed: "failed",
    provider_cancelled: "cancelled",
    cancel: "cancelled",
  }),
  accepted: Object.freeze({
    provider_processing: "processing",
    provider_failed: "failed",
    provider_cancelled: "cancelled",
  }),
  processing: Object.freeze({
    provider_completed: "completed",
    provider_failed: "failed",
    provider_cancelled: "cancelled",
  }),
  completed: Object.freeze({
    provider_reversed: "reversed",
    reconcile: "completed",
  }),
  rejected: Object.freeze({}),
  failed: Object.freeze({}),
  cancelled: Object.freeze({}),
  reversed: Object.freeze({}),
});

const ALREADY_SUBMITTED = new Set([
  "submitted",
  "accepted",
  "processing",
  "completed",
]);

export function isTransitionAllowed(fromStatus, action) {
  return Boolean(TRANSITIONS[fromStatus]?.[action]);
}

/**
 * @returns {"DUPLICATE_SUBMISSION" | "INVALID_TRANSITION" | null}
 */
export function transitionBlock(fromStatus, action) {
  if (action === "submit" && ALREADY_SUBMITTED.has(fromStatus)) {
    return "DUPLICATE_SUBMISSION";
  }
  if (!isTransitionAllowed(fromStatus, action)) return "INVALID_TRANSITION";
  return null;
}
