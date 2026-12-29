import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";

export const GRANTING_SUBSCRIPTION_STATUSES = ["active", "trialing"];
export const CANCELABLE_SUBSCRIPTION_STATUSES = ["active", "trialing", "paused"];
export const PORTAL_SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "paused",
];

function withRecency(query) {
  return query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);
}

/**
 * Prefer active, then trialing, then any other matching status.
 * Always limit 1 so maybeSingle cannot fail when multiple rows exist.
 */
export async function findPreferredSubscription({
  tenantId,
  statuses,
  select = "id, status",
  preferActive = true,
} = {}) {
  const id = String(tenantId || "").trim();
  if (!id) {
    return { data: null, error: new Error("tenantId is required") };
  }

  const statusList = Array.isArray(statuses) ? statuses.filter(Boolean) : [];
  if (statusList.length === 0) {
    return { data: null, error: new Error("statuses are required") };
  }

  if (preferActive && statusList.includes("active")) {
    const activeQuery = withRecency(
      supabaseAdmin
        .from("contractor_subscriptions")
        .select(select)
        .eq("tenant_id", id)
        .eq("status", "active"),
    );
    const active = await activeQuery.maybeSingle();
    if (active.error) return active;
    if (active.data?.id) return active;
  }

  if (preferActive && statusList.includes("trialing")) {
    const trialingQuery = withRecency(
      supabaseAdmin
        .from("contractor_subscriptions")
        .select(select)
        .eq("tenant_id", id)
        .eq("status", "trialing"),
    );
    const trialing = await trialingQuery.maybeSingle();
    if (trialing.error) return trialing;
    if (trialing.data?.id) return trialing;
  }

  const remaining = statusList.filter(
    (status) => status !== "active" && status !== "trialing",
  );
  if (remaining.length === 0 && preferActive) {
    return { data: null, error: null };
  }

  const query = withRecency(
    supabaseAdmin
      .from("contractor_subscriptions")
      .select(select)
      .eq("tenant_id", id)
      .in("status", remaining.length > 0 ? remaining : statusList),
  );
  return query.maybeSingle();
}

export async function findGrantingSubscription(tenantId, select = "id, status") {
  return findPreferredSubscription({
    tenantId,
    statuses: GRANTING_SUBSCRIPTION_STATUSES,
    select,
    preferActive: true,
  });
}

export async function findCancelableSubscription(tenantId, select = "id, status") {
  return findPreferredSubscription({
    tenantId,
    statuses: CANCELABLE_SUBSCRIPTION_STATUSES,
    select,
    preferActive: true,
  });
}

export async function findPortalSubscription(
  tenantId,
  select = "stripe_customer_id, status",
) {
  return findPreferredSubscription({
    tenantId,
    statuses: PORTAL_SUBSCRIPTION_STATUSES,
    select,
    preferActive: true,
  });
}

/** Display row: granting subscription if present, otherwise newest row of any status. */
export async function findDisplaySubscription(tenantId, select) {
  const granting = await findGrantingSubscription(tenantId, select);
  if (granting.error) return granting;
  if (granting.data?.id) return granting;

  const id = String(tenantId || "").trim();
  return withRecency(
    supabaseAdmin.from("contractor_subscriptions").select(select).eq("tenant_id", id),
  ).maybeSingle();
}
