import "server-only";

import { PAYROLL_TABLES } from "./payroll-constants.js";
import { fetchTenantTimeRowsForPeriod } from "./payroll-time-period-queries.js";
import { isPayableTimeEntry, payableHours } from "./payroll-punch-pay.js";
import { supabaseAdmin } from "./supabase-admin.js";

/**
 * Payable hours per employee in the run's dates that no pay run has taken.
 * `run` is a serialized pay run. Shifts without a clock-out are not payable yet.
 */
export async function getUnpaidHours({ tenantDbId, run, timeZone }) {
  // A draft takes its hours when it is calculated, so nothing is missing from it.
  if (["draft", "void"].includes(run.status) || run.runType === "correction") return new Map();

  const [entries, { data: items, error }] = await Promise.all([
    fetchTenantTimeRowsForPeriod({
      tenantDbId,
      periodStart: run.periodStart,
      periodEnd: run.periodEnd,
      timeZone,
    }),
    supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .select("id, employee_id, hours_regular, hours_overtime, pto_hours, sick_hours")
      .eq("tenant_id", tenantDbId)
      .eq("run_id", run.id),
  ]);
  if (error) throw new Error(error.message);

  const waiting = new Map();
  const add = (map, employeeId, hours) => map.set(employeeId, (map.get(employeeId) || 0) + hours);
  for (const entry of entries) {
    if (!entry.pay_run_item_id && isPayableTimeEntry(entry)) {
      add(waiting, entry.employee_id, payableHours(entry));
    }
  }

  // A closed run cannot take entries anymore, so hours typed into it may be these hours.
  // A calculated run still can, and typed hours may belong to another day.
  if (run.status !== "calculated") {
    const typed = new Map();
    for (const item of items || []) {
      for (const key of ["hours_regular", "hours_overtime", "pto_hours", "sick_hours"]) {
        add(typed, item.employee_id, Number(item[key] || 0));
      }
    }
    const itemIds = new Set((items || []).map((item) => item.id));
    for (const entry of entries) {
      if (itemIds.has(entry.pay_run_item_id) && isPayableTimeEntry(entry)) {
        add(typed, entry.employee_id, -payableHours(entry));
      }
    }
    for (const [employeeId, hours] of typed) {
      if (waiting.has(employeeId)) add(waiting, employeeId, -Math.max(0, hours));
    }
  }
  return new Map([...waiting].filter(([, hours]) => hours > 0.01));
}
