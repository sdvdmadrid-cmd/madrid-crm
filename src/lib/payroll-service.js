import "server-only";

import {
  calculatePayrollRunItem,
  normalizeYtdTotals,
  payPeriodsPerYear,
  summarizePayrollRunItems,
} from "./payroll-calculator.js";
import { MUTABLE_RUN_STATUSES, PAYROLL_TABLES } from "./payroll-constants.js";
import { refreshLaborTotalsForRun } from "./payroll-job-costing.js";
import { createPayrollExpenseRecordsForRun } from "./payroll-accounting.js";
import { logPayrollAudit } from "./payroll-corrections.js";
import { setPayrollWorkerLoginEnabled } from "./payroll-employee-auth.js";
import { getCompanyDocumentBranding } from "./company-document-branding.js";
import { sendPayrollApprovalEmail } from "./payroll-email-notifications.js";
import { loadPayrollTaxTables } from "./payroll-tax-tables-server.js";
import { roundMoney } from "./payroll-money.js";
import {
  applyEmployeeSettingsDefaults,
  getPayrollSettingsForTenant,
  resolveRunItemHours,
  taxTablesForEmployee,
} from "./payroll-settings-service.js";
import {
  serializePayrollEmployee,
  serializePayrollRun,
  serializePayrollRunItem,
} from "./payroll-serializer.js";
import { getUnpaidHours } from "./payroll-unpaid-time.js";
import { supabaseAdmin } from "./supabase-admin.js";
import { scopeByTenant } from "./tenant-scope.js";

const lockedError = () => new Error("This pay run is locked and cannot be modified.");

export function assertRunMutable(status) {
  if (!MUTABLE_RUN_STATUSES.has(String(status || "").toLowerCase())) throw lockedError();
}

function needsCalculationError() {
  return Object.assign(new Error("Calculate the pay run before approval."), {
    code: "RUN_NEEDS_CALCULATION",
    statusCode: 409,
  });
}

/**
 * Back to draft before hours change, so the run cannot be approved until it is
 * calculated again, also when that calculation fails.
 */
export async function reopenPayrollRun({ tenantDbId, runId }) {
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .update({ status: "draft", totals: {}, updated_at: new Date().toISOString() })
    .eq("tenant_id", tenantDbId)
    .eq("id", runId)
    .in("status", [...MUTABLE_RUN_STATUSES])
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw lockedError();
}

function calculateRunItem({ item, run, settings, taxTablesBase = {}, ytdBefore }) {
  const scheduleType = run.schedule_type || settings.defaultPaySchedule;
  const employee = applyEmployeeSettingsDefaults(
    serializePayrollEmployee(item.payroll_employees),
    settings,
  );
  const resolvedHours = resolveRunItemHours({
    hoursRegular: item.hours_regular,
    hoursOvertime: item.hours_overtime,
    standardWeeklyHours: settings.standardWeeklyHours,
    scheduleType,
    autoSplitOvertime: settings.autoSplitOvertime !== false,
  });
  const result = calculatePayrollRunItem({
    employee,
    hoursRegular: resolvedHours.hoursRegular,
    hoursOvertime: resolvedHours.hoursOvertime,
    hoursPto: item.pto_hours,
    hoursSick: item.sick_hours,
    hourlyRateOverride: item.hourly_rate || employee.hourlyRate,
    taxTables: taxTablesForEmployee(taxTablesBase, settings, employee),
    ytdBefore,
    payPeriodsPerYear: payPeriodsPerYear(scheduleType),
  });
  return { resolvedHours, result };
}

/** True when the stored pay is not the pay for the stored hours. Takes database rows. */
export function runNeedsCalculation({ run, items = [], settings }) {
  if (run.status === "draft") return items.length > 0;
  if (run.status !== "calculated") return false;
  const differs = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) >= 0.005;
  const paidItems = items.filter((item) => item.payroll_employees);
  return (
    differs(
      run.totals?.grossPay,
      paidItems.reduce((sum, item) => sum + Number(item.gross_pay || 0), 0),
    ) ||
    paidItems.some((item) =>
      differs(item.gross_pay, calculateRunItem({ item, run, settings }).result.grossPay),
    )
  );
}

export async function fetchEmployeeYtdBeforeRun({
  tenantDbId,
  role,
  employeeId,
  periodEnd,
  excludeRunId,
}) {
  const map = await fetchBatchEmployeeYtdBeforeRun({
    tenantDbId,
    role,
    employeeIds: [employeeId],
    periodEnd,
    excludeRunId,
  });
  return map.get(employeeId) || normalizeYtdTotals({});
}

