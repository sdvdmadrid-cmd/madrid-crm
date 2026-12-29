import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  decideStripeStatusTransition,
  normalizePaymentStatus,
} from "@/lib/stripe-financial-integrity-core";

export { decideStripeStatusTransition, normalizePaymentStatus };

function rpcResultStatus(data) {
  if (!data) return "error";
  if (typeof data === "object" && !Array.isArray(data) && data.status) {
    return String(data.status);
  }
  if (Array.isArray(data) && data[0]?.status) {
    return String(data[0].status);
  }
  return "error";
}

export async function applyPaymentStatusFromStripe(params = {}) {
  const { data, error } = await supabaseAdmin.rpc("apply_payment_status_from_stripe", {
    p_payment_id: String(params.paymentId || "").trim(),
    p_contractor_id: String(params.contractorId || "").trim() || null,
    p_next_status: String(params.nextStatus || "").trim(),
    p_event_id: String(params.eventId || "").trim(),
    p_event_created: Number(params.eventCreated),
    p_stripe_session_id: params.stripeSessionId || null,
    p_stripe_payment_intent_id: params.stripePaymentIntentId || null,
    p_checkout_url: params.checkoutUrl || null,
  });
  if (error) {
    return { status: "error", reason: error.message, raw: null };
  }
  return { status: rpcResultStatus(data), raw: data };
}

export async function applyBillPaymentStatusFromStripe(params = {}) {
  const { data, error } = await supabaseAdmin.rpc("apply_bill_payment_status_from_stripe", {
    p_transaction_id: String(params.transactionId || "").trim(),
    p_tenant_id: String(params.tenantId || "").trim(),
    p_next_status: String(params.nextStatus || "").trim(),
    p_event_id: String(params.eventId || "").trim(),
    p_event_created: Number(params.eventCreated),
    p_stripe_payment_intent_id: params.stripePaymentIntentId || null,
    p_stripe_payment_method_id: params.stripePaymentMethodId || null,
    p_failure_reason: params.failureReason || "",
    p_funding_status: params.fundingStatus || null,
    p_remittance_status: params.remittanceStatus || null,
  });
  if (error) {
    return { status: "error", reason: error.message, raw: null };
  }
  return { status: rpcResultStatus(data), raw: data };
}

export async function applySubscriptionStatusFromStripe(params = {}) {
  const subscriptionId = String(params.subscriptionId || "").trim() || null;
  const planId = String(params.planId || "").trim() || null;
  const tenantId = String(params.tenantId || "").trim() || null;
  const { data, error } = await supabaseAdmin.rpc("apply_subscription_status_from_stripe", {
    p_subscription_id: subscriptionId,
    p_stripe_subscription_id: String(params.stripeSubscriptionId || "").trim(),
    p_tenant_id: tenantId,
    p_plan_id: planId,
    p_stripe_customer_id: params.stripeCustomerId || null,
    p_next_status: String(params.nextStatus || "").trim(),
    p_event_id: String(params.eventId || "").trim(),
    p_event_created: Number(params.eventCreated),
    p_current_period_start: params.currentPeriodStart || null,
    p_current_period_end: params.currentPeriodEnd || null,
    p_metadata: params.metadata || {},
  });
  if (error) {
    return { status: "error", reason: error.message, raw: null };
  }
  const payload = data && typeof data === "object" && !Array.isArray(data) ? data : {};
  return {
    status: rpcResultStatus(data),
    raw: data,
    internalId: payload.internal_id || null,
  };
}
