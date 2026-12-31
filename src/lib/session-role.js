import "server-only";

import { isWorkerRole, normalizeAppRole } from "@/lib/access-control";
import { getProfileByUserId } from "@/lib/profiles";
import { normalizeAuthUser } from "@/lib/supabase-auth";
import { isWorkerSessionCurrent } from "@/lib/worker-api-access";

/**
 * Session cookies keep the role from sign-in for up to a week, so a "worker" cookie is
 * checked against the login before it is trusted:
 * - an owner whose profile was stored as "worker" gets "owner" back
 * - a real worker whose login was disabled or given a new password is ended
 *
 * Other roles are returned as they are, without a lookup.
 * Pass `user` when the request already has a verified Supabase user.
 */
export async function resolveCachedSessionRole(session, { user = null } = {}) {
  const role = normalizeAppRole(session?.role);
  if (!isWorkerRole(role)) return { role, state: "active" };

  const userId = String(session?.userId || "").trim();
  if (!userId) return { role, state: "ended" };

  try {
    let authUser = user?.id === userId ? user : null;
    if (!authUser) {
      const { supabaseAdmin } = await import("@/lib/supabase-admin");
      const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
      if (error && error.status !== 404) throw new Error(error.message);
      authUser = data?.user || null;
    }
    if (!authUser) return { role, state: "ended" };

    if (userId === String(session?.tenantDbId || "").trim()) {
      const profile = await getProfileByUserId(userId);
      if (normalizeAuthUser(authUser, profile).role === "owner") {
        return { role: "owner", state: "active" };
      }
    }

    return {
      role,
      state: isWorkerSessionCurrent({ session, user: authUser }) ? "active" : "ended",
    };
  } catch (error) {
    console.error("[session-role] worker session check failed", error?.message || error);
    return { role, state: "unknown" };
  }
}
