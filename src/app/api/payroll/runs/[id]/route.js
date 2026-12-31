import { PAYROLL_TABLES, MUTABLE_RUN_STATUSES, UNCALCULATED_PAY } from "@/lib/payroll-constants";
import {
  serializePayrollRun,
  serializePayrollRunItem,
} from "@/lib/payroll-serializer";
import {
  assertRunMutable,
  calculatePayrollRun,
  reopenPayrollRun,
  runNeedsCalculation,
} from "@/lib/payroll-service";
import { getPayrollSettingsForTenant } from "@/lib/payroll-settings-service";
import { getRunTimeGaps } from "@/lib/payroll-shift-review.js";
import { runPunchHoursDiffer } from "@/lib/payroll-punch-sync.js";
import { punchHoursByItem } from "@/lib/payroll-punch-sync.js";
import { punchHoursLockedError } from "@/lib/payroll-punch-pay.js";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { scopeByTenant } from "@/lib/tenant-scope";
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

async function loadRunWithItems(id, tenantDbId, role) {
  const { data: run, error } = await scopeByTenant(
    supabaseAdmin.from(PAYROLL_TABLES.RUNS).select("*").eq("id", id).maybeSingle(),
    { tenantDbId, role },
  );
  if (error) throw new Error(error.message);
  if (!run) return null;

  const { data: items, error: itemsError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("*, payroll_employees(*)")
    .eq("tenant_id", tenantDbId)
    .eq("run_id", id)
    .order("created_at", { ascending: true });

  if (itemsError) throw new Error(itemsError.message);

  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  return {
    needsCalculation:
      runNeedsCalculation({ run, items: items || [], settings }) ||
      (await runPunchHoursDiffer({ tenantDbId, run, settings })),
    run: serializePayrollRun(run),
    items: (items || []).map((row) =>
      serializePayrollRunItem(row, row.payroll_employees),
    ),
  };
}

export async function GET(request, { params }) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role  } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canRead(role)) return forbiddenResponse();

    const { id } = await params;
    const payload = await loadRunWithItems(id, tenantDbId, role);
    if (!payload) return json({ success: false, error: "Pay run not found" }, 404);

    const timeGaps = await getRunTimeGaps({ tenantDbId, role, run: payload.run });
    return json({ success: true, data: { ...payload, timeGaps } });
  } catch (error) {
    console.error("[api/payroll/runs/:id][GET]", error);
    return json({ success: false, error: error.message }, 500);
  }
}

