/**
 * A worker login can clock in, clock out and see its own hours. Nothing else.
 * Every other API route is closed to workers unless it is listed here.
 * Sign-in and sign-out routes under /api/auth do not use this gate.
 */
export const WORKER_API_ALLOWLIST = Object.freeze([
  "GET /api/portal/payroll/time",
  "POST /api/portal/payroll/time",
  "GET /api/legal/status",
  "GET /api/legal/version",
  "POST /api/legal/accept",
]);

const ALLOWED = new Set(WORKER_API_ALLOWLIST);

export function isWorkerApiAllowed(method, pathname) {
  const path = String(pathname || "").replace(/\/+$/, "");
  return ALLOWED.has(`${String(method || "").toUpperCase()} ${path}`);
}

/** Closed when the request cannot be read. */
export function isWorkerRequestAllowed(request) {
  try {
    return isWorkerApiAllowed(request.method, new URL(request.url).pathname);
  } catch {
    return false;
  }
}

export function workerForbiddenResponse() {
  return Response.json(
    {
      success: false,
      error: "This login can only clock in, clock out and see its own hours.",
      code: "WORKER_PORTAL_ONLY",
    },
    { status: 403, headers: { "Cache-Control": "private, no-store" } },
  );
}

/** Changes when a company issues a new worker password, which ends older sessions. */
export function readWorkerSessionVersion(user) {
  return String(user?.app_metadata?.worker_session_version || "");
}

export function isAuthUserBanned(user, nowMs = Date.now()) {
  const until = new Date(user?.banned_until || 0).getTime();
  return Number.isFinite(until) && until > nowMs;
}

export function isWorkerSessionCurrent({ session, user } = {}) {
  if (!user?.id || isAuthUserBanned(user)) return false;
  return String(session?.workerSessionVersion || "") === readWorkerSessionVersion(user);
}

const text = (value) => String(value ?? "");

/** Hours only. Rates, notes and metadata stay on the server. */
export function toWorkerTimeEntry(entry = {}) {
  return {
    id: entry.id || null,
    entryType: text(entry.entryType) || "regular",
    status: text(entry.status),
    clockIn: entry.clockIn || null,
    clockOut: entry.clockOut || null,
    hours: Number(entry.hours || 0),
    needsReview: entry.needsReview === true,
  };
}

export function toWorkerTimeOverview({
  employeeName = "",
  timeZone = "",
  openClock = null,
  shiftNeedsReview = false,
  entries = [],
  aggregation = null,
  period = null,
} = {}) {
  return {
    employeeName: text(employeeName),
    businessTimeZone: text(timeZone),
    openClock: openClock ? { id: openClock.id, clock_in: openClock.clock_in } : null,
    shiftNeedsReview: shiftNeedsReview === true,
    recentEntries: (entries || []).map(toWorkerTimeEntry),
    weekAggregation: { totalHours: Number(aggregation?.totalHours || 0) },
    period: period
      ? { periodStart: period.periodStart, periodEnd: period.periodEnd }
      : null,
  };
}
