import {
  aggregateEmployeePayPeriodTime,
} from "@/lib/payroll-time-aggregation.js";
import { getPayrollEmployeeByUserId } from "@/lib/payroll-employee-resolve.js";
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

function currentWeekPeriod() {
  const now = new Date();
  const day = now.getUTCDay();
  const diffToMonday = (day + 6) % 7;
  const start = new Date(now);
  start.setUTCDate(now.getUTCDate() - diffToMonday);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const iso = (d) => d.toISOString().slice(0, 10);
  return { periodStart: iso(start), periodEnd: iso(end) };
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

    const url = new URL(request.url);
    const week =
      url.searchParams.get("periodStart") && url.searchParams.get("periodEnd")
        ? {
            periodStart: url.searchParams.get("periodStart"),
            periodEnd: url.searchParams.get("periodEnd"),
          }
        : currentWeekPeriod();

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
      return json({ success: true, data: entry });
    }

    if (action === "clock_out") {
      const entry = await clockOut({
        tenantDbId,
        employeeId: employee.id,
        notes: body.notes || "",
        userId,
        role,
      });
      return json({ success: true, data: entry });
    }

    return json({ success: false, error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("[api/portal/payroll/time][POST]", error);
    return json({ success: false, error: error.message }, 500);
  }
}