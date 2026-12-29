import "server-only";

import { PAYROLL_TABLES, MUTABLE_RUN_STATUSES } from "./payroll-constants.js";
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
  normalizePunchGps,
} from "./payroll-geofence-core.js";

function enrichTimeEntryResponse(entry, geofenceEval = null) {
  if (!geofenceEval) return entry;
  return {
    ...entry,
    geofenceStatus: geofenceEval.status,
    geofenceWarning: geofenceEval.warning || null,
    geofenceDistanceMeters: geofenceEval.distanceMeters,
  };
}

async function evaluatePunchForTenant({ tenantDbId, role, metadata = {} }) {
  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const gps = normalizePunchGps(metadata?.gps || metadata);
  const geofenceEval = evaluatePunchGeofence(settings, gps);
  if (!geofenceEval.allowed) {
    const err = new Error(geofenceEval.error || "Punch location is outside the work area.");
    err.code = "GEOFENCE_OUTSIDE";
    throw err;
  }
  const mergedMetadata = {
    ...(metadata && typeof metadata === "object" ? metadata : {}),
    lastPunchGps: gps || null,
    lastGeofenceStatus: geofenceEval.status,
  };
  return { settings, gps, geofenceEval, metadata: mergedMetadata };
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

  const { data: openEntry } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("id")
    .eq("tenant_id", tenantDbId)
    .eq("employee_id", resolvedEmployeeId)
    .eq("status", "open")
    .is("clock_out", null)
    .maybeSingle();

  if (openEntry?.id) {
    throw new Error("Employee already clocked in.");
  }

  const punch = await evaluatePunchForTenant({ tenantDbId, role, metadata });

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
}) {
  const employee = await resolvePayrollEmployeeForTimeAction({
    tenantDbId,
    userId,
    role,
    requestedEmployeeId: employeeId,
  });
  const resolvedEmployeeId = employee.id;
  const { data: openEntry, error: findError } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("employee_id", resolvedEmployeeId)
    .eq("status", "open")
    .is("clock_out", null)
    .maybeSingle();

  if (findError) throw new Error(findError.message);
  if (!openEntry) throw new Error("No open clock-in found.");

  const now = new Date().toISOString();
  const hours = computeHoursFromClock(openEntry.clock_in, now);
  const stampedRate =
    Number(openEntry.hourly_rate || 0) > 0
      ? Number(openEntry.hourly_rate)
      : Number(employee.hourly_rate || 0);

  const punch = await evaluatePunchForTenant({ tenantDbId, role, metadata });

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
    .eq("id", openEntry.id)
    .select("*")
    .single();

  if (error) throw new Error(error.message);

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
  const now = new Date().toISOString();
  const row = {
    tenant_id: tenantDbId,
    employee_id: employeeId,
    job_id: jobId || null,
    entry_type: entryType,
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
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .update({ status: "approved", updated_at: now })
    .eq("tenant_id", tenantDbId)
    .eq("id", entryId)
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return serializeTimeEntry(data);
}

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

  const timeEntries = await fetchTenantTimeRowsForPeriod({
    tenantDbId,
    periodStart,
    periodEnd,
    timeZone: settings.businessTimeZone,
    unlinkedOnly: true,
  });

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

    const hourlyRate = line.hourlyRate || rateByEmployee.get(employeeId) || 0;
    const itemRow = {
      tenant_id: tenantDbId,
      run_id: runId,
      employee_id: employeeId,
      hours_regular: line.hoursRegular,
      hours_overtime: line.hoursOvertime,
      pto_hours: line.ptoHours,
      sick_hours: line.sickHours,
      hourly_rate: hourlyRate,
      updated_at: now,
      created_at: now,
    };

    const { data: upsertedItem } = await supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .upsert(itemRow, { onConflict: "run_id,employee_id" })
      .select("id")
      .single();

    if (upsertedItem?.id) {
      const entryIds = entryIdsByEmployee.get(employeeId) || [];
      if (entryIds.length) {
        await supabaseAdmin
          .from(PAYROLL_TABLES.TIME_ENTRIES)
          .update({
            pay_run_item_id: upsertedItem.id,
            updated_at: now,
          })
          .eq("tenant_id", tenantDbId)
          .in("id", entryIds);
      }
    }

    importedCount += 1;
    if (line.autoSplitApplied) autoSplitCount += 1;
    lines.push({
      employeeId,
      ...line,
      hourlyRate,
    });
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

  return summary;
}
