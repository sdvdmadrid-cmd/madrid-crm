import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";
import { isComplimentaryTenant } from "@/lib/complimentary-access";
import {
  classifyLookupFailure,
  decideSubscriptionEntitlement,
  LOOKUP_FOUND,
  LOOKUP_NONE,
  shouldReconcileSubscription,
  subscriptionRequiredApiResponse,
} from "@/lib/subscription-access-core";
import {
  getApiResponseCache,
  setApiResponseCache,
} from "@/lib/api-response-cache";

export {
  resolveSubscriptionAccess,
  decideSubscriptionEntitlement,
  normalizeSubscriptionDbStatus,
  shouldReconcileSubscription,
  isTrialActive,
  SUBSCRIPTION_STATES,
  SUBSCRIPTION_ALLOWED_API_PREFIXES,
  SUBSCRIPTION_ALLOWED_PAGE_PREFIXES,
  isSubscriptionBypassPath,
  subscriptionRequiredApiResponse,
} from "@/lib/subscription-access-core";

const EMPTY_SUBSCRIPTION_LOOKUP = {
  outcome: "unconfigured",
  status: null,
  granting: false,
  rowId: null,
};

function subscriptionLookupFromError(error) {
  console.warn("[subscription-access] subscription lookup", error?.message || error);
  return {
    outcome: classifyLookupFailure(error),
    status: null,
    granting: false,
    rowId: null,
  };
}

