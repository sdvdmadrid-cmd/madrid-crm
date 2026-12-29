import { normalizeUuid } from "./supabase-db.js";
import { classifyLookupFailure, LOOKUP_UNCONFIGURED } from "./subscription-access-core.js";

/**
 * Target tenant for an administrative lock.
 * Profile uuid wins when present. Metadata must match it.
 * The administrator's tenant is never an input.
 */
export function resolveTargetTenantMapping({
  profileTenantId = null,
  metadataTenantId = null,
} = {}) {
  const profileText = String(profileTenantId ?? "").trim();
  const metadataText = String(metadataTenantId ?? "").trim();
  const profileUuid = profileText ? normalizeUuid(profileText) : null;
  const metadataUuid = metadataText ? normalizeUuid(metadataText) : null;

  if (profileText && !profileUuid) {
    return { ok: false, code: "invalid_tenant" };
  }
  if (metadataText && !metadataUuid) {
    return { ok: false, code: "invalid_tenant" };
  }
  if (profileUuid && metadataUuid && profileUuid !== metadataUuid) {
    return { ok: false, code: "tenant_mismatch" };
  }
  if (profileUuid) return { ok: true, tenantId: profileUuid };
  if (metadataUuid) return { ok: true, tenantId: metadataUuid };
  return { ok: false, code: "missing_tenant" };
}

export async function recordTenantAccessEvent({
  tenantId,
  action,
  actorUserId,
  targetUserId,
  reason,
} = {}) {
  const tenant = normalizeUuid(tenantId);
  const actor = normalizeUuid(actorUserId);
  const target = normalizeUuid(targetUserId);
  const cleanedReason = String(reason || "").trim();
  if (!tenant || !actor || !target || !cleanedReason || cleanedReason.length > 500) {
    return { ok: false, code: "invalid_input" };
  }

  const { supabaseAdmin } = await import("@/lib/supabase-admin");
  const { data, error } = await supabaseAdmin.rpc("record_tenant_access_event", {
    p_tenant_id: tenant,
    p_action: action,
    p_actor_user_id: actor,
    p_target_user_id: target,
    p_reason: cleanedReason,
  });

  if (error) {
    const outcome = classifyLookupFailure(error);
    return {
      ok: false,
      code: outcome === LOOKUP_UNCONFIGURED ? "unavailable" : "error",
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  return { ok: true, event: row || null };
}
