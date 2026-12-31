import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { issuePayrollWorkerLogin } from "@/lib/payroll-employee-auth.js";
import { writeSecurityAudit } from "@/lib/security-audit";
import {
  canManageSensitive,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

/** Creates a worker login, or gives an existing one a new password. Shown once. */
export async function POST(request, { params }) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role, userId } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canManageSensitive(role)) return forbiddenResponse();

    const { id } = await params;
    const login = await issuePayrollWorkerLogin({ tenantDbId, employeeId: id });

    await writeSecurityAudit({
      action: `payroll.worker_login.${login.action}`,
      userId,
      tenantId: tenantDbId,
      metadata: { employeeId: id, workerUserId: login.userId },
    });

    return json({
      success: true,
      data: { action: login.action, userId: login.userId },
      workerCredentials: { email: login.email, initialPassword: login.initialPassword },
    });
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    if (status === 500) console.error("[api/payroll/employees/:id/login][POST]", error?.message);
    return json({ success: false, error: error?.message || "Unable to update login" }, status);
  }
}
