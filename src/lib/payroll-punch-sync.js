import "server-only";

import { PAYROLL_TABLES } from "./payroll-constants.js";
import { buildPayPeriodRunLineFromRows } from "./payroll-time-aggregation-core.js";
import { isPayableTimeEntry, payableHours } from "./payroll-punch-pay.js";
import { supabaseAdmin } from "./supabase-admin.js";

function lineFromEntries(entries, settings, scheduleType) {
  const payable = (entries || []).filter(isPayableTimeEntry).map((entry) => ({
    employee_id: entry.employee_id,
    hours: payableHours(entry),
    entry_type: entry.entry_type,
    hourly_rate: entry.hourly_rate,
  }));
  if (!payable.length) {
    return { hoursRegular: 0, hoursOvertime: 0, ptoHours: 0, sickHours: 0, hasLeave: false };
  }
  const line = buildPayPeriodRunLineFromRows(payable, settings, scheduleType);
  return {
    hoursRegular: line.hoursRegular,
    hoursOvertime: line.hoursOvertime,
    ptoHours: line.ptoHours,
    sickHours: line.sickHours,
    hasLeave: payable.some((entry) => entry.entry_type === "pto" || entry.entry_type === "sick"),
  };
}

/** Hours this run should pay, from the time records already linked to each line. */
export async function punchHoursByItem({ tenantDbId, run, settings }) {
  const { data: items, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("id, employee_id, hours_regular, hours_overtime, pto_hours, sick_hours, payroll_employees(*)")
    .eq("tenant_id", tenantDbId)
    .eq("run_id", run.id);
  if (error) throw new Error(error.message);

  const itemIds = (items || []).map((item) => item.id);
  let entries = [];
  if (itemIds.length) {
    const linked = await supabaseAdmin
      .from(PAYROLL_TABLES.TIME_ENTRIES)
      .select("id, employee_id, entry_type, hours, hourly_rate, clock_in, clock_out, pay_run_item_id, status")
      .eq("tenant_id", tenantDbId)
      .in("pay_run_item_id", itemIds);
    if (linked.error) throw new Error(linked.error.message);
    entries = linked.data || [];
  }

  const scheduleType = run.schedule_type || settings.defaultPaySchedule;
  const byItem = new Map();
  for (const item of items || []) {
    const payType = String(item.payroll_employees?.pay_type || "hourly");
    const line = lineFromEntries(
      entries.filter(
        (entry) => entry.pay_run_item_id === item.id && entry.employee_id === item.employee_id,
      ),
      settings,
      scheduleType,
    );
    byItem.set(item.id, { ...line, payType, employeeId: item.employee_id });
  }
  return { items: items || [], byItem };
}

/** True when a calculated hourly line does not match the linked clock hours. */
export async function runPunchHoursDiffer({ tenantDbId, run, settings }) {
  if (run.status !== "calculated") return false;
  const { items, byItem } = await punchHoursByItem({ tenantDbId, run, settings });
  return items.some((item) => {
    const punch = byItem.get(item.id);
    if (!punch || punch.payType === "salary") return false;
    return (
      Math.abs(Number(item.hours_regular || 0) - punch.hoursRegular) >= 0.005 ||
      Math.abs(Number(item.hours_overtime || 0) - punch.hoursOvertime) >= 0.005
    );
  });
}

/** Writes clock hours onto each hourly line before pay is calculated. */
export async function applyPunchHoursToRun({ tenantDbId, run, settings }) {
  const { items, byItem } = await punchHoursByItem({ tenantDbId, run, settings });
  for (const item of items) {
    const punch = byItem.get(item.id);
    if (!punch || punch.payType === "salary") continue;
    const update = {
      hours_regular: punch.hoursRegular,
      hours_overtime: punch.hoursOvertime,
      updated_at: new Date().toISOString(),
    };
    if (punch.hasLeave) {
      update.pto_hours = punch.ptoHours;
      update.sick_hours = punch.sickHours;
    }
    const { error } = await supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .update(update)
      .eq("tenant_id", tenantDbId)
      .eq("id", item.id);
    if (error) throw new Error(error.message);
  }
}
