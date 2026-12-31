import { fetchEmployeeTimeRowsForPeriod } from "@/lib/payroll-time-period-queries.js";
import { clockedHours, hasClockTimes } from "@/lib/payroll-punch-pay.js";
import { roundMoney } from "@/lib/payroll-money.js";
import { currentBusinessWeekPeriod } from "@/lib/payroll-business-timezone.js";
import { getPayrollEmployeeByUserId } from "@/lib/payroll-employee-resolve.js";
import { getPayrollSettingsForTenant } from "@/lib/payroll-settings-service.js";
import {
  clockIn,
  clockOut,
  findOpenShifts,
  listTimeEntries,
} from "@/lib/payroll-time-service.js";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { isWorkerRole } from "@/lib/access-control";
import { normalizePunchGps } from "@/lib/payroll-geofence-core.js";
import { toWorkerTimeEntry, toWorkerTimeOverview } from "@/lib/worker-api-access";
import {
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

function json(data, status = 200) {
  return Response.json(data, { status });
}

function punchResponse(entry, role) {
  // Location warnings are for the company. A worker only learns that the punch was saved.
  if (isWorkerRole(role)) return json({ success: true, data: toWorkerTimeEntry(entry) });
  return json({ success: true, data: entry, geofenceWarning: entry.geofenceWarning || null });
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

    const [entries, weekRows, openShifts] = await Promise.all([
      listTimeEntries({
        tenantDbId,
        restrictToEmployeeId: employee.id,
        limit: 100,
      }),
      fetchEmployeeTimeRowsForPeriod({
        tenantDbId,
        employeeId: employee.id,
        periodStart: week.periodStart,
        periodEnd: week.periodEnd,
        timeZone,
      }),
      findOpenShifts({ tenantDbId, employeeId: employee.id }),
    ]);
    const clockedEntries = (entries.items || [])
      .filter(hasClockTimes)
      .slice(0, 40)
      .map((entry) => ({ ...entry, hours: clockedHours(entry) }));
    const weekHours = roundMoney(
      (weekRows || []).reduce((sum, row) => sum + clockedHours(row), 0),
    );
    const open = openShifts.current
      ? { id: openShifts.current.id, clock_in: openShifts.current.clock_in }
      : null;
    const shiftNeedsReview = openShifts.inReview.length > 0;

    if (isWorkerRole(role)) {
      return json({
        success: true,
        data: toWorkerTimeOverview({
          employeeName: [employee.first_name, employee.last_name].filter(Boolean).join(" "),
          timeZone,
          openClock: open,
          shiftNeedsReview,
          entries: clockedEntries,
          aggregation: { totalHours: weekHours },
          period: week,
        }),
      });
    }

    return json({
      success: true,
      data: {
        employeeId: employee.id,
        businessTimeZone: timeZone,
        openClock: open,
        shiftNeedsReview,
        recentEntries: clockedEntries,
        weekAggregation: { totalHours: weekHours },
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
    // Workers send a punch and their location. Job, notes and other fields are ignored.
    const punch = isWorkerRole(role)
      ? {
          metadata: {
            gps: normalizePunchGps(body.metadata) || undefined,
            locationReason: body.metadata?.locationReason,
          },
        }
      : { jobId: body.jobId, notes: body.notes || "", metadata: body.metadata || {} };

    if (action === "clock_in") {
      const entry = await clockIn({
        tenantDbId,
        employeeId: employee.id,
        jobId: punch.jobId,
        userId,
        role,
        metadata: punch.metadata,
        source: "employee",
      });
      return punchResponse(entry, role);
    }

    if (action === "clock_out") {
      const entry = await clockOut({
        tenantDbId,
        employeeId: employee.id,
        notes: punch.notes || "",
        userId,
        role,
        metadata: punch.metadata,
        source: "employee",
      });
      return punchResponse(entry, role);
    }

    return json({ success: false, error: "Unsupported action." }, 400);
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    if (status === 500) console.error("[api/portal/payroll/time][POST]", error);
    return json({ success: false, error: error.message, code: error?.code || null }, status);
  }
}