export async function PATCH(request, { params }) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role  } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const { id } = await params;
    const body = await request.json();

    const { data: existing, error: existingError } = await scopeByTenant(
      supabaseAdmin.from(PAYROLL_TABLES.RUNS).select("*").eq("id", id).maybeSingle(),
      { tenantDbId, role },
    );
    if (existingError) throw new Error(existingError.message);
    if (!existing) return json({ success: false, error: "Pay run not found" }, 404);

    assertRunMutable(existing.status);

    if (Array.isArray(body.items)) {
      const { data: savedItems, error: savedItemsError } = await supabaseAdmin
        .from(PAYROLL_TABLES.RUN_ITEMS)
        .select("id, employee_id")
        .eq("tenant_id", tenantDbId)
        .eq("run_id", id);
      if (savedItemsError) throw new Error(savedItemsError.message);
      const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
      const { byItem } = await punchHoursByItem({ tenantDbId, run: existing, settings });
      const punchByEmployee = new Map(
        (savedItems || []).map((row) => [row.employee_id, byItem.get(row.id)]),
      );
      const employeeIds = [...new Set(body.items.map((item) => item.employeeId).filter(Boolean))];
      const { data: people, error: peopleError } = employeeIds.length
        ? await supabaseAdmin
            .from(PAYROLL_TABLES.EMPLOYEES)
            .select("id, pay_type")
            .eq("tenant_id", tenantDbId)
            .in("id", employeeIds)
        : { data: [], error: null };
      if (peopleError) throw new Error(peopleError.message);
      const payType = new Map((people || []).map((row) => [row.id, String(row.pay_type || "hourly")]));
      const savedEmployees = new Map((savedItems || []).map((row) => [row.id, row.employee_id]));

      for (const item of body.items) {
        if (!item.employeeId) continue;
        if (payType.get(item.employeeId) === "salary") continue;
        const savedEmployee = savedEmployees.get(item.id);
        const employeeChanged = Boolean(savedEmployee) && savedEmployee !== item.employeeId;
        if (employeeChanged) continue;
        const punch = punchByEmployee.get(item.employeeId);
        const differs = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) >= 0.005;
        if (
          differs(item.hoursRegular, punch?.hoursRegular || 0) ||
          differs(item.hoursOvertime, punch?.hoursOvertime || 0)
        ) {
          throw punchHoursLockedError();
        }
      }
    }

    const updateRow = { updated_at: new Date().toISOString() };
    if ("title" in body) updateRow.title = String(body.title || "");
    if ("notes" in body) updateRow.notes = String(body.notes || "");
    if ("scheduleType" in body) updateRow.schedule_type = String(body.scheduleType || existing.schedule_type);
    if ("periodStart" in body) updateRow.period_start = body.periodStart;
    if ("periodEnd" in body) updateRow.period_end = body.periodEnd;
    if ("payDate" in body) updateRow.pay_date = body.payDate;

    const changesPay =
      existing.status === "calculated" &&
      (Array.isArray(body.items) ||
        ["scheduleType", "periodStart", "periodEnd", "payDate"].some((key) => key in body));
    if (changesPay) await reopenPayrollRun({ tenantDbId, runId: id });

    const { error } = await supabaseAdmin
      .from(PAYROLL_TABLES.RUNS)
      .update(updateRow)
      .eq("id", id);

    if (error) throw new Error(error.message);

    if (Array.isArray(body.items)) {
      const { data: savedItems, error: savedItemsError } = await supabaseAdmin
        .from(PAYROLL_TABLES.RUN_ITEMS)
        .select("id, employee_id")
        .eq("tenant_id", tenantDbId)
        .eq("run_id", id);
      if (savedItemsError) throw new Error(savedItemsError.message);
      const savedEmployees = new Map((savedItems || []).map((row) => [row.id, row.employee_id]));
      const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
      const { byItem } = await punchHoursByItem({ tenantDbId, run: existing, settings });
      const punchByEmployee = new Map(
        (savedItems || []).map((row) => [row.employee_id, byItem.get(row.id)]),
      );

      for (const item of body.items) {
        if (!item.employeeId) continue;
        const savedEmployee = savedEmployees.get(item.id);
        const isNewEmployee = Boolean(savedEmployee) && savedEmployee !== item.employeeId;
        const punch = punchByEmployee.get(item.employeeId);
        const hourly = punch?.payType !== "salary";
        const itemRow = {
          ...UNCALCULATED_PAY,
          tenant_id: tenantDbId,
          run_id: id,
          employee_id: item.employeeId,
          hours_regular: hourly && isNewEmployee ? Number(punch?.hoursRegular || 0) : Number(item.hoursRegular || 0),
          hours_overtime: hourly && isNewEmployee ? Number(punch?.hoursOvertime || 0) : Number(item.hoursOvertime || 0),
          hourly_rate: Number(item.hourlyRate || 0),
          job_id: item.jobId || null,
          notes: String(item.notes || ""),
          updated_at: new Date().toISOString(),
        };
        // The pay run screen does not send these. They belong to the employee, not to the line.
        if ("ptoHours" in item || isNewEmployee) itemRow.pto_hours = Number(item.ptoHours || 0);
        if ("sickHours" in item || isNewEmployee) itemRow.sick_hours = Number(item.sickHours || 0);

        const table = supabaseAdmin.from(PAYROLL_TABLES.RUN_ITEMS);
        const { error: itemError } = await (item.id
          ? table.update(itemRow).eq("tenant_id", tenantDbId).eq("id", item.id).eq("run_id", id)
          : table.upsert(
              { ...itemRow, created_at: itemRow.updated_at },
              { onConflict: "run_id,employee_id" },
            ));
        if (itemError) throw new Error(itemError.message);
        if (isNewEmployee && item.id) {
          const { error: unlinkError } = await supabaseAdmin
            .from(PAYROLL_TABLES.TIME_ENTRIES)
            .update({ pay_run_item_id: null, updated_at: itemRow.updated_at })
            .eq("tenant_id", tenantDbId)
            .eq("pay_run_item_id", item.id);
          if (unlinkError) throw new Error(unlinkError.message);
        }
      }
    }

    if (changesPay) await calculatePayrollRun({ tenantDbId, role, runId: id });

    const payload = await loadRunWithItems(id, tenantDbId, role);
    return json({ success: true, data: payload });
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    if (status === 500) console.error("[api/payroll/runs/:id][PATCH]", error);
    return json({ success: false, error: error.message, code: error?.code || null }, status);
  }
}

export async function DELETE(request, { params }) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role  } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const { id } = await params;
    const { data: existing } = await scopeByTenant(
      supabaseAdmin.from(PAYROLL_TABLES.RUNS).select("status").eq("id", id).maybeSingle(),
      { tenantDbId, role },
    );
    if (!existing) return json({ success: false, error: "Pay run not found" }, 404);
    if (!MUTABLE_RUN_STATUSES.has(existing.status)) {
      return json({ success: false, error: "Approved pay runs cannot be deleted." }, 409);
    }

    const { error } = await supabaseAdmin.from(PAYROLL_TABLES.RUNS).delete().eq("id", id);
    if (error) throw new Error(error.message);

    return json({ success: true });
  } catch (error) {
    console.error("[api/payroll/runs/:id][DELETE]", error);
    return json({ success: false, error: error.message }, 500);
  }
}
