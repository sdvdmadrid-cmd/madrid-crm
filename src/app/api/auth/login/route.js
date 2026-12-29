import { buildSessionCookie, clearLogoutGuardCookie, createSessionToken } from "@/lib/auth";
import { clearLegacySessionCookieHeaders } from "@/lib/session-cookie";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  getRequestIp,
  recordFailedLoginAttempt,
} from "@/lib/rate-limit";
import {
  buildAppSessionFromSupabaseUser,
  createSupabaseServerAuthClient,
  findAuthUserByEmail,
  reconcileUserRoleOnLogin,
  resolveProfileForUser,
} from "@/lib/supabase-auth";
import { resolvePostLoginPath } from "@/lib/auth-redirect";
import {
  ensurePaidAccessFromStripe,
  hydrateSessionSubscriptionFields,
} from "@/lib/subscription-access";
import { writeSecurityAudit } from "@/lib/security-audit";

export async function POST(request) {
  try {
    const body = await request.json();
    const email = (body.email || "").trim().toLowerCase();
    const password = (body.password || "").toString();
    const ip = getRequestIp(request);

    if (!email || !password) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "email and password are required",
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    const limitState = await checkLoginRateLimit({ email, ip });
    if (!limitState.allowed) {
      await writeSecurityAudit({
        action: "auth.login.rate_limited",
        metadata: { email, ip, retryAfterSeconds: limitState.retryAfterSeconds },
      });
      return new Response(
        JSON.stringify({
          success: false,
          error: "Too many login attempts. Please try again shortly.",
          code: "RATE_LIMITED",
          retryAfterSeconds: limitState.retryAfterSeconds,
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(limitState.retryAfterSeconds),
          },
        },
      );
    }

    const authClient = createSupabaseServerAuthClient();
    const { data, error } = await authClient.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data?.user) {
      const authUser = await findAuthUserByEmail(email);
      if (authUser && !authUser.email_confirmed_at) {
        return new Response(
          JSON.stringify({
            success: false,
            error:
              "Please verify your email before logging in. Check your inbox.",
            code: "EMAIL_NOT_VERIFIED",
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        );
      }

      await recordFailedLoginAttempt({ email, ip });
      await writeSecurityAudit({
        action: "auth.login.failed",
        userId: authUser?.id || "anonymous",
        tenantId:
          authUser?.app_metadata?.tenant_id ||
          authUser?.user_metadata?.tenant_id ||
          "",
        metadata: { email, ip },
      });
      return new Response(
        JSON.stringify({ success: false, error: "Invalid credentials" }),
        {
          status: 401,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (!data.user.email_confirmed_at) {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            "Please verify your email before logging in. Check your inbox.",
          code: "EMAIL_NOT_VERIFIED",
        }),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    await clearLoginRateLimit({ email, ip });

    const reconciledUser = await reconcileUserRoleOnLogin(data.user);

    const profile = await resolveProfileForUser(reconciledUser, {
      tenantId: data.user.id,
      role: data.user.app_metadata?.role,
    });

    const tenantDbId = profile?.tenantId || reconciledUser.id;
    const subscriptionFields = await hydrateSessionSubscriptionFields({
      tenantDbId,
      userId: reconciledUser.id,
      userMetadata: reconciledUser.user_metadata,
      role: profile?.role,
      complimentaryAccess: false,
      trialEndDate: reconciledUser.user_metadata?.trialEndDate || null,
    });

    let sessionUser = buildAppSessionFromSupabaseUser(
      reconciledUser,
      data.session,
      profile,
      subscriptionFields,
    );

    if (!sessionUser.hasBusinessAccess && sessionUser.role !== "super_admin") {
      const ensured = await ensurePaidAccessFromStripe({
        tenantDbId,
        userId: reconciledUser.id,
        email: reconciledUser.email,
        role: sessionUser.role,
        isSubscribed: sessionUser.isSubscribed,
        trialEndDate: sessionUser.trialEndDate,
        complimentaryAccess: sessionUser.complimentaryAccess,
      });
      if (ensured.access.hasBusinessAccess) {
        sessionUser = buildAppSessionFromSupabaseUser(
          reconciledUser,
          data.session,
          profile,
          {
            stripeSubscriptionStatus: ensured.stripeSubscriptionStatus || "",
            subscriptionOutcome: "found",
            revocationOutcome: subscriptionFields.revocationOutcome || "none",
          },
        );
      }
    }

    const token = createSessionToken(sessionUser);
    const redirectTo = resolvePostLoginPath(
      sessionUser,
      body.redirect || body.next || "",
    );

    const headers = new Headers({ "Content-Type": "application/json" });
    headers.append("Set-Cookie", buildSessionCookie(token));
    for (const cookie of clearLegacySessionCookieHeaders()) {
      headers.append("Set-Cookie", cookie);
    }
    headers.append("Set-Cookie", clearLogoutGuardCookie());

    return new Response(
      JSON.stringify({ success: true, data: sessionUser, redirectTo }),
      {
        status: 200,
        headers,
      },
    );
  } catch (error) {
    const rawMessage =
      error instanceof Error ? String(error.message || "") : "";
    const isConstraintError =
      rawMessage.toLowerCase().includes("violates check constraint") ||
      rawMessage.toLowerCase().includes("profiles_role_check");

    return new Response(
      JSON.stringify({
        success: false,
        error: isConstraintError
          ? "Unable to sign in right now. Please try again in a moment."
          : rawMessage || "Unable to sign in right now.",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}
