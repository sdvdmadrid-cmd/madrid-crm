import {
  canManageSensitiveData,
  canReadTenantData,
  canWriteOperationalData,
  normalizeAppRole,
} from "../access-control.js";
import { hasResolvableTenantId } from "../tenant-row-guard.js";
import { paymentError } from "./errors.js";

const KNOWN_ROLES = new Set([
  "owner",
  "admin",
  "super_admin",
  "worker",
  "contractor",
  "viewer",
]);

const INTERNAL_ID = /^[A-Za-z0-9_-]{1,80}$/;
const EXTERNAL_TRANSACTION_ID = /^[A-Za-z0-9._:+/-]{1,200}$/;

/** Tenant, user, bill, vendor, and payment ids. Not provider transaction ids. */
export function assertScopeId(value, code, label) {
  if (typeof value !== "string" || !INTERNAL_ID.test(value.trim())) {
    throw paymentError(code, `${label} is invalid.`);
  }
  const normalized = value.trim();
  if (!hasResolvableTenantId(normalized)) {
    throw paymentError(code, `${label} is invalid.`);
  }
  return normalized;
}

const EXTERNAL_ID_SENTINELS = new Set(["null", "undefined"]);

/**
 * Provider transaction ids. Shape only: this does not prove the provider sent the id.
 * Internal tenant rules and provider-specific alphabets do not apply here.
 * The strings "null" and "undefined" are rejected after trimming, in any case.
 */
export function assertExternalTransactionId(value) {
  if (typeof value !== "string") {
    throw paymentError("EXTERNAL_ID_INVALID", "External transaction id is invalid.");
  }
  const normalized = value.trim();
  if (
    !EXTERNAL_TRANSACTION_ID.test(normalized) ||
    EXTERNAL_ID_SENTINELS.has(normalized.toLowerCase())
  ) {
    throw paymentError("EXTERNAL_ID_INVALID", "External transaction id is invalid.");
  }
  return normalized;
}

function knownRole(actor) {
  const raw = String(actor?.role || "")
    .trim()
    .toLowerCase();
  if (!KNOWN_ROLES.has(raw)) {
    throw paymentError("FORBIDDEN", "You do not have permission to perform this payment action.");
  }
  return normalizeAppRole(raw);
}

function baseActor(actor) {
  if (!actor || typeof actor !== "object" || Array.isArray(actor)) {
    throw paymentError("ACTOR_REQUIRED", "Authenticated user is required.");
  }
  return {
    userId: assertScopeId(actor.userId, "ACTOR_REQUIRED", "Authenticated user"),
    tenantId: assertScopeId(actor.tenantId, "TENANT_REQUIRED", "Tenant"),
    role: actor.role,
  };
}

export function assertHumanCreator(actor) {
  if (actor?.source === "system") {
    throw paymentError("FORBIDDEN", "You do not have permission to perform this payment action.");
  }
  const identity = baseActor(actor);
  const role = knownRole(actor);
  if (!canWriteOperationalData(role)) {
    throw paymentError("FORBIDDEN", "You do not have permission to perform this payment action.");
  }
  return { ...identity, role };
}

export function assertHumanReader(actor) {
  if (actor?.source === "system") {
    throw paymentError("FORBIDDEN", "You do not have permission to perform this payment action.");
  }
  const identity = baseActor(actor);
  const role = knownRole(actor);
  if (!canReadTenantData(role)) {
    throw paymentError("FORBIDDEN", "You do not have permission to perform this payment action.");
  }
  return { ...identity, role };
}

export function assertHumanApprover(actor) {
  if (actor?.source === "system") {
    throw paymentError("FORBIDDEN", "You do not have permission to perform this payment action.");
  }
  const identity = baseActor(actor);
  const role = knownRole(actor);
  if (!canManageSensitiveData(role)) {
    throw paymentError("FORBIDDEN", "You do not have permission to perform this payment action.");
  }
  return { ...identity, role };
}

export function assertSystemActor(actor) {
  if (actor?.source !== "system") {
    throw paymentError(
      "EVENT_ACTOR_INVALID",
      "Provider events can only be applied by the payment system actor.",
    );
  }
  const identity = baseActor(actor);
  return { ...identity, source: "system" };
}

export function approvalPolicyFrom(policy) {
  return {
    separateApproverRequired: policy?.separateApproverRequired === true,
  };
}

export function assertSeparateApprover(actor, payment, policy) {
  const rules = approvalPolicyFrom(policy);
  if (rules.separateApproverRequired && actor.userId === payment.createdBy) {
    throw paymentError(
      "SELF_APPROVAL_DENIED",
      "This company requires a different person to approve the payment.",
    );
  }
}
