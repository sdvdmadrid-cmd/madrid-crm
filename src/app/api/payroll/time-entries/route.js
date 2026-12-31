import { isWorkerRole } from "@/lib/access-control.js";
import {
  getPayrollEmployeeByUserId,
  resolvePayrollEmployeeForTimeAction,
} from "@/lib/payroll-employee-resolve.js";
import {
  approveTimeEntry,
  clockIn,
  clockOut,
  createManualTimeEntry,
  getEmployeeNames,
  listTimeEntries,
} from "@/lib/payroll-time-service";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canRead,
  canWrite,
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
    let employeeId = url.searchParams.get("employeeId") || undefined;

    let restrictToEmployeeId;
    if (isWorkerRole(role)) {
      const linked = await getPayrollEmployeeByUserId({ tenantDbId, userId });
      if (!linked) {
        return json(
          { success: false, error: "No payroll profile linked to your account." },
          404,
        );
      }
      restrictToEmployeeId = linked.id;
      if (employeeId && String(employeeId) !== String(linked.id)) {
        return forbiddenResponse();
      }
      employeeId = linked.id;
    }
    const jobId = url.searchParams.get("jobId") || undefined;
    const status = url.searchParams.get("status") || undefined;
    const limit = Number(url.searchParams.get("limit") || 100);
    const offset = Number(url.searchParams.get("offset") || 0);

    const result = await listTimeEntries({
      tenantDbId,
      employeeId,
      jobId,
      status,
      limit,
      offset,
      restrictToEmployeeId,
    });

    const names = await getEmployeeNames({
      tenantDbId,
      employeeIds: result.items.map((item) => item.employeeId),
    });
    const items = result.items.map((item) => ({
      ...item,
      employeeName: names.get(item.employeeId) || "",
    }));

    return json({ success: true, data: { ...result, items } });
  } catch (error) {
    console.error("[api/payroll/time-entries][GET]", error);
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
    const { authenticated, tenantDbId, role, userId  } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const body = await request.json();
    const action = String(body.action || "manual").toLowerCase();

    if (action === "clock_in") {
      const entry = await clockIn({
        tenantDbId,
        employeeId: body.employeeId,
        jobId: body.jobId,
        hourlyRate: body.hourlyRate,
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
        employeeId: body.employeeId,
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

    if (action === "approve") {
      const entry = await approveTimeEntry({
        tenantDbId,
        entryId: body.entryId,
      });
      return json({ success: true, data: entry });
    }

    if (isWorkerRole(role)) {
      return forbiddenResponse();
    }

    await resolvePayrollEmployeeForTimeAction({
      tenantDbId,
      userId,
      role,
      requestedEmployeeId: body.employeeId,
    });

    const entry = await createManualTimeEntry({
      tenantDbId,
      employeeId: body.employeeId,
      jobId: body.jobId,
      entryType: body.entryType || "regular",
      hours: body.hours,
      hourlyRate: body.hourlyRate,
      notes: body.notes || "",
      userId,
    });
    return json({ success: true, data: entry });
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    if (status === 500) console.error("[api/payroll/time-entries][POST]", error);
    return json({ success: false, error: error.message, code: error?.code || null }, status);
  }
}
