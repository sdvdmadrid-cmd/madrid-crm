/**
 * Business-local calendar for payroll time (work days, pay weeks, query bounds).
 * Time zone comes from payroll_settings.metadata.businessTimeZone (or timeZone),
 * else a US state default from defaultWorkState, else America/Chicago.
 */

export const DEFAULT_BUSINESS_TIME_ZONE = "America/Chicago";

const STATE_TIME_ZONE = {
  AL: "America/Chicago",
  AK: "America/Anchorage",
  AZ: "America/Phoenix",
  AR: "America/Chicago",
  CA: "America/Los_Angeles",
  CO: "America/Denver",
  CT: "America/New_York",
  DE: "America/New_York",
  FL: "America/New_York",
  GA: "America/New_York",
  HI: "Pacific/Honolulu",
  IA: "America/Chicago",
  ID: "America/Boise",
  IL: "America/Chicago",
  IN: "America/Indiana/Indianapolis",
  KS: "America/Chicago",
  KY: "America/New_York",
  LA: "America/Chicago",
  MA: "America/New_York",
  MD: "America/New_York",
  ME: "America/New_York",
  MI: "America/Detroit",
  MN: "America/Chicago",
  MO: "America/Chicago",
  MS: "America/Chicago",
  MT: "America/Denver",
  NC: "America/New_York",
  ND: "America/Chicago",
  NE: "America/Chicago",
  NH: "America/New_York",
  NJ: "America/New_York",
  NM: "America/Denver",
  NV: "America/Los_Angeles",
  NY: "America/New_York",
  OH: "America/New_York",
  OK: "America/Chicago",
  OR: "America/Los_Angeles",
  PA: "America/New_York",
  RI: "America/New_York",
  SC: "America/New_York",
  SD: "America/Chicago",
  TN: "America/Chicago",
  TX: "America/Chicago",
  UT: "America/Denver",
  VA: "America/New_York",
  VT: "America/New_York",
  WA: "America/Los_Angeles",
  WI: "America/Chicago",
  WV: "America/New_York",
  WY: "America/Denver",
};

export function isValidIanaTimeZone(timeZone) {
  const tz = String(timeZone || "").trim();
  if (!tz) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function resolveBusinessTimeZone(settings = {}) {
  const metadata =
    settings.metadata && typeof settings.metadata === "object"
      ? settings.metadata
      : {};
  const candidates = [
    metadata.businessTimeZone,
    metadata.timeZone,
    metadata.timezone,
    settings.businessTimeZone,
  ];
  for (const candidate of candidates) {
    const tz = String(candidate || "").trim();
    if (isValidIanaTimeZone(tz)) return tz;
  }

  const state = String(settings.defaultWorkState || "").trim().toUpperCase();
  if (state && STATE_TIME_ZONE[state]) {
    return STATE_TIME_ZONE[state];
  }

  return DEFAULT_BUSINESS_TIME_ZONE;
}

export function zonedYmd(instant, timeZone = DEFAULT_BUSINESS_TIME_ZONE) {
  const d = instant instanceof Date ? instant : new Date(instant);
  if (!Number.isFinite(d.getTime())) return null;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(d).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function zonedWeekday(instant, timeZone = DEFAULT_BUSINESS_TIME_ZONE) {
  const d = instant instanceof Date ? instant : new Date(instant);
  const short = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
  }).format(d);
  const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[short] ?? 0;
}

function timezoneOffsetMs(utcDate, timeZone) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(
    dtf.formatToParts(utcDate).map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - utcDate.getTime();
}

/** Local calendar date/time in `timeZone` → UTC `Date` (no Temporal polyfill). */
function zonedLocalToUtc(plainYmd, time, timeZone) {
  const [y, m, d] = plainYmd.split("-").map(Number);
  const utcGuess = Date.UTC(
    y,
    m - 1,
    d,
    time.hour,
    time.minute ?? 0,
    time.second ?? 0,
    time.ms ?? 0,
  );
  const offset = timezoneOffsetMs(new Date(utcGuess), timeZone);
  return new Date(utcGuess - offset);
}

function addDaysToYmd(ymd, deltaDays) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Inclusive pay-period instants in UTC for DB range filters. */
export function payPeriodUtcBounds(
  periodStart,
  periodEnd,
  timeZone = DEFAULT_BUSINESS_TIME_ZONE,
) {
  const startPlain = String(periodStart).trim();
  const endPlain = String(periodEnd).trim();
  const startBound = zonedLocalToUtc(
    startPlain,
    { hour: 0, minute: 0, second: 0, ms: 0 },
    timeZone,
  ).toISOString();
  const endBound = zonedLocalToUtc(
    endPlain,
    { hour: 23, minute: 59, second: 59, ms: 999 },
    timeZone,
  ).toISOString();
  return { startBound, endBound };
}

/** Current calendar week in the business time zone (respects payWeekStartDay). */
export function currentBusinessWeekPeriod({
  timeZone = DEFAULT_BUSINESS_TIME_ZONE,
  weekStartDay = 1,
  anchor = new Date(),
} = {}) {
  const todayYmd = zonedYmd(anchor, timeZone);
  const dow = zonedWeekday(anchor, timeZone);
  const startDow = Number(weekStartDay);
  const diff = dow >= startDow ? dow - startDow : dow + 7 - startDow;
  const periodStart = addDaysToYmd(todayYmd, -diff);
  const periodEnd = addDaysToYmd(periodStart, 6);
  return {
    periodStart,
    periodEnd,
    timeZone,
    weekStartDay: startDow,
  };
}