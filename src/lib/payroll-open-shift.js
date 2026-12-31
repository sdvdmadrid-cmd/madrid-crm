/** An open shift this old is treated as a forgotten clock-out. */
export const OPEN_SHIFT_REVIEW_HOURS = 14;

const REVIEW_MS = OPEN_SHIFT_REVIEW_HOURS * 3_600_000;

/** Uses elapsed time, so night shifts and clock changes do not affect it. */
export function isShiftInReview(clockIn, nowMs = Date.now()) {
  if (!clockIn) return false;
  const start = new Date(clockIn).getTime();
  return Number.isFinite(start) && nowMs - start >= REVIEW_MS;
}

/** Open shifts with a clock-in at or before this instant need review. */
export function shiftReviewCutoffIso(nowMs = Date.now()) {
  return new Date(nowMs - REVIEW_MS).toISOString();
}
