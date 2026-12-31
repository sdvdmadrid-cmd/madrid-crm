import "server-only";

import { PAYROLL_TABLES, MUTABLE_RUN_STATUSES, UNCALCULATED_PAY } from "./payroll-constants.js";
import { reopenPayrollRun } from "./payroll-service.js";
import { logPayrollAudit } from "./payroll-corrections.js";
import { resolvePayrollEmployeeForTimeAction } from "./payroll-employee-resolve.js";
import { roundMoney } from "./payroll-money.js";
import { getPayrollSettingsForTenant } from "./payroll-settings-service.js";
import { fetchTenantTimeRowsForPeriod } from "./payroll-time-period-queries.js";
import { buildPayPeriodRunLineFromRows } from "./payroll-time-aggregation-core.js";
import {
  computeHoursFromClock,
  groupTimeEntriesByEmployee,
} from "./payroll-time-utils.js";
import { supabaseAdmin } from "./supabase-admin.js";
import { scopeByTenant } from "./tenant-scope.js";
import { isWorkerRole } from "./access-control.js";
import {
  evaluatePunchGeofence,
  normalizeNoLocationReason,
  normalizePunchGps,
} from "./payroll-geofence-core.js";
import { isShiftInReview } from "./payroll-open-shift.js";
import { isPayableTimeEntry, payableHours } from "./payroll-punch-pay.js";

export function timeError(message, code, statusCode = 409) {
  return Object.assign(new Error(message), { code, statusCode });
}

function enrichTimeEntryResponse(entry, geofenceEval = null) {
  if (!geofenceEval) return entry;
  return {
    ...entry,
    geofenceStatus: geofenceEval.status,
    geofenceWarning: geofenceEval.warning || null,
    geofenceDistanceMeters: geofenceEval.distanceMeters,
  };
}

/**
 * Location is recorded, never required. `source` says whose device it came from:
 * the employee's own login or the company's.
 */
async function readPunchLocation({ tenantDbId, role, metadata, event, source }) {
  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const { locationReason, ...rest } = metadata && typeof metadata === "object" ? metadata : {};
  const gps = normalizePunchGps(rest.gps || rest);
  const geofenceEval = evaluatePunchGeofence(settings, gps);
  return {
    gps,
    geofenceEval,
    metadata: {
      ...rest,
      lastPunchGps: gps || null,
      lastGeofenceStatus: geofenceEval.status,
      [`${event}Location`]: {
        source,
        reason: gps ? null : normalizeNoLocationReason(locationReason),
      },
    },
  };
}

