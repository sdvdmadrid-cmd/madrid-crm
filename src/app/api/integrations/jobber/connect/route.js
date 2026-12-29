import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createSessionToken } from "@/lib/auth";
import {
  JOBBER_CLIENT_ID,
  JOBBER_OAUTH_AUTHORIZE_URL,
  JOBBER_OAUTH_COOKIE,
  JOBBER_REDIRECT_URI,
  isJobberConfigured,
} from "@/lib/jobber/config";
import { isJobberGraphqlMockEnabled } from "@/lib/jobber/mock-graphql";
import {
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

function buildOauthCookie(value, maxAgeSeconds = 600) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${JOBBER_OAUTH_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export async function GET(request) {
  const context = await getAuthenticatedTenantContext(request);
  const subscriptionBlocked = getSubscriptionBlockedResponse(context);
  if (subscriptionBlocked) return subscriptionBlocked;
  if (!context?.authenticated || !context.userId) {
    return unauthenticatedResponse();
  }

  // Isolated mock: one-click connect without live Jobber OAuth.
  if (isJobberGraphqlMockEnabled()) {
    return NextResponse.redirect(
      new URL("/api/integrations/jobber/mock-connect", request.url),
    );
  }

  if (!isJobberConfigured()) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Jobber integration is not configured. Set JOBBER_CLIENT_ID and JOBBER_CLIENT_SECRET.",
      },
      { status: 503 },
    );
  }

  const nonce = crypto.randomBytes(24).toString("hex");
  const state = createSessionToken({
    type: "jobber_oauth",
    nonce,
    userId: context.userId,
    tenantDbId: context.tenantDbId,
  });

  const params = new URLSearchParams({
    response_type: "code",
    client_id: JOBBER_CLIENT_ID,
    redirect_uri: JOBBER_REDIRECT_URI,
    state,
  });

  const response = NextResponse.redirect(
    `${JOBBER_OAUTH_AUTHORIZE_URL}?${params.toString()}`,
  );
  response.headers.append("Set-Cookie", buildOauthCookie(nonce));
  return response;
}
