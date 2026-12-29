import "server-only";

import {
  calculatePayrollRunItem,
  payPeriodsPerYear,
} from "@/lib/payroll-calculator.js";
import {
  buildEmployeeFromWithholdingInput,
  resolveWithholdingHours,
  serializeWithholdingEstimate,
} from "@/lib/payroll-withholding-estimate-core.js";
import {
  getPayrollSettingsForTenant,
  taxTablesForEmployee,
} from "@/lib/payroll-settings-service.js";
import { loadPayrollTaxTables } from "@/lib/payroll-tax-tables-server.js";

export {
  resolveWithholdingHours,
  serializeWithholdingEstimate,
} from "@/lib/payroll-withholding-estimate-core.js";

export async function estimatePayrollWithholdingForTenant({
  tenantDbId,
  role,
  body = {},
}) {
  const settings = await getPayrollSettingsForTenant({ tenantDbId, role });
  const employee = buildEmployeeFromWithholdingInput(body, settings);
  const hourMeta = resolveWithholdingHours(
    { ...body, payType: employee.payType },
    settings,
  );
  const schedule = hourMeta.paySchedule;
  const periods = payPeriodsPerYear(schedule);

  const taxTablesBase = await loadPayrollTaxTables();
  const taxTables = taxTablesForEmployee(taxTablesBase, settings, employee);

  const result = calculatePayrollRunItem({
    employee,
    hoursRegular: hourMeta.hoursRegular,
    hoursOvertime: hourMeta.hoursOvertime,
    hourlyRateOverride: employee.hourlyRate,
    taxTables,
    payPeriodsPerYear: periods,
    ytdBefore: body.ytdBefore && typeof body.ytdBefore === "object" ? body.ytdBefore : {},
  });

  return serializeWithholdingEstimate(result, {
    paySchedule: schedule,
    payPeriodsPerYear: periods,
    hoursRegular: hourMeta.hoursRegular,
    hoursOvertime: hourMeta.hoursOvertime,
    workState: employee.workState,
    taxForm: employee.taxForm,
  });
}