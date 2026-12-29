import { supabaseAdmin } from "@/lib/supabase-admin";

function rpcStatus(data) {
  if (!data) return "error";
  if (typeof data === "object" && !Array.isArray(data) && data.status) {
    return String(data.status);
  }
  return "error";
}

export function newProvisionHolderKey() {
  return `prov_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function reserveSubscriptionProvision({
  tenantId,
  planId,
  purpose,
  holderKey,
  leaseSeconds = 900,
} = {}) {
  const { data, error } = await supabaseAdmin.rpc("reserve_subscription_provision", {
    p_tenant_id: tenantId,
    p_plan_id: planId || null,
    p_purpose: String(purpose || "").trim(),
    p_holder_key: String(holderKey || "").trim(),
    p_lease_seconds: Math.max(Number(leaseSeconds) || 900, 60),
  });
  if (error) {
    return { status: "error", reason: error.message, raw: null };
  }
  return {
    status: rpcStatus(data),
    raw: data,
    stripeIdempotencyKey: data?.stripe_idempotency_key || null,
    stripeObjectId: data?.stripe_object_id || null,
  };
}

export async function attachSubscriptionProvisionObject({
  tenantId,
  holderKey,
  stripeObjectId,
  extendSeconds = 1800,
} = {}) {
  const { data, error } = await supabaseAdmin.rpc("attach_subscription_provision_object", {
    p_tenant_id: tenantId,
    p_holder_key: String(holderKey || "").trim(),
    p_stripe_object_id: String(stripeObjectId || "").trim(),
    p_extend_seconds: Math.max(Number(extendSeconds) || 1800, 60),
  });
  if (error) {
    return { status: "error", reason: error.message, raw: null };
  }
  return { status: rpcStatus(data), raw: data };
}

export async function completeSubscriptionProvision({
  tenantId,
  holderKey,
  stripeObjectId = null,
} = {}) {
  const { data, error } = await supabaseAdmin.rpc("complete_subscription_provision", {
    p_tenant_id: tenantId,
    p_holder_key: String(holderKey || "").trim(),
    p_stripe_object_id: stripeObjectId || null,
  });
  if (error) {
    return { status: "error", reason: error.message, raw: null };
  }
  return { status: rpcStatus(data), raw: data };
}

export async function releaseSubscriptionProvision({
  tenantId,
  holderKey,
  errorMessage = "",
} = {}) {
  const { data, error } = await supabaseAdmin.rpc("release_subscription_provision", {
    p_tenant_id: tenantId,
    p_holder_key: String(holderKey || "").trim(),
    p_error: String(errorMessage || "").slice(0, 500),
  });
  if (error) {
    return { status: "error", reason: error.message, raw: null };
  }
  return { status: rpcStatus(data), raw: data };
}
