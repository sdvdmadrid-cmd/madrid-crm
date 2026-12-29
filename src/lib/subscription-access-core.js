/**
 * Pure subscription access rules (Edge-safe — no server imports).
 */

export const SUBSCRIPTION_STATES = {
  SUPER_ADMIN: "super_admin",
  COMPLIMENTARY: "complimentary",
  ACTIVE: "active",
  TRIAL: "trial",
  STRIPE_TRIALING: "trialing",
  PAST_DUE: "past_due",
  CANCELLED: "cancelled",
  EXPIRED_TRIAL: "expired_trial",
  REVOKED: "revoked",
};

export const LOOKUP_FOUND = "found";
export const LOOKUP_NONE = "none";
export const LOOKUP_ERROR = "error";
export const LOOKUP_UNCONFIGURED = "unconfigured";

export const REVOCATION_REVOKE = "revoke";
export const REVOCATION_RESTORE = "restore";
export const REVOCATION_NONE = "none";

const ACTIVE_STRIPE_STATUSES = new Set(["trialing", "active"]);
const RESTRICTED_STRIPE_STATUSES = new Set([
  "past_due",
  "unpaid",
  "canceled",
  "cancelled",
  "paused",
  "incomplete",
  "incomplete_expired",
]);

const STORED_STATUS_BY_STRIPE_STATUS = {
  active: "active",
  trialing: "trialing",
  paused: "paused",
  past_due: "past_due",
  cancelled: "cancelled",
  canceled: "cancelled",
  unpaid: "past_due",
  incomplete: "past_due",
  incomplete_expired: "past_due",
};

function defaultStatusLog(payload) {
  console.warn("[subscription-status] unrecognized Stripe status", payload);
}

/**
 * Map a Stripe subscription status onto the values contractor_subscriptions allows.
 * Unknown values store past_due so they cannot grant access.
 */
export function normalizeSubscriptionDbStatus(stripeStatus, log = defaultStatusLog) {
  const raw = String(stripeStatus ?? "");
  const status = raw.trim().toLowerCase();
  if (!status) {
    log({ status: "empty" });
    return "past_due";
  }
  if (!/^[a-z0-9_]+$/.test(status)) {
    log({ status: "invalid", length: status.length });
    return "past_due";
  }
  const stored = STORED_STATUS_BY_STRIPE_STATUS[status];
  if (stored) return stored;
  log({ status });
  return "past_due";
}

export function classifyLookupFailure(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");
  if (
    code === "PGRST205" ||
    code === "42P01" ||
    code === "PGRST202" ||
    code === "42883" ||
    /schema cache/i.test(message) ||
    /could not find the (table|function)/i.test(message)
  ) {
    return LOOKUP_UNCONFIGURED;
  }
  return LOOKUP_ERROR;
}

function rowTime(value) {
  const ms = new Date(value || 0).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function compareIdDesc(a, b) {
  return String(b?.id || "").localeCompare(String(a?.id || ""));
}

/** Granting rows: active before trialing, then newest created_at, then greatest id. */
export function compareGrantingSubscriptionRows(a, b) {
  const rank = (row) => (String(row?.status || "").toLowerCase() === "active" ? 2 : 1);
  const byStatus = rank(b) - rank(a);
  if (byStatus !== 0) return byStatus;
  const byTime = rowTime(b?.created_at) - rowTime(a?.created_at);
  if (byTime !== 0) return byTime;
  return compareIdDesc(a, b);
}

/** Any-status tie break used when no granting row exists. */
export function compareSubscriptionRecency(a, b) {
  const byTime = rowTime(b?.created_at) - rowTime(a?.created_at);
  if (byTime !== 0) return byTime;
  return compareIdDesc(a, b);
}

export function interpretSubscriptionRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const granting = list.filter((row) =>
    ACTIVE_STRIPE_STATUSES.has(String(row?.status || "").toLowerCase()),
  );
  if (granting.length > 0) {
    const top = [...granting].sort(compareGrantingSubscriptionRows)[0];
    return {
      outcome: LOOKUP_FOUND,
      status: String(top.status || "").toLowerCase(),
      granting: true,
      rowId: top.id || null,
    };
  }
  if (list.length > 0) {
    const top = [...list].sort(compareSubscriptionRecency)[0];
    return {
      outcome: LOOKUP_FOUND,
      status: String(top.status || "").toLowerCase(),
      granting: false,
      rowId: top.id || null,
    };
  }
  return { outcome: LOOKUP_NONE, status: null, granting: false, rowId: null };
}

