import { getJobLaborSummary } from "@/lib/payroll-job-costing";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role  } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canRead(role)) return forbiddenResponse();

    const { jobId } = await params;
    const summary = await getJobLaborSummary(tenantDbId, jobId);
    return Response.json({ success: true, data: summary });
  } catch (error) {
    console.error("[api/payroll/jobs/:jobId/labor][GET]", error);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}
