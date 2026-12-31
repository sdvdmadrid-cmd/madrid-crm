import { importTimeEntriesForRun } from "@/lib/payroll-time-service";
import { calculatePayrollRun } from "@/lib/payroll-service";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role, userId } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const syncTime =
      body.syncTime === undefined ? true : Boolean(body.syncTime);

    let timeImport = null;
    if (syncTime) {
      timeImport = await importTimeEntriesForRun({
        tenantDbId,
        role,
        runId: id,
        actorUserId: userId,
      });
    }

    const result = await calculatePayrollRun({
      tenantDbId,
      role,
      runId: id,
    });

    return Response.json({
      success: true,
      data: {
        ...result,
        timeImport,
      },
    });
  } catch (error) {
    console.error("[api/payroll/runs/:id/calculate][POST]", error);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}
