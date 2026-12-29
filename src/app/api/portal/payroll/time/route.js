import {
  aggregateEmployeePayPeriodTime,
} from "@/lib/payroll-time-aggregation.js";
import { currentBusinessWeekPeriod } from "@/lib/payroll-business-timezone.js";
import { getPayrollEmployeeByUserId } from "@/lib/payroll-employee-resolve.js";
import { getPayrollSettingsForTenant } from "@/lib/payroll-settings-service.js";
import {
  clockIn,
  clockOut,
  listTimeEntries,
} from "@/lib/payroll-time-service.js";
import { PAYROLL_TABLES } from "@/lib/payroll-constants.js";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { supabaseAdmin } from "@/lib/supabase-admin.js";
import {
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
    const { authenticated, tenantDbId, userId, role } = context;
    if (!authenticated) return unauthenticatedResponse();

    const employee = await getPayrollEmployeeByUserId({ tenantDbId, userId });
    if (!employee) {
      return json(
        { success: false, error: "No employee profile linked to your account." },
        404,
      );
    }

    const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
    const timeZone = settings.businessTimeZone;

    const url = new URL(request.url);
    const week =
      url.searchParams.get("periodStart") && url.searchParams.get("periodEnd")
        ? {
            periodStart: url.searchParams.get("periodStart"),
            periodEnd: url.searchParams.get("periodEnd"),
            timeZone,
          }
        : currentBusinessWeekPeriod({
            timeZone,
            weekStartDay: settings.payWeekStartDay,
          });

    const [entries, aggregation] = await Promise.all([
      listTimeEntries({
        tenantDbId,
        restrictToEmployeeId: employee.id,
        limit: 40,
      }),
      aggregateEmployeePayPeriodTime({
        tenantDbId,
        role,
        employeeId: employee.id,
        periodStart: week.periodStart,
        periodEnd: week.periodEnd,
      }),
    ]);

    const { data: open } = await supabaseAdmin
      .from(PAYROLL_TABLES.TIME_ENTRIES)
      .select("id, clock_in")
      .eq("tenant_id", tenantDbId)
      .eq("employee_id", employee.id)
      .eq("status", "open")
      .is("clock_out", null)
      .maybeSingle();

    return json({
      success: true,
      data: {
        employeeId: employee.id,
        businessTimeZone: timeZone,
        openClock: open || null,
        recentEntries: entries.items,
        weekAggregation: aggregation,
        period: week,
      },
    });
  } catch (error) {
    console.error("[api/portal/payroll/time][GET]", error);
    return json({ success: false, error: error.message }, 500);
  }
}

export async function POST(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, userId, role } = context;
    if (!authenticated) return unauthenticatedResponse();

    const employee = await getPayrollEmployeeByUserId({ tenantDbId, userId });
    if (!employee) {
      return json(
        { success: false, error: "No employee profile linked to your account." },
        404,
      );
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || "").toLowerCase();

    if (action === "clock_in") {
      const entry = await clockIn({
        tenantDbId,
        employeeId: employee.id,
        jobId: body.jobId,
        userId,
        role,
        metadata: body.metadata || {},
      });
      return json({
        success: true,
        data: entry,
        geofenceWarning: entry.geofenceWarning || null,
      });
    }

    if (action === "clock_out") {
      const entry = await clockOut({
        tenantDbId,
        employeeId: employee.id,
        notes: body.notes || "",
        userId,
        role,
        metadata: body.metadata || {},
      });
      return json({
        success: true,
        data: entry,
        geofenceWarning: entry.geofenceWarning || null,
      });
    }

    return json({ success: false, error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("[api/portal/payroll/time][POST]", error);
    const status = error?.code === "GEOFENCE_OUTSIDE" ? 400 : 500;
    return json({ success: false, error: error.message, code: error?.code || null }, status);
  }
}