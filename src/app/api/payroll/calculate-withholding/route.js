import { estimateWithholdingFromPayPeriodTime } from "@/lib/payroll-time-aggregation.js";
import { estimatePayrollWithholdingForTenant } from "@/lib/payroll-withholding-estimate.js";
import { assertPayrollEmployeeReadable } from "@/lib/payroll-employee-resolve.js";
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

export async function POST(request) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role, userId } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canRead(role)) return forbiddenResponse();

    const body = await request.json().catch(() => ({}));
    const hourlyRate = Number(body.hourlyRate ?? 0);
    const payType = String(body.payType || "hourly").toLowerCase();

    if (payType === "hourly" && hourlyRate <= 0) {
      return json(
        { success: false, error: "Hourly rate must be greater than zero." },
        400,
      );
    }
    if (payType === "salary" && Number(body.annualSalary ?? 0) <= 0) {
      return json(
        { success: false, error: "Annual salary must be greater than zero." },
        400,
      );
    }

    const periodStart = body.periodStart;
    const periodEnd = body.periodEnd;
    const employeeId = body.employeeId;

    if (employeeId && periodStart && periodEnd) {
      await assertPayrollEmployeeReadable({
        tenantDbId,
        userId,
        role,
        employeeId,
      });
      const bundle = await estimateWithholdingFromPayPeriodTime({
        tenantDbId,
        role,
        employeeId,
        periodStart,
        periodEnd,
      });
      return json({
        success: true,
        data: {
          ...bundle.estimate,
          timeAggregation: bundle.aggregation,
          employee: bundle.employee,
        },
      });
    }

    const data = await estimatePayrollWithholdingForTenant({
      tenantDbId,
      role,
      body,
    });

    return json({ success: true, data });
  } catch (error) {
    console.error("[api/payroll/calculate-withholding][POST]", error);
    return json({ success: false, error: error.message }, 500);
  }
}