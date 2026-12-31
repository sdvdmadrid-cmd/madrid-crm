import {
  canDeleteRecords,
  canManageSensitiveData,
  canReadTenantData,
  canSendExternalCommunications,
  canWriteOperationalData,
  getRoleCapabilities,
  isSuperAdminRole,
  isWorkerRole,
  normalizeAppRole,
} from "@/lib/access-control";
import { clearSessionCookie, getSessionFromRequest } from "@/lib/auth";
import { applyComplimentarySessionFields } from "@/lib/complimentary-access";
import {
  getSupabaseUserFromRequest,
  normalizeAuthUser,
  resolveProfileForUser,
} from "@/lib/supabase-auth";
import {
  isSubscriptionBypassPath,
  SUBSCRIPTION_ALLOWED_API_PREFIXES,
  SUBSCRIPTION_ALLOWED_PAGE_PREFIXES,
} from "@/lib/subscription-access-core";
import { requireBusinessAccess } from "@/lib/subscription-access";
import { resolveCachedSessionRole } from "@/lib/session-role";
import {
  isWorkerRequestAllowed,
  isWorkerSessionCurrent,
  workerForbiddenResponse,
} from "@/lib/worker-api-access";

function isBusinessApiPath(request) {
  try {
    const pathname = new URL(request.url).pathname;
    if (!pathname.startsWith("/api/")) return false;
    return !isSubscriptionBypassPath(
      pathname,
      SUBSCRIPTION_ALLOWED_API_PREFIXES,
      SUBSCRIPTION_ALLOWED_PAGE_PREFIXES,
    );
  } catch {
    return false;
  }
}

function anonymousContext() {
  return {
    tenantId: null,
    tenantDbId: null,
    role: null,
    userId: null,
    email: null,
    name: "",
    businessType: "",
    isSubscribed: false,
    billPaymentsSubscribed: false,
    trialEndDate: null,
    isSuperAdmin: false,
    authenticated: false,
    capabilities: getRoleCapabilities(null),
  };
}

/**
 * Closed requests carry no identity, so a route that forgets to return the blocked
 * response still answers as if nobody were signed in.
 */
function closedContext(response) {
  return { ...anonymousContext(), subscriptionBlockedResponse: response };
}

function workerCheckUnavailableResponse() {
  return Response.json(
    { success: false, error: "Unable to check this login right now. Please try again." },
    { status: 503, headers: { "Cache-Control": "private, no-store" } },
  );
}

/** Signs the browser out too, so an ended worker session cannot loop back in. */
export function endedSessionResponse() {
  return Response.json(
    { success: false, error: "Unauthenticated", code: "SESSION_ENDED" },
    {
      status: 401,
      headers: { "Cache-Control": "private, no-store", "Set-Cookie": clearSessionCookie() },
    },
  );
}

/** Rebuilds a cookie-only context when the cached "worker" role turns out to be an owner. */
async function resolveFallbackContext(session, fallback) {
  if (!isWorkerRole(fallback.role)) return fallback;
  const resolved = await resolveCachedSessionRole(session);
  if (resolved.state === "ended") return closedContext(endedSessionResponse());
  if (resolved.state === "unknown") return closedContext(workerCheckUnavailableResponse());
  if (resolved.role === fallback.role) return fallback;
  const capabilities = getRoleCapabilities(resolved.role);
  return {
    ...fallback,
    role: resolved.role,
    isAdmin: capabilities.isAdmin,
    isSuperAdmin: capabilities.isSuperAdmin,
    capabilities,
  };
}

async function enforceBusinessAccessForRequest(request, context) {
  if (context?.authenticated && isWorkerRole(context.role)) {
    return isWorkerRequestAllowed(request) ? context : closedContext(workerForbiddenResponse());
  }
  if (!request || !context?.authenticated || !isBusinessApiPath(request)) {
    return context;
  }
  const { blocked } = await requireBusinessAccess(context);
  if (blocked) {
    return { ...context, subscriptionBlockedResponse: blocked };
  }
  return context;
}

export function getSubscriptionBlockedResponse(context) {
  return context?.subscriptionBlockedResponse || null;
}

export function rejectIfSubscriptionBlocked(context) {
  return getSubscriptionBlockedResponse(context);
}

