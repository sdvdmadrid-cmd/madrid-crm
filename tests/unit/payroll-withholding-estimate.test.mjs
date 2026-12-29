import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { calculatePayrollRunItem } from "../../src/lib/payroll-calculator.js";
import {
  resolveWithholdingHours,
  serializeWithholdingEstimate,
} from "../../src/lib/payroll-withholding-estimate-core.js";
import { defaultFederalTables } from "../../src/lib/payroll-tax-tables.js";

describe("resolveWithholdingHours", () => {
  it("uses biweekly hours from standard weekly hours by default", () => {
    const meta = resolveWithholdingHours(
      { payType: "hourly", hourlyRate: 25 },
      { standardWeeklyHours: 40, defaultPaySchedule: "biweekly" },
    );
    assert.equal(meta.hoursRegular, 80);
    assert.equal(meta.paySchedule, "biweekly");
  });
});

describe("serializeWithholdingEstimate", () => {
  it("maps calculator deductions to API shape", () => {
    const taxTables = defaultFederalTables();
    const result = calculatePayrollRunItem({
      employee: {
        taxForm: "w2",
        payType: "hourly",
        hourlyRate: 25,
        filingStatus: "single",
        workState: "TX",
      },
      hoursRegular: 7,
      taxTables,
      payPeriodsPerYear: 26,
    });
    const payload = serializeWithholdingEstimate(result, {
      paySchedule: "biweekly",
      payPeriodsPerYear: 26,
      hoursRegular: 7,
      hoursOvertime: 0,
      workState: "TX",
      taxForm: "w2",
    });
    assert.equal(payload.grossPay, 175);
    assert.equal(payload.withholding.federalIncome, result.deductions.federalWithholding);
    assert.equal(payload.withholding.socialSecurity, result.deductions.socialSecurity);
    assert.equal(payload.withholding.medicare, result.deductions.medicare);
    assert.equal(payload.withholding.stateIncome, result.deductions.stateWithholding);
    assert.equal(payload.estimateDisclaimer, true);
  });
});