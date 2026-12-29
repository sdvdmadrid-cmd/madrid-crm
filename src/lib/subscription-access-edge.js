/**
 * Edge-safe subscription and revocation lookups. Uses Supabase REST — no server-only imports.
 */

import { classifyLookupFailure } from "./subscription-access-core.js";

const GRANTING_STATUSES = ["active", "trialing"];

function unconfiguredSubscription() {
  return { outcome: "unconfigured", status: null, granting: false, rowId: null };
}

function edgeConfig(tenantDbId) {
  const id = String(tenantDbId || "").trim();
  const baseUrl = String(process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!id || !baseUrl || !serviceKey) return null;
  return { id, baseUrl, serviceKey };
}

async function restGet(config, query) {
  const response = await fetch(
    `${config.baseUrl}/rest/v1/contractor_subscriptions?${query}`,
    {
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        Accept: "application/json",
      },
      cache: "no-store",
    },
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    return {
      ok: false,
      error: {
        code: body?.code || String(response.status),
        message: body?.message || response.statusText,
      },
    };
  }
  return { ok: true, rows: Array.isArray(body) ? body : [] };
}

function statusQuery(tenantId, status) {
  return new URLSearchParams({
    select: "id,status,created_at",
    tenant_id: `eq.${tenantId}`,
    status: `eq.${status}`,
    order: "created_at.desc,id.desc",
    limit: "1",
  });
}

export async function fetchStripeSubscriptionStatusEdge(tenantDbId) {
  const config = edgeConfig(tenantDbId);
  if (!config) return unconfiguredSubscription();

  try {
    for (const status of GRANTING_STATUSES) {
      const result = await restGet(config, statusQuery(config.id, status));
      if (!result.ok) {
        return {
          outcome: classifyLookupFailure(result.error),
          status: null,
          granting: false,
          rowId: null,
        };
      }
      if (result.rows[0]?.id) {
        return {
          outcome: "found",
          status,
          granting: true,
          rowId: result.rows[0].id,
        };
      }
    }

    const anyQuery = new URLSearchParams({
      select: "id,status,created_at",
      tenant_id: `eq.${config.id}`,
      order: "created_at.desc,id.desc",
      limit: "1",
    });
    const anyResult = await restGet(config, anyQuery);
    if (!anyResult.ok) {
      return {
        outcome: classifyLookupFailure(anyResult.error),
        status: null,
        granting: false,
        rowId: null,
      };
    }
    if (anyResult.rows[0]?.id) {
      return {
        outcome: "found",
        status: String(anyResult.rows[0].status || "").toLowerCase(),
        granting: false,
        rowId: anyResult.rows[0].id,
      };
    }
    return { outcome: "none", status: null, granting: false, rowId: null };
  } catch (error) {
    return {
      outcome: classifyLookupFailure(error),
      status: null,
      granting: false,
      rowId: null,
    };
  }
}

export async function fetchTenantAccessRevocationEdge(tenantDbId) {
  const config = edgeConfig(tenantDbId);
  if (!config) return { outcome: "unconfigured", event: null };

  try {
    const query = new URLSearchParams({
      select: "action,sequence,created_at,actor_user_id,target_user_id,reason",
      tenant_id: `eq.${config.id}`,
      order: "sequence.desc",
      limit: "1",
    });
    const response = await fetch(`${config.baseUrl}/rest/v1/tenant_access_events?${query}`, {
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        outcome: classifyLookupFailure({
          code: body?.code || String(response.status),
          message: body?.message || response.statusText,
        }),
        event: null,
      };
    }
    const row = Array.isArray(body) ? body[0] : null;
    const action = String(row?.action || "").toLowerCase();
    if (action === "revoke" || action === "restore") {
      return { outcome: action, event: row };
    }
    return { outcome: "none", event: null };
  } catch (error) {
    return { outcome: classifyLookupFailure(error), event: null };
  }
}
