import { paymentError } from "./errors.js";
import { PROVIDER_EVENT_ACTIONS } from "./states.js";
import { assertBoundedText } from "./payment-validation.js";
import { assertExternalTransactionId, assertScopeId } from "./authorization.js";

const sealedEvents = new WeakSet();
const EVENT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const PROVIDER_NAME = /^[a-z0-9_-]{1,40}$/;

/**
 * In-process gate for provider events.
 * A JSON body, a spread copy, or a structured clone is not sealed.
 * This does not call a provider and does not verify a webhook signature.
 */
export function sealVerifiedProviderEvent(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw paymentError("EVENT_NOT_VERIFIED", "Provider event is not verified.");
  }
  if (input.verified !== true) {
    throw paymentError("EVENT_NOT_VERIFIED", "Provider event is not verified.");
  }
  if (!Object.prototype.hasOwnProperty.call(PROVIDER_EVENT_ACTIONS, input.type)) {
    throw paymentError("EVENT_TYPE_INVALID", "Provider event type is invalid.");
  }
  if (typeof input.id !== "string" || !EVENT_ID.test(input.id)) {
    throw paymentError("EVENT_ID_INVALID", "Provider event id is invalid.");
  }
  if (typeof input.provider !== "string" || !PROVIDER_NAME.test(input.provider)) {
    throw paymentError("PROVIDER_INVALID", "Provider name is invalid.");
  }

  const event = {
    id: input.id,
    type: input.type,
    provider: input.provider,
    verified: true,
  };

  if (input.externalTransactionId != null) {
    event.externalTransactionId = assertExternalTransactionId(input.externalTransactionId);
  }
  if (input.confirmedAmount != null) event.confirmedAmount = input.confirmedAmount;
  if (input.failureCode != null) {
    event.failureCode = assertBoundedText(input.failureCode, {
      required: false,
      max: 80,
      code: "FAILURE_INFO_REQUIRED",
      label: "Failure code",
    });
  }
  if (input.failureMessage != null) {
    event.failureMessage = assertBoundedText(input.failureMessage, {
      required: false,
      max: 500,
      code: "FAILURE_INFO_REQUIRED",
      label: "Failure message",
    });
  }
  if (input.tenantId != null) {
    event.tenantId = assertScopeId(input.tenantId, "TENANT_REQUIRED", "Tenant");
  }

  const sealed = Object.freeze(event);
  sealedEvents.add(sealed);
  return sealed;
}

export function isSealedProviderEvent(event) {
  return Boolean(event) && sealedEvents.has(event);
}
