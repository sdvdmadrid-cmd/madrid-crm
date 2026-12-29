import { privateJson, requirePrivateTenantApi } from "@/lib/api-zone-guard";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { deleteJobberIntegration } from "@/lib/jobber/oauth";

export async function POST(request) {
  const csrfBlock = applyMutationCsrfGuard(request);
  if (csrfBlock) return csrfBlock;

  const auth = await requirePrivateTenantApi(request, { write: true });
  if (!auth.ok) return auth.response;

  try {
    await deleteJobberIntegration(auth.ctx.tenantDbId);
    return privateJson({ success: true });
  } catch (error) {
    return privateJson(
      { success: false, error: error?.message || "Disconnect failed" },
      { status: 500 },
    );
  }
}