export function getTenantContext(request) {
  const session = getSessionFromRequest(request);
  if (session?.tenantId) {
    const normalizedRole = normalizeAppRole(session.role);
    const capabilities = getRoleCapabilities(normalizedRole);
    return applyComplimentarySessionFields({
      tenantId: session.tenantId,
      tenantDbId: session.tenantDbId || session.userId || null,
      role: normalizedRole,
      userId: session.userId || "system",
      email: session.email || null,
      name: session.name || "",
      companyName: session.companyName || "",
      businessType: session.businessType || session.industry || "",
      isSubscribed: session.isSubscribed === true,
      billPaymentsSubscribed: session.billPaymentsSubscribed === true,
      trialEndDate: session.trialEndDate || null,
      isAdmin: capabilities.isAdmin,
      isSuperAdmin: isSuperAdminRole(normalizedRole),
      authenticated: true,
      capabilities,
    });
  }

  // No header fallback — never trust client-supplied tenant/role headers.
  // The middleware enforces auth on protected routes; unauthenticated callers
  // hitting public routes (webhooks etc.) must supply tenantId explicitly.
  return anonymousContext();
}

export async function getAuthenticatedTenantContext(request) {
  const session = getSessionFromRequest(request);
  if (!session?.tenantId) {
    return getTenantContext(request);
  }

  const fallback = getTenantContext(request);
  const cookieOnlyContext = async () =>
    enforceBusinessAccessForRequest(request, await resolveFallbackContext(session, fallback));

  try {
    const { user, error } = await getSupabaseUserFromRequest(request);
    if (error) {
      console.error(
        "[tenant] Failed to resolve Supabase user from request",
        error,
      );
      return cookieOnlyContext();
    }

    if (!user?.id) {
      return cookieOnlyContext();
    }

    const profile = await resolveProfileForUser(user, {
      tenantId: fallback.tenantDbId || user.id,
      role: fallback.role,
    });
    const normalized = normalizeAuthUser(user, profile);
    const capabilities = getRoleCapabilities(normalized.role);

    if (isWorkerRole(normalized.role) && !isWorkerSessionCurrent({ session, user })) {
      return closedContext(endedSessionResponse());
    }

    return enforceBusinessAccessForRequest(
      request,
      applyComplimentarySessionFields({
        tenantId: normalized.tenantId || fallback.tenantId,
        tenantDbId: normalized.tenantDbId || fallback.tenantDbId || user.id,
        role: normalized.role || fallback.role,
        userId: user.id,
        email: normalized.email || fallback.email,
        name: normalized.name || fallback.name || "",
        businessType: normalized.businessType || fallback.businessType || "",
        isSubscribed: normalized.isSubscribed === true,
        billPaymentsSubscribed: normalized.billPaymentsSubscribed === true,
        trialEndDate: normalized.trialEndDate || null,
        isAdmin: capabilities.isAdmin,
        isSuperAdmin: isSuperAdminRole(normalized.role),
        authenticated: true,
        supabaseUser: user,
        profile,
        capabilities,
      }),
    );
  } catch (error) {
    console.error("[tenant] Unexpected Supabase user resolution error", error);
    return cookieOnlyContext();
  }
}

export function canRead(role) {
  return canReadTenantData(role);
}

export function canWrite(role) {
  return canWriteOperationalData(role);
}

export function canDelete(role) {
  return canDeleteRecords(role);
}

export function canManageSensitive(role) {
  return canManageSensitiveData(role);
}

export function canSendExternal(role) {
  return canSendExternalCommunications(role);
}

export function forbiddenResponse() {
  return new Response(
    JSON.stringify({ success: false, error: "Forbidden: insufficient role" }),
    {
      status: 403,
      headers: { "Content-Type": "application/json" },
    },
  );
}

export function unauthenticatedResponse() {
  return new Response(
    JSON.stringify({ success: false, error: "Unauthenticated" }),
    {
      status: 401,
      headers: { "Content-Type": "application/json" },
    },
  );
}

/**
 * @deprecated Legacy Mongo-style helper — unused with Supabase.
 * Use `scopeByTenant()` from `@/lib/tenant-scope` on PostgREST query builders.
 */
export function withTenant(baseQuery, tenantId, role) {
  if (isSuperAdminRole(role)) {
    return baseQuery;
  }
  return { ...baseQuery, tenantId };
}

// Re-export the pure derived-row tenant resolver from its own module
// so the unit test in tests/unit/resolve-insert-tenant.test.mjs can
// import it without pulling in the full auth / Supabase tree that
// the rest of this file depends on. Routes can continue to import it
// from "@/lib/tenant" alongside the auth helpers.
export { resolveInsertTenant } from "@/lib/tenant-insert";
