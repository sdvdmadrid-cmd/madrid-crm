import { normalizeStandardWeeklyHours } from "./payroll-pay-preview.js";

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizePaySchedule(value, fallback = "biweekly") {
  const schedule = String(value || fallback).trim().toLowerCase();
  if (["weekly", "biweekly", "semimonthly", "monthly"].includes(schedule)) {
    return schedule;
  }
  return fallback;
}

export function buildEmployeeFromWithholdingInput(body = {}, settings = {}) {
  const workState = String(
    body.workState || body.state || body.addressState || settings.defaultWorkState || "TX",
  )
    .trim()
    .toUpperCase();

  return {
    taxForm: String(body.taxForm || "w2").toLowerCase(),
    payType: String(body.payType || "hourly").toLowerCase(),
    hourlyRate: toNumber(body.hourlyRate),
    annualSalary: toNumber(body.annualSalary),
    filingStatus: String(body.filingStatus || "single").toLowerCase(),
    workState,
    addressState: workState,
    addressCity: String(body.addressCity || body.workCity || "").trim(),
    federalExempt: Boolean(body.federalExempt),
    stateExempt: Boolean(body.stateExempt),
    w4ExtraWithholding: toNumber(body.w4ExtraWithholding),
    stateWithholdingExtra: toNumber(body.stateWithholdingExtra),
    w4Data:
      body.w4Data && typeof body.w4Data === "object" ? body.w4Data : {},
  };
}

export function resolveWithholdingHours(body = {}, settings = {}) {
  const standardWeeklyHours = normalizeStandardWeeklyHours(settings.standardWeeklyHours, 40);
  const paySchedule = normalizePaySchedule(
    body.paySchedule || body.payPeriod || settings.defaultPaySchedule,
  );

  let hoursRegular = body.hoursRegular ?? body.hours;
  if (hoursRegular == null || hoursRegular === "") {
    if (String(body.payType || "hourly").toLowerCase() === "salary") {
      hoursRegular = 0;
    } else if (paySchedule === "weekly") {
      hoursRegular = standardWeeklyHours;
    } else if (paySchedule === "semimonthly") {
      hoursRegular = (standardWeeklyHours * 52) / 24;
    } else if (paySchedule === "monthly") {
      hoursRegular = (standardWeeklyHours * 52) / 12;
    } else {
      hoursRegular = standardWeeklyHours * 2;
    }
  }

  return {
    hoursRegular: Math.max(0, toNumber(hoursRegular)),
    hoursOvertime: Math.max(0, toNumber(body.hoursOvertime)),
    standardWeeklyHours,
    paySchedule,
  };
}

export function serializeWithholdingEstimate(result, meta = {}) {
  const d = result.deductions || {};
  return {
    grossPay: result.grossPay,
    netPay: result.netPay,
    paySchedule: meta.paySchedule,
    payPeriodsPerYear: meta.payPeriodsPerYear,
    hoursRegular: meta.hoursRegular,
    hoursOvertime: meta.hoursOvertime,
    workState: meta.workState,
    taxForm: meta.taxForm,
    estimateDisclaimer: true,
    withholding: {
      federalIncome: d.federalWithholding ?? 0,
      socialSecurity: d.socialSecurity ?? 0,
      medicare: d.medicare ?? 0,
      stateIncome: d.stateWithholding ?? 0,
      localIncome: d.localWithholding ?? 0,
      stateDisability: d.stateDisability ?? 0,
      otherDeductions: d.additional ?? 0,
      totalEmployeeTaxes: d.totalEmployeeTaxes ?? 0,
    },
  };
}