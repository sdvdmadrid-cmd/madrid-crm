import "server-only";

import { getPayrollEmployeeById } from "@/lib/payroll-employee-resolve.js";
import { getPayrollSettingsForTenant } from "@/lib/payroll-settings-service.js";
import { serializePayrollEmployee } from "@/lib/payroll-serializer.js";
import {
  aggregateDailyHours,
  buildPayPeriodRunLineFromRows,
  normalizePeriodDate,
} from "@/lib/payroll-time-aggregation-core.js";
import {
  fetchEmployeeTimeRowsForPeriod,
  fetchTenantTimeRowsForPeriod,
} from "@/lib/payroll-time-period-queries.js";
import { estimatePayrollWithholdingForTenant } from "@/lib/payroll-withholding-estimate.js";

export {
  fetchEmployeeTimeRowsForPeriod,
  fetchTenantTimeRowsForPeriod,
} from "@/lib/payroll-time-period-queries.js";

export async function aggregateEmployeePayPeriodTime({
  tenantDbId,
  role,
  employeeId,
  periodStart,
  periodEnd,
  unlinkedOnly = false,
}) {
  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const timeZone = settings.businessTimeZone;
  const rows = await fetchEmployeeTimeRowsForPeriod({
    tenantDbId,
    employeeId,
    periodStart,
    periodEnd,
    timeZone,
    unlinkedOnly,
  });
  const daily = aggregateDailyHours(rows, timeZone);
  const scheduleType = settings.defaultPaySchedule || "biweekly";
  const runLine = buildPayPeriodRunLineFromRows(rows, settings, scheduleType);

  return {
    employeeId,
    periodStart: normalizePeriodDate(periodStart, "periodStart"),
    periodEnd: normalizePeriodDate(periodEnd, "periodEnd"),
    paySchedule: scheduleType,
    businessTimeZone: timeZone,
    entryCount: rows.length,
    daily: daily.days,
    hoursRegular: runLine.hoursRegular,
    hoursOvertime: runLine.hoursOvertime,
    ptoHours: runLine.ptoHours,
    sickHours: runLine.sickHours,
    totalHours: daily.totals.totalHours,
    autoSplitApplied: runLine.autoSplitApplied,
    rawTotals: daily.totals,
  };
}

export async function estimateWithholdingFromPayPeriodTime({
  tenantDbId,
  role,
  employeeId,
  periodStart,
  periodEnd,
}) {
  const employeeRow = await getPayrollEmployeeById({ tenantDbId, employeeId });
  if (!employeeRow) {
    throw new Error("Payroll employee not found.");
  }

  const aggregation = await aggregateEmployeePayPeriodTime({
    tenantDbId,
    role,
    employeeId,
    periodStart,
    periodEnd,
    unlinkedOnly: false,
  });

  const profile = serializePayrollEmployee(employeeRow);
  const estimate = await estimatePayrollWithholdingForTenant({
    tenantDbId,
    role,
    body: {
      employeeId,
      payType: profile.payType,
      hourlyRate: profile.hourlyRate,
      annualSalary: profile.annualSalary,
      filingStatus: profile.filingStatus,
      workState: profile.workState,
      addressState: profile.addressState,
      taxForm: profile.taxForm,
      federalExempt: profile.federalExempt,
      stateExempt: profile.stateExempt,
      w4ExtraWithholding: profile.w4ExtraWithholding,
      stateWithholdingExtra: profile.stateWithholdingExtra,
      w4Data: profile.w4Data,
      paySchedule: aggregation.paySchedule,
      hoursRegular: aggregation.hoursRegular,
      hoursOvertime: aggregation.hoursOvertime,
      periodStart: aggregation.periodStart,
      periodEnd: aggregation.periodEnd,
      fromTimeTracking: true,
    },
  });

  return {
    aggregation,
    estimate,
    employee: {
      id: profile.id,
      fullName: profile.fullName,
      hourlyRate: profile.hourlyRate,
    },
  };
}