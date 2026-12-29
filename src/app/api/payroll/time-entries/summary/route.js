import { isWorkerRole } from "@/lib/access-control.js";
import {
  assertPayrollEmployeeReadable,
  getPayrollEmployeeByUserId,
} from "@/lib/payroll-employee-resolve.js";
import {
  aggregateEmployeePayPeriodTime,
  estimateWithholdingFromPayPeriodTime,
} from "@/lib/payroll-time-aggregation.js";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

function json(data, status = 200) {
  return Response.json(data, { status });
}

export async function GET(request) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role, userId } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canRead(role)) return forbiddenResponse();

    const url = new URL(request.url);
    const periodStart = url.searchParams.get("periodStart");
    const periodEnd = url.searchParams.get("periodEnd");
    let employeeId = url.searchParams.get("employeeId") || undefined;
    const includePayEstimate =
      String(url.searchParams.get("includePayEstimate") || "").toLowerCase() === "true";

    if (!periodStart || !periodEnd) {
      return json(
        { success: false, error: "periodStart and periodEnd are required (YYYY-MM-DD)." },
        400,
      );
    }

    if (isWorkerRole(role)) {
      const linked = await getPayrollEmployeeByUserId({ tenantDbId, userId });
      if (!linked) {
        return json(
          { success: false, error: "No payroll profile linked to your account." },
          404,
        );
      }
      employeeId = linked.id;
    } else if (!employeeId) {
      return json(
        { success: false, error: "employeeId is required for this role." },
        400,
      );
    }

    await assertPayrollEmployeeReadable({
      tenantDbId,
      userId,
      role,
      employeeId,
    });

    const aggregation = await aggregateEmployeePayPeriodTime({
      tenantDbId,
      role,
      employeeId,
      periodStart,
      periodEnd,
    });

    let payEstimate = null;
    if (includePayEstimate) {
      const bundle = await estimateWithholdingFromPayPeriodTime({
        tenantDbId,
        role,
        employeeId,
        periodStart,
        periodEnd,
      });
      payEstimate = {
        employee: bundle.employee,
        estimate: bundle.estimate,
      };
    }

    return json({
      success: true,
      data: {
        aggregation,
        payEstimate,
      },
    });
  } catch (error) {
    console.error("[api/payroll/time-entries/summary][GET]", error);
    return json({ success: false, error: error.message }, 500);
  }
}