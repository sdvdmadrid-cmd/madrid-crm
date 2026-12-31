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
    // Some engines write midnight as 24.
    Number(parts.hour) % 24,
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

const DAY_MS = 86_400_000;

/**
 * "YYYY-MM-DDTHH:mm" in `timeZone` → UTC `Date`.
 * Null for a time that does not exist there (spring clock change).
 * A time that happens twice (autumn clock change) gives the later one.
 */
export function zonedInputToUtc(value, timeZone = DEFAULT_BUSINESS_TIME_ZONE) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(String(value || "").trim());
  if (!match) return null;
  const [y, m, d, hour, minute] = match.slice(1).map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, minute);
  if (new Date(wall).toISOString().slice(0, 16) !== match[0].slice(0, 16)) return null;
  const instants = [wall - DAY_MS, wall + DAY_MS]
    .map((near) => wall - timezoneOffsetMs(new Date(near), timeZone))
    .filter((instant) => instant + timezoneOffsetMs(new Date(instant), timeZone) === wall);
  return instants.length ? new Date(Math.max(...instants)) : null;
}

/** Instant → "YYYY-MM-DDTHH:mm" in `timeZone`, for a datetime-local input. */
export function toZonedInput(instant, timeZone = DEFAULT_BUSINESS_TIME_ZONE) {
  const date = new Date(instant);
  if (!instant || !Number.isFinite(date.getTime())) return "";
  const wall = date.getTime() + timezoneOffsetMs(new Date(Math.floor(date.getTime() / 1000) * 1000), timeZone);
  return new Date(wall).toISOString().slice(0, 16);
}

/** "Wed, Dec 30, 7:02 AM" in the company's time zone. */
export function formatShiftTime(instant, { timeZone, locale = "en", dateOnly = false, timeOnly = false } = {}) {
  const date = new Date(instant);
  if (!instant || !Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    timeZone: isValidIanaTimeZone(timeZone) ? timeZone : undefined,
    ...(timeOnly ? {} : { weekday: "short", month: "short", day: "numeric" }),
    ...(dateOnly ? {} : { hour: "numeric", minute: "2-digit" }),
  }).format(date);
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