async function lookupTenantSubscription(tenantId) {
  const { data: activeRow, error: activeError } = await supabaseAdmin
    .from("contractor_subscriptions")
    .select("id, status, created_at")
    .eq("tenant_id", tenantId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (activeError) return subscriptionLookupFromError(activeError);
  if (activeRow?.id) {
    return { outcome: LOOKUP_FOUND, status: "active", granting: true, rowId: activeRow.id };
  }

  const { data: trialingRow, error: trialingError } = await supabaseAdmin
    .from("contractor_subscriptions")
    .select("id, status, created_at")
    .eq("tenant_id", tenantId)
    .eq("status", "trialing")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (trialingError) return subscriptionLookupFromError(trialingError);
  if (trialingRow?.id) {
    return { outcome: LOOKUP_FOUND, status: "trialing", granting: true, rowId: trialingRow.id };
  }

  const { data: anyRow, error: anyError } = await supabaseAdmin
    .from("contractor_subscriptions")
    .select("id, status, created_at")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (anyError) return subscriptionLookupFromError(anyError);
  if (anyRow?.id) {
    return {
      outcome: LOOKUP_FOUND,
      status: String(anyRow.status || "").toLowerCase(),
      granting: false,
      rowId: anyRow.id,
    };
  }

  return { outcome: LOOKUP_NONE, status: null, granting: false, rowId: null };
}

export async function fetchStripeSubscriptionStatus(tenantDbId, fallbackUserId = "") {
  const primaryId = String(tenantDbId || "").trim();
  const fallbackId = String(fallbackUserId || "").trim();
  const ids = [...new Set([primaryId, fallbackId].filter(Boolean))];
  if (ids.length === 0) return { ...EMPTY_SUBSCRIPTION_LOOKUP };

  for (const id of ids) {
    const result = await lookupTenantSubscription(id);
    if (result.outcome !== LOOKUP_NONE) return result;
  }

  return { outcome: LOOKUP_NONE, status: null, granting: false, rowId: null };
}

export async function fetchTenantAccessRevocation(tenantDbId) {
  const tenantId = String(tenantDbId || "").trim();
  if (!tenantId) return { outcome: "unconfigured", event: null };

  const { data, error } = await supabaseAdmin
    .from("tenant_access_events")
    .select("action, sequence, created_at, actor_user_id, target_user_id, reason")
    .eq("tenant_id", tenantId)
    .order("sequence", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("[subscription-access] revocation lookup", error.message);
    return { outcome: classifyLookupFailure(error), event: null };
  }
  if (!data?.action) return { outcome: "none", event: null };
  const action = String(data.action).toLowerCase();
  if (action === "revoke" || action === "restore") {
    return { outcome: action, event: data };
  }
  return { outcome: "none", event: data };
}

/**
 * Backup path when webhooks lag: if DB shows no access, pull live Stripe subscription,
 * upsert contractor_subscriptions, and repair auth metadata. Cached briefly per user.
 */
export async function ensurePaidAccessFromStripe(context = {}) {
  const tenantDbId = String(context.tenantDbId || "").trim();
  const userId = String(context.userId || "").trim();
  const email = String(context.email || "").trim();
  const role = context.role;
  const trialEndDate = context.trialEndDate || null;
  const complimentaryAccess = context.complimentaryAccess === true;

  const subscriptionLookup = await fetchStripeSubscriptionStatus(tenantDbId, userId);
  const revocationLookup = await fetchTenantAccessRevocation(tenantDbId);
  const stripeSubscriptionStatus = subscriptionLookup.status || "";

  let access = decideSubscriptionEntitlement({
    role,
    isSubscribed: context.isSubscribed === true,
    trialEndDate,
    complimentaryAccess,
    revocationOutcome: revocationLookup.outcome,
    subscriptionOutcome: subscriptionLookup.outcome,
    stripeSubscriptionStatus,
    sessionStripeStatus: context.stripeSubscriptionStatus || "",
  });

  if (access.hasBusinessAccess || !shouldReconcileSubscription({
    subscriptionOutcome: subscriptionLookup.outcome,
    revocationOutcome: revocationLookup.outcome,
  })) {
    return {
      access,
      stripeSubscriptionStatus,
      isSubscribed: access.isSubscribed === true,
      reconciled: false,
    };
  }

  const cacheKey = `stripe_reconcile:${userId || tenantDbId}`;
  const recentlyReconciled = await getApiResponseCache(cacheKey);
  if (recentlyReconciled) {
    return {
      access,
      stripeSubscriptionStatus: stripeSubscriptionStatus || "",
      isSubscribed: false,
      reconciled: false,
    };
  }

  try {
    console.log("[subscription-access] Stripe backup reconcile start", {
      tenantDbId,
      userId,
    });
    const { reconcileTenantSubscriptionFromStripe } = await import(
      "@/lib/subscription-stripe-sync"
    );
    const result = await reconcileTenantSubscriptionFromStripe({
      tenantDbId,
      userId,
      email,
    });
    await setApiResponseCache(cacheKey, true, STRIPE_RECONCILE_CACHE_TTL_SECONDS);

    if (result.activated) {
      const repairedStatus = result.stripeSubscriptionStatus || "active";
      access = decideSubscriptionEntitlement({
        role,
        isSubscribed: true,
        trialEndDate,
        complimentaryAccess,
        revocationOutcome: revocationLookup.outcome,
        subscriptionOutcome: LOOKUP_FOUND,
        stripeSubscriptionStatus: repairedStatus,
      });
      console.log("[subscription-access] Stripe backup reconcile SUCCESS", {
        tenantDbId,
        userId,
        hasBusinessAccess: access.hasBusinessAccess,
      });
      return {
        access,
        stripeSubscriptionStatus: repairedStatus,
        isSubscribed: true,
        reconciled: true,
      };
    }

    console.warn("[subscription-access] Stripe backup reconcile no activation", {
      tenantDbId,
      userId,
      reason: result.reason || null,
    });
  } catch (error) {
    console.warn(
      "[subscription-access] Stripe backup reconcile failed",
      error instanceof Error ? error.message : error,
    );
  }

  return {
    access,
    stripeSubscriptionStatus: stripeSubscriptionStatus || "",
    isSubscribed: false,
    reconciled: false,
  };
}

/** Load live Stripe subscription from DB and repair auth metadata when paid. */
export async function hydrateSessionSubscriptionFields({
  tenantDbId,
  userId,
  userMetadata = {},
  role = "",
  complimentaryAccess = false,
  trialEndDate = null,
} = {}) {
  const subscriptionLookup = await fetchStripeSubscriptionStatus(tenantDbId, userId);
  const revocationLookup = await fetchTenantAccessRevocation(tenantDbId);
  const meta = userMetadata && typeof userMetadata === "object" ? userMetadata : {};
  const granting =
    subscriptionLookup.outcome === LOOKUP_FOUND &&
    (subscriptionLookup.status === "active" || subscriptionLookup.status === "trialing");

  if (granting && userId && revocationLookup.outcome !== "revoke") {
    if (meta.isSubscribed !== true || String(meta.status || "").toLowerCase() !== "active") {
      try {
        await syncUserSubscriptionMetadata({
          userId,
          isSubscribed: true,
          status: "active",
        });
        console.log("[subscription-access] repaired user metadata to ACTIVE", userId);
      } catch (repairError) {
        console.warn(
          "[subscription-access] metadata repair failed",
          repairError instanceof Error ? repairError.message : repairError,
        );
      }
    }
  }

  const decision = decideSubscriptionEntitlement({
    role,
    isSubscribed: meta.isSubscribed === true,
    trialEndDate: trialEndDate || meta.trialEndDate || null,
    complimentaryAccess: complimentaryAccess === true || meta.complimentaryAccess === true,
    revocationOutcome: revocationLookup.outcome,
    subscriptionOutcome: subscriptionLookup.outcome,
    stripeSubscriptionStatus: subscriptionLookup.status || "",
    sessionStripeStatus: "",
  });

  return {
    stripeSubscriptionStatus: decision.stripeSubscriptionStatus || "",
    isSubscribed: decision.isSubscribed === true,
    hasBusinessAccess: decision.hasBusinessAccess === true,
    subscriptionState: decision.state,
    subscriptionOutcome: subscriptionLookup.outcome,
    revocationOutcome: revocationLookup.outcome,
  };
}

export async function resolveTenantSubscriptionAccess(context = {}) {
  const complimentaryAccess =
    context.complimentaryAccess === true ||
    isComplimentaryTenant(context.tenantDbId);

  const subscriptionLookup = context.tenantDbId
    ? await fetchStripeSubscriptionStatus(context.tenantDbId, context.userId)
    : { outcome: "unconfigured", status: null, granting: false, rowId: null };
  const revocationLookup = await fetchTenantAccessRevocation(context.tenantDbId);

  return decideSubscriptionEntitlement({
    role: context.role,
    isSubscribed: context.isSubscribed === true,
    trialEndDate: context.trialEndDate || null,
    complimentaryAccess,
    revocationOutcome: revocationLookup.outcome,
    subscriptionOutcome: subscriptionLookup.outcome,
    stripeSubscriptionStatus: subscriptionLookup.status || "",
    sessionStripeStatus: context.stripeSubscriptionStatus || "",
  });
}

export function subscriptionRequiredResponse() {
  const payload = subscriptionRequiredApiResponse();
  return new Response(JSON.stringify(payload.body), {
    status: payload.status,
    headers: {
      "Content-Type": "application/json",
      ...payload.headers,
    },
  });
}

export async function requireBusinessAccess(context) {
  if (String(context?.role || "").toLowerCase() === "worker") {
    return {
      access: { hasBusinessAccess: true, workerPortalAccess: true },
      blocked: null,
    };
  }
  const access = await resolveTenantSubscriptionAccess(context);
  if (access.hasBusinessAccess) {
    return { access, blocked: null };
  }
  return { access, blocked: subscriptionRequiredResponse() };
}

export async function syncUserSubscriptionMetadata({
  userId,
  isSubscribed,
  status,
}) {
  const id = String(userId || "").trim();
  if (!id) return;

  const { createClient } = await import("@supabase/supabase-js");
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const { data: userData } = await admin.auth.admin.getUserById(id);
  const currentMeta = userData?.user?.user_metadata || {};

  const { error } = await admin.auth.admin.updateUserById(id, {
    user_metadata: {
      ...currentMeta,
      isSubscribed: Boolean(isSubscribed),
      status: status || (isSubscribed ? "active" : "expired"),
    },
  });

  if (error) {
    console.error("[subscription-access] syncUserSubscriptionMetadata failed", error.message);
    throw new Error(error.message || "Unable to sync subscription metadata");
  }
}
