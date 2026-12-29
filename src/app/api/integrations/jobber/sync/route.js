import { privateJson, requirePrivateTenantApi } from "@/lib/api-zone-guard";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { isJobberConfigured } from "@/lib/jobber/config";
import { isJobberGraphqlMockEnabled } from "@/lib/jobber/mock-graphql";
import { getJobberIntegrationForTenant } from "@/lib/jobber/oauth";
import { runJobberFullSync } from "@/lib/jobber/sync";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request) {
  const csrfBlock = applyMutationCsrfGuard(request);
  if (csrfBlock) return csrfBlock;

  const auth = await requirePrivateTenantApi(request, { write: true });
  if (!auth.ok) return auth.response;

  if (!isJobberConfigured() && !isJobberGraphqlMockEnabled()) {
    return privateJson(
      {
        success: false,
        error: "Jobber API credentials are not configured on the server.",
      },
      { status: 503 },
    );
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const resume = Boolean(body?.resume);
  let resumeFrom = typeof body?.resumeFrom === "string" ? body.resumeFrom : null;

  if (resume && !resumeFrom) {
    const integration = await getJobberIntegrationForTenant(auth.ctx.tenantDbId);
    const progress = integration?.metadata?.syncProgress;
    if (progress?.status === "running" && progress?.stage) {
      resumeFrom = progress.stage;
    }
  }

  try {
    const summary = await runJobberFullSync({
      tenantId: auth.ctx.tenantDbId,
      userId: auth.ctx.userId,
      resume,
      resumeFrom,
    });

    return privateJson({
      success: true,
      data: summary,
    });
  } catch (error) {
    console.error("[api/integrations/jobber/sync][POST]", error);
    return privateJson(
      {
        success: false,
        error: error?.message || "Jobber sync failed",
      },
      { status: 500 },
    );
  }
}