export function selectLatestAccessEvent(events) {
  const list = Array.isArray(events) ? events : [];
  if (list.length === 0) return null;
  return [...list].sort((a, b) => {
    const bySequence = Number(b?.sequence || 0) - Number(a?.sequence || 0);
    if (bySequence !== 0) return bySequence;
    return compareIdDesc(a, b);
  })[0];
}

export function shouldReconcileSubscription({
  subscriptionOutcome = LOOKUP_NONE,
  revocationOutcome = REVOCATION_NONE,
} = {}) {
  if (
    revocationOutcome === REVOCATION_REVOKE ||
    revocationOutcome === LOOKUP_ERROR ||
    revocationOutcome === LOOKUP_UNCONFIGURED
  ) {
    return false;
  }
  return subscriptionOutcome === LOOKUP_NONE;
}

function denyingState(status) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "canceled" || normalized === "cancelled") {
    return SUBSCRIPTION_STATES.CANCELLED;
  }
  return SUBSCRIPTION_STATES.PAST_DUE;
}

/**
 * Access order: super_admin, administrative revoke, complimentary, granting row,
 * any other row, then the legacy flag and trial when no row exists.
 * Lookup failures do not invent a missing row and do not apply a lock.
 */
export function decideSubscriptionEntitlement(input = {}, nowMs = Date.now()) {
  const role = String(input.role || "").toLowerCase();
  if (role === "super_admin") {
    return {
      state: SUBSCRIPTION_STATES.SUPER_ADMIN,
      hasBusinessAccess: true,
      isRestricted: false,
      isSubscribed: true,
      stripeSubscriptionStatus: String(input.stripeSubscriptionStatus || ""),
      cookieWritable: false,
    };
  }

  if (input.revocationOutcome === REVOCATION_REVOKE) {
    return {
      state: SUBSCRIPTION_STATES.REVOKED,
      hasBusinessAccess: false,
      isRestricted: true,
      isSubscribed: false,
      stripeSubscriptionStatus: String(input.stripeSubscriptionStatus || ""),
      cookieWritable: true,
    };
  }

  if (input.complimentaryAccess === true) {
    return {
      state: SUBSCRIPTION_STATES.COMPLIMENTARY,
      hasBusinessAccess: true,
      isRestricted: false,
      isSubscribed: true,
      stripeSubscriptionStatus: String(input.stripeSubscriptionStatus || ""),
      cookieWritable: false,
    };
  }

  const subscriptionOutcome = input.subscriptionOutcome || LOOKUP_NONE;
  const status = String(input.stripeSubscriptionStatus || "").trim().toLowerCase();

  if (subscriptionOutcome === LOOKUP_FOUND) {
    if (ACTIVE_STRIPE_STATUSES.has(status)) {
      return {
        state:
          status === "trialing"
            ? SUBSCRIPTION_STATES.STRIPE_TRIALING
            : SUBSCRIPTION_STATES.ACTIVE,
        hasBusinessAccess: true,
        isRestricted: false,
        isSubscribed: true,
        stripeSubscriptionStatus: status,
        cookieWritable: true,
      };
    }
    return {
      state: denyingState(status),
      hasBusinessAccess: false,
      isRestricted: true,
      isSubscribed: false,
      stripeSubscriptionStatus: status,
      cookieWritable: true,
    };
  }

  const legacy = resolveSubscriptionAccess(
    {
      role,
      isSubscribed: input.isSubscribed === true,
      trialEndDate: input.trialEndDate || null,
      complimentaryAccess: false,
      stripeSubscriptionStatus:
        subscriptionOutcome === LOOKUP_NONE
          ? String(input.sessionStripeStatus || "")
          : String(input.sessionStripeStatus || ""),
    },
    nowMs,
  );

  return {
    ...legacy,
    isSubscribed: input.isSubscribed === true,
    stripeSubscriptionStatus: String(input.sessionStripeStatus || ""),
    cookieWritable: false,
  };
}

