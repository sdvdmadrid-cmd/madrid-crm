/**
 * Pure Stripe financial transition fencing.
 * Ordering uses event.created (seconds), never evt_ id lexical order.
 * Equal timestamps: same status is idempotent; status changes are rejected (first wins).
 * paid is sticky against processing/failed/pending/expired/canceled.
 */

export function normalizePaymentStatus(status) {
  const value = String(status || "").trim().toLowerCase();
  if (value === "completed") return "paid";
  return value || "pending";
}

export function decideStripeStatusTransition({
  currentStatus,
  nextStatus,
  storedEventCreated = null,
  incomingEventCreated = null,
  domain = "payment",
} = {}) {
  const current = normalizePaymentStatus(currentStatus);
  const next = normalizePaymentStatus(nextStatus);
  const stored =
    storedEventCreated === null || storedEventCreated === undefined || storedEventCreated === ""
      ? null
      : Number(storedEventCreated);
  const incoming =
    incomingEventCreated === null || incomingEventCreated === undefined || incomingEventCreated === ""
      ? null
      : Number(incomingEventCreated);

  if (!next) {
    return { decision: "rejected", reason: "missing_next_status", current, next };
  }

  if (incoming === null || !Number.isFinite(incoming)) {
    return { decision: "rejected", reason: "missing_event_created", current, next };
  }

  if (stored === null || !Number.isFinite(stored)) {
    return { decision: "apply", reason: "unfenced_row", current, next };
  }

  if (incoming < stored) {
    return { decision: "stale", reason: "older_event_created", current, next, stored, incoming };
  }

  if (incoming === stored) {
    if (current === next) {
      return { decision: "idempotent", reason: "same_second_same_status", current, next };
    }
    return {
      decision: "rejected",
      reason: "same_second_status_change",
      current,
      next,
      stored,
      incoming,
    };
  }

  if (current === next) {
    return { decision: "idempotent", reason: "newer_same_status", current, next };
  }

  if (domain === "payment" || domain === "bill_payment") {
    if (
      current === "paid" &&
      ["pending", "processing", "failed", "expired", "canceled", "scheduled"].includes(next)
    ) {
      return { decision: "rejected", reason: "paid_sticky", current, next };
    }
    if (current === "paid" && (next === "refunded" || next === "disputed")) {
      return { decision: "apply", reason: "paid_forward", current, next };
    }
    if (current === "refunded" && next === "disputed") {
      return { decision: "apply", reason: "refunded_to_disputed", current, next };
    }
    if (current === "disputed" && next !== "disputed") {
      return { decision: "rejected", reason: "disputed_terminal", current, next };
    }
  }

  if (domain === "subscription") {
    return { decision: "apply", reason: "newer_subscription_status", current, next };
  }

  return { decision: "apply", reason: "newer_event", current, next };
}
