import { roundMoney } from "./payroll-money.js";
import {
  DEFAULT_BUSINESS_TIME_ZONE,
  zonedYmd,
} from "./payroll-business-timezone.js";
import {
  aggregateTimeForPayRun,
  buildRunLineFromTimeEntries,
} from "./payroll-time-utils.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function normalizePeriodDate(value, fieldName = "date") {
  const text = String(value || "").trim();
  if (!DATE_ONLY.test(text)) {
    throw new Error(`${fieldName} must be YYYY-MM-DD.`);
  }
  return text;
}

/** Work date for aggregation (calendar day in the business time zone). */
export function timeEntryWorkDateIso(
  row = {},
  timeZone = DEFAULT_BUSINESS_TIME_ZONE,
) {
  const instant = row.clock_in || row.clockIn || row.created_at || row.createdAt;
  if (!instant) return null;
  return zonedYmd(instant, timeZone);
}

export function timeEntryInPayPeriod(
  row,
  periodStart,
  periodEnd,
  timeZone = DEFAULT_BUSINESS_TIME_ZONE,
) {
  const day = timeEntryWorkDateIso(row, timeZone);
  if (!day) return false;
  return day >= periodStart && day <= periodEnd;
}

export function filterTimeRowsForPayPeriod(
  rows = [],
  periodStart,
  periodEnd,
  timeZone = DEFAULT_BUSINESS_TIME_ZONE,
) {
  const start = normalizePeriodDate(periodStart, "periodStart");
  const end = normalizePeriodDate(periodEnd, "periodEnd");
  if (end < start) {
    throw new Error("periodEnd must be on or after periodStart.");
  }
  return (rows || []).filter((row) =>
    timeEntryInPayPeriod(row, start, end, timeZone),
  );
}

export function aggregateDailyHours(
  rows = [],
  timeZone = DEFAULT_BUSINESS_TIME_ZONE,
) {
  const byDay = new Map();
  for (const row of rows || []) {
    const day = timeEntryWorkDateIso(row, timeZone);
    if (!day) continue;
    const bucket = byDay.get(day) || {
      date: day,
      hoursRegular: 0,
      hoursOvertime: 0,
      ptoHours: 0,
      sickHours: 0,
      entryCount: 0,
    };
    const type = String(row.entry_type || row.entryType || "regular");
    const h = Number(row.hours || 0);
    if (type === "overtime") bucket.hoursOvertime += h;
    else if (type === "pto") bucket.ptoHours += h;
    else if (type === "sick") bucket.sickHours += h;
    else bucket.hoursRegular += h;
    bucket.entryCount += 1;
    byDay.set(day, bucket);
  }

  const days = [...byDay.values()]
    .map((d) => ({
      ...d,
      hoursRegular: roundMoney(d.hoursRegular),
      hoursOvertime: roundMoney(d.hoursOvertime),
      ptoHours: roundMoney(d.ptoHours),
      sickHours: roundMoney(d.sickHours),
      totalHours: roundMoney(
        d.hoursRegular + d.hoursOvertime + d.ptoHours + d.sickHours,
      ),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const totals = aggregateTimeForPayRun(
    (rows || []).map((row) => ({
      hours: row.hours,
      entryType: row.entry_type || row.entryType,
    })),
  );

  return {
    days,
    totals: {
      ...totals,
      totalHours: roundMoney(
        totals.hoursRegular +
          totals.hoursOvertime +
          totals.ptoHours +
          totals.sickHours,
      ),
    },
  };
}

export function buildPayPeriodRunLineFromRows(
  rows = [],
  settings = {},
  scheduleType = "biweekly",
) {
  const entries = (rows || []).map((row) => ({
    employeeId: row.employee_id || row.employeeId,
    hours: row.hours,
    entryType: row.entry_type || row.entryType,
    hourlyRate: row.hourly_rate || row.hourlyRate,
  }));
  return buildRunLineFromTimeEntries(entries, settings, scheduleType);
}