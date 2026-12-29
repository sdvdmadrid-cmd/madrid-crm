import { NextResponse } from "next/server";
import { privateJson, requirePrivateTenantApi } from "@/lib/api-zone-guard";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { isJobberGraphqlMockEnabled } from "@/lib/jobber/mock-graphql";
import { upsertJobberIntegration } from "@/lib/jobber/oauth";

/**
 * Isolated-only helper: connect a mock Jobber account without OAuth secrets.
 * Disabled in production.
 */
export async function GET(request) {
  if (!isJobberGraphqlMockEnabled()) {
    return NextResponse.json(
      { success: false, error: "Jobber mock connect is disabled" },
      { status: 404 },
    );
  }

  const auth = await requirePrivateTenantApi(request, { write: true });
  if (!auth.ok) return auth.response;

  await upsertJobberIntegration({
    userId: auth.ctx.userId,
    tenantId: auth.ctx.tenantDbId,
    accessToken: "mock-access-token",
    refreshToken: "mock-refresh-token",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    metadata: {
      accountId: "jb-acct-mock",
      accountName: "Mock Jobber Co",
      connectedAt: new Date().toISOString(),
      mock: true,
    },
  });

  return NextResponse.redirect(
    new URL("/clients?jobber=connected&import=1", request.url),
  );
}

export async function POST(request) {
  const csrfBlock = applyMutationCsrfGuard(request);
  if (csrfBlock) return csrfBlock;

  if (!isJobberGraphqlMockEnabled()) {
    return privateJson(
      { success: false, error: "Jobber mock connect is disabled" },
      { status: 404 },
    );
  }

  const auth = await requirePrivateTenantApi(request, { write: true });
  if (!auth.ok) return auth.response;

  await upsertJobberIntegration({
    userId: auth.ctx.userId,
    tenantId: auth.ctx.tenantDbId,
    accessToken: "mock-access-token",
    refreshToken: "mock-refresh-token",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    metadata: {
      accountId: "jb-acct-mock",
      accountName: "Mock Jobber Co",
      connectedAt: new Date().toISOString(),
      mock: true,
    },
  });

  return privateJson({ success: true, data: { connected: true, mock: true } });
}
