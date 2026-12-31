import "server-only";

import {
  formatShiftTime,
  resolveBusinessTimeZone,
  zonedInputToUtc,
  zonedYmd,
} from "./payroll-business-timezone.js";
import { normalizeRecipients } from "./email.js";
import { PAYROLL_TABLES } from "./payroll-constants.js";
import { logPayrollAudit } from "./payroll-corrections.js";
import { sendShiftReviewEmail } from "./payroll-email-notifications.js";
import { isShiftInReview, shiftReviewCutoffIso } from "./payroll-open-shift.js";
import { getPayrollSettingsForTenant } from "./payroll-settings-service.js";
import { fetchTenantTimeRowsForPeriod } from "./payroll-time-period-queries.js";
import {
  getEmployeeNames,
  serializeTimeEntry,
  timeError,
} from "./payroll-time-service.js";
import { computeHoursFromClock } from "./payroll-time-utils.js";
import { getUnpaidHours } from "./payroll-unpaid-time.js";
import { supabaseAdmin } from "./supabase-admin.js";

const DAY_MS = 86_400_000;
/** Older forgotten shifts stay on screen but no longer trigger an email. */
const NOTIFY_WINDOW_DAYS = 3;
const CLOSED_RUN_STATUSES = ["approved", "finalized"];

export async function listShiftsInReview({ tenantDbId, role }) {
  const [settings, { data, error }] = await Promise.all([
    getPayrollSettingsForTenant({ tenantDbId, role }),
    supabaseAdmin
      .from(PAYROLL_TABLES.TIME_ENTRIES)
      .select("*")
      .eq("tenant_id", tenantDbId)
      .eq("status", "open")
      .is("clock_out", null)
      .lte("clock_in", shiftReviewCutoffIso())
      .order("clock_in", { ascending: true })
      .limit(100),
  ]);
  if (error) throw new Error(error.message);

  const names = await getEmployeeNames({
    tenantDbId,
    employeeIds: (data || []).map((row) => row.employee_id),
  });
  return {
    businessTimeZone: settings.businessTimeZone,
    items: (data || []).map((row) => ({
      ...serializeTimeEntry(row),
      employeeName: names.get(row.employee_id) || "",
    })),
  };
}

/** The approved or finalized run that covers a work day, if there is one. */
async function findClosedRunForDay({ tenantDbId, ymd }) {
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.RUNS)
    .select("id, title, status, period_start, period_end, run_type")
    .eq("tenant_id", tenantDbId)
    .in("status", CLOSED_RUN_STATUSES)
    .lte("period_start", ymd)
    .gte("period_end", ymd);
  if (error) throw new Error(error.message);
  const run = (data || []).find((row) => row.run_type !== "correction");
  return run
    ? { id: run.id, title: run.title || "", periodStart: run.period_start, periodEnd: run.period_end }
    : null;
}

/**
 * Closes a forgotten shift with the time the company enters.
 * `clockOutLocal` is "YYYY-MM-DDTHH:mm" in the company's time zone.
 */
export async function setClockOutTime({ tenantDbId, role, userId, entryId, clockOutLocal }) {
  const { data: entry, error: findError } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("id", String(entryId || ""))
    .maybeSingle();
  if (findError) throw new Error(findError.message);
  if (!entry) throw timeError("Time entry not found.", "ENTRY_NOT_FOUND", 404);
  if (entry.status !== "open" || entry.clock_out) {
    throw timeError("This shift already has a clock-out time.", "ENTRY_ALREADY_CLOSED");
  }
  const nowMs = Date.now();
  if (!isShiftInReview(entry.clock_in, nowMs)) {
    throw timeError(
      "This shift is still running. Use Clock out instead.",
      "SHIFT_NOT_IN_REVIEW",
    );
  }

  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const timeZone = settings.businessTimeZone;
  const clockOut = zonedInputToUtc(clockOutLocal, timeZone);
  if (!clockOut) {
    throw timeError("Enter a valid clock-out date and time.", "CLOCK_OUT_INVALID", 400);
  }
  if (clockOut.getTime() <= new Date(entry.clock_in).getTime()) {
    throw timeError("The clock-out time must be after the clock-in.", "CLOCK_OUT_BEFORE_CLOCK_IN", 400);
  }
  if (clockOut.getTime() > nowMs) {
    throw timeError("The clock-out time cannot be in the future.", "CLOCK_OUT_IN_FUTURE", 400);
  }

  let hourlyRate = Number(entry.hourly_rate || 0);
  if (hourlyRate <= 0) {
    const { data: employee } = await supabaseAdmin
      .from(PAYROLL_TABLES.EMPLOYEES)
      .select("hourly_rate")
      .eq("tenant_id", tenantDbId)
      .eq("id", entry.employee_id)
      .maybeSingle();
    hourlyRate = Number(employee?.hourly_rate || 0);
  }

  const now = new Date(nowMs).toISOString();
  const clockOutIso = clockOut.toISOString();
  const { data: saved, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .update({
      clock_out: clockOutIso,
      hours: computeHoursFromClock(entry.clock_in, clockOutIso),
      hourly_rate: hourlyRate,
      status: "submitted",
      metadata: {
        ...(entry.metadata || {}),
        clockOutCorrection: { by: userId || null, at: now, reason: "forgotten_clock_out" },
      },
      updated_at: now,
    })
    .eq("tenant_id", tenantDbId)
    .eq("id", entry.id)
    .eq("status", "open")
    .is("clock_out", null)
    .select("*")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!saved) throw timeError("This shift already has a clock-out time.", "ENTRY_ALREADY_CLOSED");

  await logPayrollAudit({
    tenantDbId,
    actorId: userId,
    entityType: "payroll_time_entry",
    entityId: entry.id,
    action: "set_clock_out",
    beforeSnapshot: serializeTimeEntry(entry),
    afterSnapshot: serializeTimeEntry(saved),
    notes: "forgotten_clock_out",
  });

  const [names, closedRun] = await Promise.all([
    getEmployeeNames({ tenantDbId, employeeIds: [entry.employee_id] }),
    findClosedRunForDay({ tenantDbId, ymd: zonedYmd(entry.clock_in, timeZone) }),
  ]);
  return {
    entry: { ...serializeTimeEntry(saved), employeeName: names.get(entry.employee_id) || "" },
    closedRun,
  };
}

