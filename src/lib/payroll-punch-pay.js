import { computeHoursFromClock } from "./payroll-time-utils.js";

const LEAVE_TYPES = new Set(["pto", "sick"]);

function entryType(entry) {
  return String(entry?.entry_type || entry?.entryType || "regular");
}

function clockIn(entry) {
  return entry?.clock_in || entry?.clockIn || null;
}

function clockOut(entry) {
  return entry?.clock_out || entry?.clockOut || null;
}

/** PTO and sick stay payable as leave. Work hours need both clock times. */
export function isPayableTimeEntry(entry) {
  if (LEAVE_TYPES.has(entryType(entry))) return Number(entry?.hours || 0) > 0;
  return Boolean(clockIn(entry) && clockOut(entry));
}

/** A clock row has a clock-in. Manual hours with no punch do not. */
export function hasClockTimes(entry) {
  return Boolean(entry?.clock_in || entry?.clockIn);
}

/** Hours from the clock-in and clock-out. An open shift counts as 0 until it is closed. */
export function clockedHours(entry) {
  if (!hasClockTimes(entry)) return 0;
  return computeHoursFromClock(
    entry.clock_in || entry.clockIn,
    entry.clock_out || entry.clockOut,
  );
}

/** Hours that payroll may pay for this entry. */
export function payableHours(entry) {
  if (!isPayableTimeEntry(entry)) return 0;
  if (LEAVE_TYPES.has(entryType(entry))) return Number(entry.hours || 0);
  return computeHoursFromClock(clockIn(entry), clockOut(entry));
}

export function punchHoursLockedError() {
  return Object.assign(
    new Error("These hours come from clock in and clock out. Correct the time record when a punch is wrong."),
    { code: "PUNCH_HOURS_LOCKED", statusCode: 409 },
  );
}