export async function fetchBatchEmployeeYtdBeforeRun({
  tenantDbId,
  role,
  employeeIds = [],
  periodEnd,
  excludeRunId,
}) {
  const result = new Map();
  const ids = [...new Set((employeeIds || []).filter(Boolean))];
  for (const id of ids) result.set(id, normalizeYtdTotals({}));

  if (!ids.length) return result;

  const yearStart = `${String(periodEnd).slice(0, 4)}-01-01`;

  let runsQuery = supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .select("id, period_end, status")
    .eq("tenant_id", tenantDbId)
    .gte("period_end", yearStart)
    .lte("period_end", periodEnd)
    .in("status", ["approved", "finalized"]);

  if (excludeRunId) {
    runsQuery = runsQuery.neq("id", excludeRunId);
  }

  const { data: runs, error: runsError } = await scopeByTenant(runsQuery, {
    tenantDbId,
    role,
  });
  if (runsError) throw new Error(runsError.message);

  const runIds = (runs || []).map((r) => r.id);
  if (!runIds.length) return result;

  const { data: items, error: itemsError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("employee_id, gross_pay, net_pay, deductions, ytd_snapshot")
    .in("employee_id", ids)
    .in("run_id", runIds);

  if (itemsError) throw new Error(itemsError.message);

  for (const item of items || []) {
    const ytd = result.get(item.employee_id) || normalizeYtdTotals({});
    ytd.grossPay += Number(item.gross_pay || 0);
    ytd.netPay += Number(item.net_pay || 0);
    const d = item.deductions || {};
    ytd.federalWithholding += Number(d.federalWithholding || 0);
    ytd.stateWithholding += Number(d.stateWithholding || 0);
    ytd.socialSecurity += Number(d.socialSecurity || 0);
    ytd.medicare += Number(d.medicare || 0);
    result.set(item.employee_id, normalizeYtdTotals(ytd));
  }

  return result;
}

export async function calculatePayrollRun({
  tenantDbId,
  role,
  runId,
}) {
  const { data: run, error: runError } = await scopeByTenant(
    supabaseAdmin.from(PAYROLL_TABLES.RUNS).select("*").eq("id", runId).maybeSingle(),
    { tenantDbId, role },
  );
  if (runError) throw new Error(runError.message);
  if (!run) throw new Error("Pay run not found");
  assertRunMutable(run.status);

  const settingsForPunches = await getPayrollSettingsForTenant({ tenantDbId, role });
  const { applyPunchHoursToRun } = await import("./payroll-punch-sync.js");
  await applyPunchHoursToRun({ tenantDbId, run, settings: settingsForPunches });

  const { data: items, error: itemsError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("*, payroll_employees(*)")
    .eq("tenant_id", tenantDbId)
    .eq("run_id", runId);
  if (itemsError) throw new Error(itemsError.message);

  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const taxTablesBase = await loadPayrollTaxTables({ asOfDate: run.pay_date });
  const calculatedItems = [];
  const employeeIds = (items || []).map((item) => item.employee_id).filter(Boolean);
  const ytdMap = await fetchBatchEmployeeYtdBeforeRun({
    tenantDbId,
    role,
    employeeIds,
    periodEnd: run.period_end,
    excludeRunId: run.id,
  });

  for (const item of items || []) {
    if (!item.payroll_employees) continue;

    const { resolvedHours, result } = calculateRunItem({
      item,
      run,
      settings,
      taxTablesBase,
      ytdBefore: ytdMap.get(item.employee_id) || normalizeYtdTotals({}),
    });

    const updateRow = {
      hours_regular: resolvedHours.hoursRegular,
      hours_overtime: resolvedHours.hoursOvertime,
      gross_pay: result.grossPay,
      deductions: result.deductions,
      employer_taxes: result.employerTaxes,
      net_pay: result.netPay,
      stub_snapshot: {
        ...result.stubSnapshot,
        settingsApplied: {
          standardWeeklyHours: settings.standardWeeklyHours,
          defaultPaySchedule: settings.defaultPaySchedule,
          overtimeAutoSplit: resolvedHours.autoSplitApplied,
        },
      },
      ytd_snapshot: result.ytdAfter,
      updated_at: new Date().toISOString(),
    };

    const { data: updated, error: updateError } = await supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .update(updateRow)
      .eq("tenant_id", tenantDbId)
      .eq("id", item.id)
      .select("*, payroll_employees(*)")
      .single();

    if (updateError) throw new Error(updateError.message);
    calculatedItems.push(serializePayrollRunItem(updated, updated.payroll_employees));
  }

  const totals = summarizePayrollRunItems(calculatedItems);
  const now = new Date().toISOString();

  const { data: updatedRun, error: runUpdateError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .update({
      status: "calculated",
      totals,
      tax_table_version: taxTablesBase.versionLabel || "",
      updated_at: now,
    })
    .eq("id", runId)
    .eq("tenant_id", tenantDbId)
    .in("status", [...MUTABLE_RUN_STATUSES])
    .select("*")
    .maybeSingle();

  if (runUpdateError) throw new Error(runUpdateError.message);
  if (!updatedRun) throw lockedError();

  return {
    run: serializePayrollRun(updatedRun),
    items: calculatedItems,
    totals,
    taxTableVersion: taxTablesBase.versionLabel || "",
  };
}

export async function approvePayrollRun({ tenantDbId, role, runId, userId }) {
  const { data: run, error } = await scopeByTenant(
    supabaseAdmin.from(PAYROLL_TABLES.RUNS).select("*").eq("id", runId).maybeSingle(),
    { tenantDbId, role },
  );
  if (error) throw new Error(error.message);
  if (!run) throw new Error("Pay run not found");
  if (run.status !== "calculated") throw needsCalculationError();

  const [{ data: items, error: itemsError }, settings] = await Promise.all([
    supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .select("*, payroll_employees(*)")
      .eq("tenant_id", tenantDbId)
      .eq("run_id", runId),
    getPayrollSettingsForTenant({ tenantDbId, role }),
  ]);
  if (itemsError) throw new Error(itemsError.message);
  if (runNeedsCalculation({ run, items: items || [], settings })) throw needsCalculationError();
  const { runPunchHoursDiffer } = await import("./payroll-punch-sync.js");
  if (await runPunchHoursDiffer({ tenantDbId, run, settings })) throw needsCalculationError();

  const unpaidHours = await getUnpaidHours({
    tenantDbId,
    run: serializePayrollRun(run),
    timeZone: settings.businessTimeZone,
  });
  if (unpaidHours.size) {
    throw Object.assign(
      new Error("Some hours in these dates are not in this pay run. Calculate it again before approval."),
      { code: "RUN_HAS_UNPAID_HOURS", statusCode: 409 },
    );
  }

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .update({
      status: "approved",
      approved_by: userId || null,
      approved_at: now,
      updated_at: now,
    })
    .eq("id", runId)
    .eq("tenant_id", tenantDbId)
    .eq("status", "calculated")
    .select("*")
    .maybeSingle();

  if (updateError) throw new Error(updateError.message);
  if (!updated) throw needsCalculationError();

  await refreshLaborTotalsForRun({ tenantDbId, runId }).catch((err) => {
    console.warn("[payroll-service] labor totals refresh on approve failed", err?.message);
  });

  await logPayrollAudit({
    tenantDbId,
    actorId: userId,
    entityType: "payroll_run",
    entityId: runId,
    action: "approve",
    beforeSnapshot: run,
    afterSnapshot: updated,
  }).catch(() => {});

  getCompanyDocumentBranding(tenantDbId)
    .then((branding) => {
      if (!branding.email) return null;
      return sendPayrollApprovalEmail({
        tenantId: tenantDbId,
        to: branding.email,
        runTitle: updated.title,
        payDate: updated.pay_date,
        totalNet: updated.totals?.netPay,
        action: "approved",
      });
    })
    .catch(() => {});

  return serializePayrollRun(updated);
}

export async function finalizePayrollRun({ tenantDbId, role, runId, userId }) {
  const { data: run, error } = await scopeByTenant(
    supabaseAdmin.from(PAYROLL_TABLES.RUNS).select("*").eq("id", runId).maybeSingle(),
    { tenantDbId, role },
  );
  if (error) throw new Error(error.message);
  if (!run) throw new Error("Pay run not found");
  if (run.status !== "approved") {
    throw new Error("Approve the pay run before finalizing.");
  }

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .update({
      status: "finalized",
      finalized_at: now,
      updated_at: now,
    })
    .eq("id", runId)
    .eq("tenant_id", tenantDbId)
    .select("*")
    .single();

  if (updateError) throw new Error(updateError.message);

  await refreshLaborTotalsForRun({ tenantDbId, runId }).catch((err) => {
    console.warn("[payroll-service] labor totals refresh failed", err?.message);
  });

  await createPayrollExpenseRecordsForRun({ tenantDbId, runId }).catch((err) => {
    console.warn("[payroll-service] expense records failed", err?.message);
  });

  await logPayrollAudit({
    tenantDbId,
    actorId: userId,
    entityType: "payroll_run",
    entityId: runId,
    action: "finalize",
    beforeSnapshot: run,
    afterSnapshot: updated,
  }).catch(() => {});

  getCompanyDocumentBranding(tenantDbId)
    .then((branding) => {
      if (!branding.email) return null;
      return sendPayrollApprovalEmail({
        tenantId: tenantDbId,
        to: branding.email,
        runTitle: updated.title,
        payDate: updated.pay_date,
        totalNet: updated.totals?.netPay,
        action: "finalized",
      });
    })
    .catch(() => {});

  return serializePayrollRun(updated);
}

export async function listEmployeePayrollHistory({
  tenantDbId,
  role,
  employeeId,
  limit = 50,
}) {
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("*, payroll_runs(id, title, period_start, period_end, pay_date, status)")
    .eq("employee_id", employeeId)
    .eq("tenant_id", tenantDbId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);

  return (data || []).map((row) => ({
    ...serializePayrollRunItem(row),
    run: row.payroll_runs
      ? {
          id: row.payroll_runs.id,
          title: row.payroll_runs.title,
          periodStart: row.payroll_runs.period_start,
          periodEnd: row.payroll_runs.period_end,
          payDate: row.payroll_runs.pay_date,
          status: row.payroll_runs.status,
        }
      : null,
  }));
}

/**
 * Permanently remove an employee when no pay-run history exists.
 * Time entries cascade at the DB layer; run items RESTRICT deletion.
 */
export async function deletePayrollEmployeePermanently({
  tenantDbId,
  role,
  employeeId,
}) {
  const id = String(employeeId || "").trim();
  if (!id) {
    const err = new Error("Invalid employee id");
    err.statusCode = 400;
    throw err;
  }

  const { data: existing, error: loadError } = await scopeByTenant(
    supabaseAdmin
      .from(PAYROLL_TABLES.EMPLOYEES)
      .select("id, tenant_id, user_id")
      .eq("id", id)
      .maybeSingle(),
    { tenantDbId, role },
  );
  if (loadError) throw new Error(loadError.message);
  if (!existing) {
    const err = new Error("Employee not found");
    err.statusCode = 404;
    throw err;
  }

  const { count, error: countError } = await scopeByTenant(
    supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .select("id", { count: "exact", head: true })
      .eq("employee_id", id),
    { tenantDbId, role },
  );
  if (countError) throw new Error(countError.message);
  if (Number(count || 0) > 0) {
    const err = new Error(
      "This employee has payroll history and cannot be permanently deleted. Mark them inactive instead.",
    );
    err.statusCode = 409;
    throw err;
  }

  const { error: deleteError } = await scopeByTenant(
    supabaseAdmin.from(PAYROLL_TABLES.EMPLOYEES).delete().eq("id", id),
    { tenantDbId, role },
  );
  if (deleteError) {
    if (/foreign key|violates.*constraint/i.test(deleteError.message || "")) {
      const err = new Error(
        "Unable to delete employee because related payroll records still exist.",
      );
      err.statusCode = 409;
      throw err;
    }
    throw new Error(deleteError.message);
  }

  if (existing.user_id) {
    await setPayrollWorkerLoginEnabled({
      tenantDbId: existing.tenant_id,
      userId: existing.user_id,
      enabled: false,
    }).catch((err) => {
      console.error("[payroll-service] login switch-off failed", err?.message);
    });
  }

  return { id, deleted: true };
}

export async function countEmployeePayrollHistory({ tenantDbId, role, employeeId }) {
  const id = String(employeeId || "").trim();
  if (!id) return 0;
  const { count, error } = await scopeByTenant(
    supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .select("id", { count: "exact", head: true })
      .eq("employee_id", id),
    { tenantDbId, role },
  );
  if (error) throw new Error(error.message);
  return Number(count || 0);
}

export async function findEmployeeByCreateIdempotencyKey({
  tenantDbId,
  role,
  idempotencyKey,
}) {
  const key = String(idempotencyKey || "").trim();
  if (!key) return null;
  const { data, error } = await scopeByTenant(
    supabaseAdmin
      .from(PAYROLL_TABLES.EMPLOYEES)
      .select("*")
      .eq("create_idempotency_key", key)
      .maybeSingle(),
    { tenantDbId, role },
  );
  if (error) throw new Error(error.message);
  return data ? serializePayrollEmployee(data) : null;
}
