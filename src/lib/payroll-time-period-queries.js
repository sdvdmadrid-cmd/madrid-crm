import "server-only";

import { payPeriodUtcBounds } from "@/lib/payroll-business-timezone.js";
import { PAYROLL_TABLES } from "@/lib/payroll-constants.js";
import { supabaseAdmin } from "@/lib/supabase-admin.js";
import {
  filterTimeRowsForPayPeriod,
  normalizePeriodDate,
} from "@/lib/payroll-time-aggregation-core.js";

export const IMPORTABLE_TIME_STATUSES = ["submitted", "approved"];

export async function fetchTenantTimeRowsForPeriod({
  tenantDbId,
  periodStart,
  periodEnd,
  timeZone,
  statuses = IMPORTABLE_TIME_STATUSES,
  unlinkedOnly = false,
}) {
  const start = normalizePeriodDate(periodStart, "periodStart");
  const end = normalizePeriodDate(periodEnd, "periodEnd");
  const { startBound, endBound } = payPeriodUtcBounds(start, end, timeZone);

  let clockedQuery = supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .in("status", statuses)
    .gte("clock_in", startBound)
    .lte("clock_in", endBound);

  if (unlinkedOnly) {
    clockedQuery = clockedQuery.is("pay_run_item_id", null);
  }

  const { data: clocked, error: clockedError } = await clockedQuery;
  if (clockedError) throw new Error(clockedError.message);

  let manualQuery = supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .in("status", statuses)
    .is("clock_in", null)
    .gte("created_at", startBound)
    .lte("created_at", endBound);

  if (unlinkedOnly) {
    manualQuery = manualQuery.is("pay_run_item_id", null);
  }

  const { data: manual, error: manualError } = await manualQuery;
  if (manualError) throw new Error(manualError.message);

  return filterTimeRowsForPayPeriod(
    [...(clocked || []), ...(manual || [])],
    start,
    end,
    timeZone,
  );
}

export async function fetchEmployeeTimeRowsForPeriod({
  tenantDbId,
  employeeId,
  periodStart,
  periodEnd,
  timeZone,
  statuses = IMPORTABLE_TIME_STATUSES,
  unlinkedOnly = false,
}) {
  const start = normalizePeriodDate(periodStart, "periodStart");
  const end = normalizePeriodDate(periodEnd, "periodEnd");
  const { startBound, endBound } = payPeriodUtcBounds(start, end, timeZone);

  let query = supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("employee_id", employeeId)
    .in("status", statuses)
    .gte("clock_in", startBound)
    .lte("clock_in", endBound)
    .order("clock_in", { ascending: true });

  if (unlinkedOnly) {
    query = query.is("pay_run_item_id", null);
  }

  const { data: clocked, error: clockedError } = await query;
  if (clockedError) throw new Error(clockedError.message);

  let manualQuery = supabaseAdmin
    .from(PAYROLL_TABLES.TIME_ENTRIES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("employee_id", employeeId)
    .in("status", statuses)
    .is("clock_in", null)
    .gte("created_at", startBound)
    .lte("created_at", endBound)
    .order("created_at", { ascending: true });

  if (unlinkedOnly) {
    manualQuery = manualQuery.is("pay_run_item_id", null);
  }

  const { data: manual, error: manualError } = await manualQuery;
  if (manualError) throw new Error(manualError.message);

  const merged = [...(clocked || []), ...(manual || [])];
  return filterTimeRowsForPayPeriod(merged, start, end, timeZone);
}