export function parseTrialEndMs(trialEndDate) {
  if (!trialEndDate) return null;
  const ms = new Date(trialEndDate).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function isTrialActive(trialEndDate, nowMs = Date.now()) {
  const trialEndMs = parseTrialEndMs(trialEndDate);
  if (trialEndMs === null) return false;
  return nowMs <= trialEndMs;
}

/**
 * Resolve whether the tenant may use business features (CRM, jobs, payroll, etc.).
 */
export function resolveSubscriptionAccess(input = {}, nowMs = Date.now()) {
  const role = String(input.role || "").toLowerCase();
  const stripeStatus = String(input.stripeSubscriptionStatus || "")
    .trim()
    .toLowerCase();

  if (role === "super_admin") {
    return {
      state: SUBSCRIPTION_STATES.SUPER_ADMIN,
      hasBusinessAccess: true,
      isRestricted: false,
    };
  }

  if (input.complimentaryAccess === true) {
    return {
      state: SUBSCRIPTION_STATES.COMPLIMENTARY,
      hasBusinessAccess: true,
      isRestricted: false,
    };
  }

  if (RESTRICTED_STRIPE_STATUSES.has(stripeStatus)) {
    const state =
      stripeStatus === "past_due" || stripeStatus === "unpaid"
        ? SUBSCRIPTION_STATES.PAST_DUE
        : SUBSCRIPTION_STATES.CANCELLED;
    return {
      state,
      hasBusinessAccess: false,
      isRestricted: true,
    };
  }

  if (input.isSubscribed === true || ACTIVE_STRIPE_STATUSES.has(stripeStatus)) {
    return {
      state:
        stripeStatus === "trialing"
          ? SUBSCRIPTION_STATES.STRIPE_TRIALING
          : SUBSCRIPTION_STATES.ACTIVE,
      hasBusinessAccess: true,
      isRestricted: false,
    };
  }

  if (isTrialActive(input.trialEndDate, nowMs)) {
    return {
      state: SUBSCRIPTION_STATES.TRIAL,
      hasBusinessAccess: true,
      isRestricted: false,
    };
  }

  return {
    state: SUBSCRIPTION_STATES.EXPIRED_TRIAL,
    hasBusinessAccess: false,
    isRestricted: true,
  };
}

export const SUBSCRIPTION_ALLOWED_PAGE_PREFIXES = [
  "/subscribe",
  "/legal-required",
  "/legal",
];

export const SUBSCRIPTION_ALLOWED_API_PREFIXES = [
  "/api/subscriptions",
  "/api/auth",
  "/api/legal",
  "/api/company-profile",
  "/api/payments/connect",
  "/api/payments/webhooks",
  "/api/email/webhooks",
  "/api/health",
  "/api/portal",
];

export function isSubscriptionBypassPath(pathname, apiPrefixes, pagePrefixes) {
  const path = String(pathname || "");
  if (!path) return false;

  const prefixes = path.startsWith("/api/") ? apiPrefixes : pagePrefixes;
  return prefixes.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

export function subscriptionRequiredApiResponse() {
  return {
    status: 403,
    body: {
      success: false,
      error:
        "Your subscription is inactive. Subscribe to continue using FieldBase.",
      code: "SUBSCRIPTION_REQUIRED",
    },
    headers: {
      "Cache-Control": "private, no-store",
      "X-Subscription-Required": "true",
    },
  };
}
