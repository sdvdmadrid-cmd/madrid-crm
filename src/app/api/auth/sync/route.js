import { cookies } from "next/headers";
import { buildSessionCookie, createSessionToken } from "@/lib/auth";
import { isLogoutGuardCookieSet } from "@/lib/auth-logout-guard.js";
import {
  buildAppSessionFromSupabaseUser,
  reconcileUserRoleOnLogin,
  resolveProfileForUser,
} from "@/lib/supabase-auth";
import { hydrateSessionSubscriptionFields, ensurePaidAccessFromStripe } from "@/lib/subscription-access";
import { createSupabaseRouteHandlerClient } from "@/lib/supabase-ssr";

const AUTH_DEBUG = process.env.NEXT_PUBLIC_AUTH_DEBUG === "1";

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const trigger = String(body?.trigger || "unknown");

  if (AUTH_DEBUG) {
    console.info("[api/auth/sync] entry", {
      pathname: new URL(request.url).pathname,
      trigger,
      cookieNames: request.cookies.getAll().map((cookie) => cookie.name),
    });
  }

  if (isLogoutGuardCookieSet(request)) {
    return new Response(
      JSON.stringify({ success: true, data: { synced: false, reason: "logged_out" } }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const cookieStore = await cookies();
  const supabase = createSupabaseRouteHandlerClient(cookieStore);

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  console.info("[api/auth/sync] resolving auth session", {
    trigger,
    hasUser: Boolean(user),
    userId: user?.id || null,
    emailConfirmedAt: user?.email_confirmed_at || null,
    error: error?.message || null,
  });

  if (error || !user) {
    // Do NOT clear the app session cookie here.
    // The browser Supabase client fires onAuthStateChange with no session
    // even when a valid server-side FieldBase session cookie exists (set by
    // the auth callback). Clearing the cookie here would destroy that session.
    return new Response(
      JSON.stringify({ success: true, data: { synced: false } }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (!user.email_confirmed_at) {
    return new Response(
      JSON.stringify({ success: true, data: { synced: false, reason: "email_not_confirmed" } }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const reconciledUser = await reconcileUserRoleOnLogin(user);

  const profile = await resolveProfileForUser(reconciledUser, {
    tenantId: reconciledUser.id,
    role: reconciledUser.app_metadata?.role,
  });
  const tenantDbId = profile?.tenantId || reconciledUser.id;
  const subscriptionFields = await hydrateSessionSubscriptionFields({
    tenantDbId,
    userId: reconciledUser.id,
    userMetadata: reconciledUser.user_metadata,
    role: profile?.role,
    trialEndDate: reconciledUser.user_metadata?.trialEndDate || null,
  });

  let appSession = buildAppSessionFromSupabaseUser(
    reconciledUser,
    null,
    profile,
    subscriptionFields,
  );

  if (!appSession.hasBusinessAccess && appSession.role !== "super_admin") {
    const ensured = await ensurePaidAccessFromStripe({
      tenantDbId,
      userId: reconciledUser.id,
      email: reconciledUser.email,
      role: appSession.role,
      isSubscribed: appSession.isSubscribed,
      trialEndDate: appSession.trialEndDate,
      complimentaryAccess: appSession.complimentaryAccess,
    });
    if (ensured.access.hasBusinessAccess) {
      appSession = buildAppSessionFromSupabaseUser(
        reconciledUser,
        null,
        profile,
        {
          stripeSubscriptionStatus: ensured.stripeSubscriptionStatus || "",
          subscriptionOutcome: "found",
          revocationOutcome: subscriptionFields.revocationOutcome || "none",
        },
      );
    }
  }
  const token = createSessionToken(appSession);

  return new Response(
    JSON.stringify({ success: true, data: { synced: true, userId: user.id } }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": buildSessionCookie(token),
      },
    },
  );
}
