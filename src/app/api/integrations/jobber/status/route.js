import { privateJson, requirePrivateTenantApi } from "@/lib/api-zone-guard";
import { isJobberConfigured } from "@/lib/jobber/config";
import { isJobberGraphqlMockEnabled } from "@/lib/jobber/mock-graphql";
import { getJobberIntegrationForTenant } from "@/lib/jobber/oauth";

export async function GET(request) {
  const auth = await requirePrivateTenantApi(request);
  if (!auth.ok) return auth.response;

  const integration = await getJobberIntegrationForTenant(auth.ctx.tenantDbId);
  const metadata =
    integration?.metadata && typeof integration.metadata === "object"
      ? integration.metadata
      : {};
  const syncProgress =
    metadata.syncProgress && typeof metadata.syncProgress === "object"
      ? metadata.syncProgress
      : null;

  return privateJson({
    success: true,
    data: {
      configured: isJobberConfigured() || isJobberGraphqlMockEnabled(),
      mockMode: isJobberGraphqlMockEnabled(),
      connected: Boolean(integration?.access_token),
      accountName: metadata.accountName || "",
      accountId: metadata.accountId || "",
      lastSyncAt: metadata.lastSyncAt || null,
      lastSyncSummary: metadata.lastSyncSummary || null,
      syncProgress,
    },
  });
}
