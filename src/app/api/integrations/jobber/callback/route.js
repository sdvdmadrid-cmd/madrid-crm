import { NextResponse } from "next/server";
import { parseCookieHeader, verifySessionToken } from "@/lib/auth";
import { JOBBER_OAUTH_COOKIE } from "@/lib/jobber/config";
import {
  exchangeJobberAuthorizationCode,
  fetchJobberAccount,
  upsertJobberIntegration,
} from "@/lib/jobber/oauth";
import {
  getAuthenticatedTenantContext,
  unauthenticatedResponse,
} from "@/lib/tenant";

function clearOauthCookie() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${JOBBER_OAUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export async function GET(req) {
  const context = await getAuthenticatedTenantContext(req);
  if (!context?.authenticated || !context.userId) {
    return unauthenticatedResponse();
  }

  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");

  if (oauthError) {
    const response = NextResponse.redirect(
      new URL("/clients?jobber=denied", req.url),
    );
    response.headers.append("Set-Cookie", clearOauthCookie());
    return response;
  }

  if (!code || !state) {
    return NextResponse.json(
      { success: false, error: "Missing code or state" },
      { status: 400 },
    );
  }

  const statePayload = verifySessionToken(state);
  const cookieMap = parseCookieHeader(req.headers.get("cookie") || "");
  const cookieNonce = cookieMap[JOBBER_OAUTH_COOKIE] || "";

  if (
    !statePayload ||
    statePayload.type !== "jobber_oauth" ||
    statePayload.userId !== context.userId ||
    !cookieNonce ||
    cookieNonce !== statePayload.nonce
  ) {
    const response = NextResponse.json(
      { success: false, error: "Invalid Jobber OAuth state" },
      { status: 400 },
    );
    response.headers.append("Set-Cookie", clearOauthCookie());
    return response;
  }

  try {
    const tokenData = await exchangeJobberAuthorizationCode(code);
    const account = await fetchJobberAccount(tokenData.access_token);
    const expiresAt = tokenData.expires_in
      ? new Date(Date.now() + Number(tokenData.expires_in) * 1000).toISOString()
      : null;

    await upsertJobberIntegration({
      userId: context.userId,
      tenantId: context.tenantDbId,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || null,
      expiresAt,
      metadata: {
        accountId: account?.id || "",
        accountName: account?.name || "",
        connectedAt: new Date().toISOString(),
      },
    });

    // Auto-start import after successful connect (one contractor step).
    const response = NextResponse.redirect(
      new URL("/clients?jobber=connected&import=1", req.url),
    );
    response.headers.append("Set-Cookie", clearOauthCookie());
    return response;
  } catch (error) {
    const response = NextResponse.redirect(
      new URL(
        `/clients?jobber=error&message=${encodeURIComponent(error.message || "connect_failed")}`,
        req.url,
      ),
    );
    response.headers.append("Set-Cookie", clearOauthCookie());
    return response;
  }
}