/** Open shifts of one employee. Shifts in review never count as the current one. */
export async function findOpenShifts({ tenantDbId, employeeId }) {
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("employee_id", employeeId)
    .eq("status", "open")
    .is("clock_out", null)
    .order("clock_in", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const nowMs = Date.now();
  const rows = data || [];
  return {
    current: rows.find((row) => !isShiftInReview(row.clock_in, nowMs)) || null,
    inReview: rows.filter((row) => isShiftInReview(row.clock_in, nowMs)),
  };
}

export async function getEmployeeNames({ tenantDbId, employeeIds = [] }) {
  const ids = [...new Set(employeeIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .select("id, first_name, last_name")
    .eq("tenant_id", tenantDbId)
    .in("id", ids);
  if (error) throw new Error(error.message);
  return new Map(
    (data || []).map((row) => [row.id, [row.first_name, row.last_name].filter(Boolean).join(" ")]),
  );
}

export {
  aggregateTimeForPayRun,
  buildRunLineFromTimeEntries,
  groupTimeEntriesByEmployee,
} from "./payroll-time-utils.js";

export function serializeTimeEntry(row = {}) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    jobId: row.job_id || null,
    entryType: row.entry_type || "regular",
    status: row.status || "open",
    clockIn: row.clock_in || null,
    clockOut: row.clock_out || null,
    hours: Number(row.hours || 0),
    needsReview: row.status === "open" && !row.clock_out && isShiftInReview(row.clock_in),
    hourlyRate: Number(row.hourly_rate || 0),
    payRunItemId: row.pay_run_item_id || null,
    notes: row.notes || "",
    metadata: row.metadata || {},
    clockInLatitude:
      row.clock_in_latitude != null ? Number(row.clock_in_latitude) : null,
    clockInLongitude:
      row.clock_in_longitude != null ? Number(row.clock_in_longitude) : null,
    clockInGpsAccuracy:
      row.clock_in_gps_accuracy != null ? Number(row.clock_in_gps_accuracy) : null,
    clockOutLatitude:
      row.clock_out_latitude != null ? Number(row.clock_out_latitude) : null,
    clockOutLongitude:
      row.clock_out_longitude != null ? Number(row.clock_out_longitude) : null,
    clockOutGpsAccuracy:
      row.clock_out_gps_accuracy != null ? Number(row.clock_out_gps_accuracy) : null,
    clockInGeofenceStatus: row.clock_in_geofence_status || "not_checked",
    clockOutGeofenceStatus: row.clock_out_geofence_status || "not_checked",
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

export async function clockIn({
  tenantDbId,
  employeeId,
  jobId,
  hourlyRate,
  userId,
  role,
  metadata = {},
  source = "company",
}) {
  const employee = await resolvePayrollEmployeeForTimeAction({
    tenantDbId,
    userId,
    role,
    requestedEmployeeId: employeeId,
  });
  const resolvedEmployeeId = employee.id;
  const serverHourlyRate = Number(employee.hourly_rate || 0);
  const stampedRate =
    serverHourlyRate > 0 ? serverHourlyRate : Number(hourlyRate || 0);

  const now = new Date().toISOString();

  const { current } = await findOpenShifts({ tenantDbId, employeeId: resolvedEmployeeId });
  if (current) throw timeError("Employee already clocked in.", "ALREADY_CLOCKED_IN");

  const punch = await readPunchLocation({ tenantDbId, role, metadata, event: "clockIn", source });

  const row = {
    tenant_id: tenantDbId,
    employee_id: resolvedEmployeeId,
    job_id: jobId || null,
    entry_type: "regular",
    status: "open",
    clock_in: now,
    clock_out: null,
    hours: 0,
    hourly_rate: stampedRate,
    metadata: punch.metadata,
    clock_in_latitude: punch.gps?.lat ?? null,
    clock_in_longitude: punch.gps?.lng ?? null,
    clock_in_gps_accuracy: punch.gps?.accuracy ?? null,
    clock_in_geofence_status: punch.geofenceEval.status,
    clock_out_geofence_status: "not_checked",
    created_by: userId || null,
    created_at: now,
    updated_at: now,
  };

  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .insert(row)
    .select("*")
    .single();

  if (error) throw new Error(error.message);

  await logPayrollAudit({
    tenantDbId,
    actorId: userId,
    entityType: "payroll_time_entry",
    entityId: data.id,
    action: "clock_in",
    afterSnapshot: serializeTimeEntry(data),
    notes: isWorkerRole(role) ? "worker_self_clock_in" : "admin_clock_in",
  });

  return enrichTimeEntryResponse(serializeTimeEntry(data), punch.geofenceEval);
}

export async function clockOut({
  tenantDbId,
  employeeId,
  notes = "",
  userId,
  role,
  metadata = {},
  source = "company",
}) {
  const employee = await resolvePayrollEmployeeForTimeAction({
    tenantDbId,
    userId,
    role,
    requestedEmployeeId: employeeId,
  });
  const resolvedEmployeeId = employee.id;
  const { current: openEntry, inReview } = await findOpenShifts({
    tenantDbId,
    employeeId: resolvedEmployeeId,
  });
  if (!openEntry && inReview.length) {
    // Closing it with the current time would count every hour since the clock-in.
    throw timeError(
      isWorkerRole(role)
        ? "Your last shift needs a clock-out time. Your company will fix it."
        : "This shift has been open for 14 hours or more. Set its clock-out time instead.",
      "SHIFT_NEEDS_REVIEW",
    );
  }
  if (!openEntry) throw timeError("No open clock-in found.", "NOT_CLOCKED_IN");

  const now = new Date().toISOString();
  const hours = computeHoursFromClock(openEntry.clock_in, now);
  const stampedRate =
    Number(openEntry.hourly_rate || 0) > 0
      ? Number(openEntry.hourly_rate)
      : Number(employee.hourly_rate || 0);

  const punch = await readPunchLocation({ tenantDbId, role, metadata, event: "clockOut", source });

  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .update({
      clock_out: now,
      hours,
      hourly_rate: stampedRate,
      status: "submitted",
      notes: notes || openEntry.notes || "",
      metadata: {
        ...(openEntry.metadata || {}),
        ...punch.metadata,
      },
      clock_out_latitude: punch.gps?.lat ?? null,
      clock_out_longitude: punch.gps?.lng ?? null,
      clock_out_gps_accuracy: punch.gps?.accuracy ?? null,
      clock_out_geofence_status: punch.geofenceEval.status,
      updated_at: now,
    })
    .eq("tenant_id", tenantDbId)
    .eq("id", openEntry.id)
    .eq("status", "open")
    .is("clock_out", null)
    .select("*")
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw timeError("No open clock-in found.", "NOT_CLOCKED_IN");

  await logPayrollAudit({
    tenantDbId,
    actorId: userId,
    entityType: "payroll_time_entry",
    entityId: data.id,
    action: "clock_out",
    beforeSnapshot: serializeTimeEntry(openEntry),
    afterSnapshot: serializeTimeEntry(data),
    notes: isWorkerRole(role) ? "worker_self_clock_out" : "admin_clock_out",
  });

  return enrichTimeEntryResponse(serializeTimeEntry(data), punch.geofenceEval);
}

export async function createManualTimeEntry({
  tenantDbId,
  employeeId,
  jobId,
  entryType = "regular",
  hours,
  hourlyRate,
  notes = "",
  userId,
}) {
  const type = String(entryType || "regular");
  if (type !== "pto" && type !== "sick") {
    throw timeError(
      "Work hours need a clock-in and a clock-out. Manual hours are not paid.",
      "MANUAL_HOURS_NOT_PAID",
      400,
    );
  }

  const now = new Date().toISOString();
  const row = {
    tenant_id: tenantDbId,
    employee_id: employeeId,
    job_id: jobId || null,
    entry_type: type,
    status: "submitted",
    clock_in: null,
    clock_out: null,
    hours: roundMoney(hours),
    hourly_rate: Number(hourlyRate || 0),
    notes,
    created_by: userId || null,
    created_at: now,
    updated_at: now,
  };

  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .insert(row)
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return serializeTimeEntry(data);
}

export async function listTimeEntries({
  tenantDbId,
  employeeId,
  jobId,
  status,
  limit = 100,
  offset = 0,
  restrictToEmployeeId,
}) {
  let query = supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*", { count: "exact" })
    .eq("tenant_id", tenantDbId)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  const scopedEmployeeId = restrictToEmployeeId || employeeId;
  if (scopedEmployeeId) query = query.eq("employee_id", scopedEmployeeId);
  if (jobId) query = query.eq("job_id", jobId);
  if (status) query = query.eq("status", status);

  const { data, error, count } = await query;
  if (error) throw new Error(error.message);

  return {
    items: (data || []).map(serializeTimeEntry),
    total: count || 0,
    limit,
    offset,
  };
}

export async function approveTimeEntry({ tenantDbId, entryId }) {
  const now = new Date().toISOString();
  const { data: current, error: findError } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("status, clock_in, clock_out")
    .eq("tenant_id", tenantDbId)
    .eq("id", entryId)
    .maybeSingle();
  if (findError) throw new Error(findError.message);
  if (!current) throw timeError("Time entry not found.", "ENTRY_NOT_FOUND", 404);
  if (current.status === "open" || (current.clock_in && !current.clock_out)) {
    throw timeError(
      "This employee is still clocked in. Clock them out first, then approve the hours.",
      "ENTRY_STILL_OPEN",
    );
  }

  // The status filter also covers a change between the check above and this update.
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .update({ status: "approved", updated_at: now })
    .eq("tenant_id", tenantDbId)
    .eq("id", entryId)
    .neq("status", "open")
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return serializeTimeEntry(data);
}

/**
 * Writes new hours into the run. A calculated run goes back to draft (`reopened`), and
 * the caller has to calculate it again.
 */
export async function importTimeEntriesForRun({
  tenantDbId,
  role,
  runId,
  actorUserId,
}) {
  const { data: run, error: runError } = await scopeByTenant(
    supabaseAdmin.from(PAYROLL_TABLES.RUNS).select("*").eq("id", runId).maybeSingle(),
    { tenantDbId, role },
  );
  if (runError) throw new Error(runError.message);
  if (!run) throw new Error("Pay run not found.");
  if (!MUTABLE_RUN_STATUSES.has(String(run.status || "").toLowerCase())) {
    throw new Error("This pay run is locked and cannot be modified.");
  }

  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const scheduleType = run.schedule_type || settings.defaultPaySchedule || "biweekly";
  const periodStart = run.period_start;
  const periodEnd = run.period_end;

  const { data: runItems, error: runItemsError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("id")
    .eq("tenant_id", tenantDbId)
    .eq("run_id", runId);
  if (runItemsError) throw new Error(runItemsError.message);
  const runItemIds = new Set((runItems || []).map((item) => item.id));

  const periodEntries = (await fetchTenantTimeRowsForPeriod({
    tenantDbId,
    periodStart,
    periodEnd,
    timeZone: settings.businessTimeZone,
  })).filter(isPayableTimeEntry).map((entry) => ({
    ...entry,
    hours: payableHours(entry),
  }));
  // The hours below replace the line's hours, so a line with new entries also has to
  // count the entries this run already holds. Entries paid in another run never count.
  const employeesWithNewTime = new Set(
    periodEntries.filter((entry) => !entry.pay_run_item_id).map((entry) => entry.employee_id),
  );
  const timeEntries = periodEntries.filter(
    (entry) =>
      employeesWithNewTime.has(entry.employee_id) &&
      (!entry.pay_run_item_id || runItemIds.has(entry.pay_run_item_id)),
  );

  const { data: employees, error: employeesError } = await supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .select("id, hourly_rate")
    .eq("tenant_id", tenantDbId)
    .eq("status", "active");

  if (employeesError) throw new Error(employeesError.message);

  const rateByEmployee = new Map(
    (employees || []).map((emp) => [emp.id, Number(emp.hourly_rate || 0)]),
  );

  const grouped = groupTimeEntriesByEmployee(
    (timeEntries || []).map((entry) => ({
      employee_id: entry.employee_id,
      employeeId: entry.employee_id,
      hours: entry.hours,
      entryType: entry.entry_type,
      entry_type: entry.entry_type,
      hourlyRate: entry.hourly_rate,
      hourly_rate: entry.hourly_rate,
    })),
  );

  const now = new Date().toISOString();
  let importedCount = 0;
  let autoSplitCount = 0;
  let reopened = false;
  const lines = [];

  const entryIdsByEmployee = new Map();
  for (const row of timeEntries || []) {
    const list = entryIdsByEmployee.get(row.employee_id) || [];
    list.push(row.id);
    entryIdsByEmployee.set(row.employee_id, list);
  }

  for (const [employeeId, entries] of grouped) {
    const line = buildPayPeriodRunLineFromRows(
      entries.map((e) => ({
        employee_id: employeeId,
        hours: e.hours,
        entry_type: e.entryType || e.entry_type,
        hourly_rate: e.hourlyRate || e.hourly_rate,
      })),
      settings,
      scheduleType,
    );
    const totalHours =
      line.hoursRegular + line.hoursOvertime + line.ptoHours + line.sickHours;
    if (totalHours <= 0) continue;

    if (run.status === "calculated" && !reopened) {
      await reopenPayrollRun({ tenantDbId, runId });
      reopened = true;
    }

    const hourlyRate = line.hourlyRate || rateByEmployee.get(employeeId) || 0;
    const itemRow = {
      ...UNCALCULATED_PAY,
      tenant_id: tenantDbId,
      run_id: runId,
      employee_id: employeeId,
      hours_regular: line.hoursRegular,
      hours_overtime: line.hoursOvertime,
      // Without such entries, the hours already on the line were typed in and stay.
      ...(line.ptoHours > 0 ? { pto_hours: line.ptoHours } : {}),
      ...(line.sickHours > 0 ? { sick_hours: line.sickHours } : {}),
      hourly_rate: hourlyRate,
      updated_at: now,
      created_at: now,
    };

    const { data: upsertedItem, error: upsertError } = await supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .upsert(itemRow, { onConflict: "run_id,employee_id" })
      .select("id")
      .single();
    if (upsertError) throw new Error(upsertError.message);

    const { error: linkError } = await supabaseAdmin
      .from(PAYROLL_TABLES.TIME_ENTRIES)
      .update({
        pay_run_item_id: upsertedItem.id,
        updated_at: now,
      })
      .eq("tenant_id", tenantDbId)
      .in("id", entryIdsByEmployee.get(employeeId) || []);
    if (linkError) throw new Error(linkError.message);

    importedCount += 1;
    if (line.autoSplitApplied) autoSplitCount += 1;
    lines.push({
      employeeId,
      ...line,
      hourlyRate,
    });
  }

  const { data: latestRun, error: latestError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("id", runId)
    .maybeSingle();
  if (latestError) throw new Error(latestError.message);
  const { data: beforeLines, error: beforeError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("id, hours_regular, hours_overtime, pto_hours, sick_hours")
    .eq("tenant_id", tenantDbId)
    .eq("run_id", runId);
  if (beforeError) throw new Error(beforeError.message);
  const { applyPunchHoursToRun } = await import("./payroll-punch-sync.js");
  await applyPunchHoursToRun({ tenantDbId, run: latestRun, settings });
  const { data: afterLines, error: afterError } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUN_ITEMS)
    .select("id, hours_regular, hours_overtime, pto_hours, sick_hours")
    .eq("tenant_id", tenantDbId)
    .eq("run_id", runId);
  if (afterError) throw new Error(afterError.message);
  const lineKey = (row) =>
    [row.id, row.hours_regular, row.hours_overtime, row.pto_hours, row.sick_hours].join(":");
  const beforeKeys = new Set((beforeLines || []).map(lineKey));
  const hoursChanged = (afterLines || []).some((row) => !beforeKeys.has(lineKey(row)));
  if (hoursChanged && latestRun?.status === "calculated" && !reopened) {
    await reopenPayrollRun({ tenantDbId, runId });
    reopened = true;
  }

  await supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .update({ updated_at: now })
    .eq("id", runId);

  const summary = {
    importedCount,
    autoSplitCount,
    autoSplitOvertime: settings.autoSplitOvertime !== false,
    periodStart,
    periodEnd,
    lines,
  };

  await logPayrollAudit({
    tenantDbId,
    actorId: actorUserId,
    entityType: "payroll_run",
    entityId: runId,
    action: "import_time_entries",
    afterSnapshot: summary,
    notes: `Imported ${importedCount} employee line(s) from time tracking.`,
  });

  return { ...summary, reopened };
}