/**
 * Corrects the clock times of a finished shift. Hours are counted again from those times.
 * A shift already in an approved pay run stays as it was paid.
 */
export async function correctPunchTimes({
  tenantDbId,
  role,
  userId,
  entryId,
  clockInLocal,
  clockOutLocal,
}) {
  const { data: entry, error: findError } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("id", String(entryId || ""))
    .maybeSingle();
  if (findError) throw new Error(findError.message);
  if (!entry) throw timeError("Time entry not found.", "ENTRY_NOT_FOUND", 404);
  if (!entry.clock_in || !entry.clock_out) {
    throw timeError("Only a finished shift can be corrected.", "ENTRY_NOT_CLOSED", 409);
  }

  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const timeZone = settings.businessTimeZone;
  const clockIn = zonedInputToUtc(clockInLocal, timeZone);
  const clockOut = zonedInputToUtc(clockOutLocal, timeZone);
  if (!clockIn || !clockOut) {
    throw timeError("Enter a valid clock-in and clock-out.", "CLOCK_OUT_INVALID", 400);
  }
  if (clockOut.getTime() <= clockIn.getTime()) {
    throw timeError("The clock-out time must be after the clock-in.", "CLOCK_OUT_BEFORE_CLOCK_IN", 400);
  }
  if (clockOut.getTime() > Date.now() || clockIn.getTime() > Date.now()) {
    throw timeError("The clock time cannot be in the future.", "CLOCK_OUT_IN_FUTURE", 400);
  }

  if (entry.pay_run_item_id) {
    const { data: item } = await supabaseAdmin
      .from(PAYROLL_TABLES.RUN_ITEMS)
      .select("run_id")
      .eq("tenant_id", tenantDbId)
      .eq("id", entry.pay_run_item_id)
      .maybeSingle();
    if (item?.run_id) {
      const { data: run } = await supabaseAdmin
        .from(PAYROLL_TABLES.RUNS)
        .select("id, status")
        .eq("tenant_id", tenantDbId)
        .eq("id", item.run_id)
        .maybeSingle();
      if (run && CLOSED_RUN_STATUSES.includes(String(run.status || ""))) {
        throw timeError(
          "This shift is already in an approved pay run.",
          "RUN_ALREADY_APPROVED",
          409,
        );
      }
    }
  }

  const now = new Date().toISOString();
  const clockInIso = clockIn.toISOString();
  const clockOutIso = clockOut.toISOString();
  const { data: saved, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .update({
      clock_in: clockInIso,
      clock_out: clockOutIso,
      hours: computeHoursFromClock(clockInIso, clockOutIso),
      status: "submitted",
      metadata: {
        ...(entry.metadata || {}),
        punchCorrection: { by: userId || null, at: now },
      },
      updated_at: now,
    })
    .eq("tenant_id", tenantDbId)
    .eq("id", entry.id)
    .select("*")
    .maybeSingle();
  if (error) throw new Error(error.message);

  await logPayrollAudit({
    tenantDbId,
    actorId: userId,
    entityType: "payroll_time_entry",
    entityId: entry.id,
    action: "correct_punch_times",
    beforeSnapshot: serializeTimeEntry(entry),
    afterSnapshot: serializeTimeEntry(saved),
    notes: "company_punch_correction",
  });

  const names = await getEmployeeNames({ tenantDbId, employeeIds: [entry.employee_id] });
  return {
    entry: { ...serializeTimeEntry(saved), employeeName: names.get(entry.employee_id) || "" },
  };
}

/** Time in the run's dates that the run does not pay, so it is never missed silently. */
export async function getRunTimeGaps({ tenantDbId, role, run }) {
  const empty = { businessTimeZone: "", needsReview: [], unpaid: [] };
  if (!run || run.status === "void" || run.runType === "correction") return empty;

  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const [open, unpaidHours] = await Promise.all([
    fetchTenantTimeRowsForPeriod({
      tenantDbId,
      periodStart: run.periodStart,
      periodEnd: run.periodEnd,
      timeZone: settings.businessTimeZone,
      statuses: ["open"],
    }),
    getUnpaidHours({ tenantDbId, run, timeZone: settings.businessTimeZone }),
  ]);
  const review = open.filter((row) => !row.clock_out && isShiftInReview(row.clock_in));

  const names = await getEmployeeNames({
    tenantDbId,
    employeeIds: [...review.map((row) => row.employee_id), ...unpaidHours.keys()],
  });
  return {
    businessTimeZone: settings.businessTimeZone,
    needsReview: review.map((row) => ({
      id: row.id,
      employeeName: names.get(row.employee_id) || "",
      clockIn: row.clock_in,
    })),
    unpaid: [...unpaidHours].map(([employeeId, hours]) => ({
      employeeId,
      employeeName: names.get(employeeId) || "",
      hours: Math.round(hours * 100) / 100,
    })),
  };
}

/** Sign-in addresses of the company's owner and admins. */
async function ownerEmails(tenantId) {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id, role")
    .eq("tenant_id", tenantId)
    .in("role", ["owner", "admin"])
    .limit(10);
  if (error) throw new Error(error.message);
  const users = await Promise.all(
    (data || []).map(({ id }) => supabaseAdmin.auth.admin.getUserById(id)),
  );
  return normalizeRecipients(users.map((result) => result.data?.user?.email || ""));
}

async function notifyTenant({ tenantId, shifts }) {
  const [to, settingsRes, noticesRes] = await Promise.all([
    ownerEmails(tenantId),
    supabaseAdmin
      .from(PAYROLL_TABLES.SETTINGS)
      .select("default_work_state, metadata")
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    supabaseAdmin
      .from(PAYROLL_TABLES.REMINDERS)
      .select("metadata")
      .eq("tenant_id", tenantId)
      .eq("reminder_type", "missing_hours")
      .gte("created_at", new Date(Date.now() - (NOTIFY_WINDOW_DAYS + 1) * DAY_MS).toISOString()),
  ]);
  if (!to.length) return 0;
  if (noticesRes.error) throw new Error(noticesRes.error.message);

  const known = new Set((noticesRes.data || []).map((row) => row.metadata?.timeEntryId));
  const fresh = shifts.filter((shift) => !known.has(shift.id));
  if (!fresh.length) return 0;

  const timeZone = resolveBusinessTimeZone({
    defaultWorkState: settingsRes.data?.default_work_state,
    metadata: settingsRes.data?.metadata,
  });
  const names = await getEmployeeNames({
    tenantDbId: tenantId,
    employeeIds: fresh.map((shift) => shift.employee_id),
  });

  // The row is written before the email, so two jobs at once cannot both send it.
  const claimed = [];
  for (const shift of fresh) {
    const employeeName = names.get(shift.employee_id) || "An employee";
    const clockedInAt = formatShiftTime(shift.clock_in, { timeZone });
    const { data, error } = await supabaseAdmin
      .from(PAYROLL_TABLES.REMINDERS)
      .insert({
        tenant_id: tenantId,
        reminder_type: "missing_hours",
        title: `Clock-out time needed: ${employeeName}`,
        message: `${employeeName} clocked in ${clockedInAt} and did not clock out.`,
        due_date: zonedYmd(shift.clock_in, timeZone),
        status: "sent",
        metadata: { timeEntryId: shift.id },
        created_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (error) {
      if (error.code !== "23505") console.error("[payroll-shift-review] notice failed", error.message);
      continue;
    }
    claimed.push({ reminderId: data.id, employeeName, clockedInAt });
  }
  if (!claimed.length) return 0;

  const sent = await sendShiftReviewEmail({
    tenantId,
    to,
    shifts: claimed,
  }).catch(() => null);
  if (sent?.success) return claimed.length;

  // Release the shifts so the next job tries the email again.
  await supabaseAdmin
    .from(PAYROLL_TABLES.REMINDERS)
    .delete()
    .eq("tenant_id", tenantId)
    .in("id", claimed.map((row) => row.reminderId));
  return 0;
}

/** Emails each company once about every shift that reached the review age. */
export async function notifyShiftsInReview() {
  const nowMs = Date.now();
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("id, tenant_id, employee_id, clock_in")
    .eq("status", "open")
    .is("clock_out", null)
    .lte("clock_in", shiftReviewCutoffIso(nowMs))
    .gte("clock_in", new Date(nowMs - NOTIFY_WINDOW_DAYS * DAY_MS).toISOString())
    .order("clock_in", { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);

  const byTenant = new Map();
  for (const shift of data || []) {
    byTenant.set(shift.tenant_id, [...(byTenant.get(shift.tenant_id) || []), shift]);
  }

  let notified = 0;
  let failed = 0;
  for (const [tenantId, shifts] of byTenant) {
    try {
      notified += await notifyTenant({ tenantId, shifts });
    } catch (err) {
      failed += 1;
      console.error("[payroll-shift-review] company skipped", err?.message);
    }
  }
  return { shifts: (data || []).length, notified, failed };
}
