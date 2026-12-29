import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";
// Tier caps + cap-resolver for the public-quote action buckets live
// in a pure sibling module so the unit tests can import them without
// dragging server-only / supabase into the test harness. See that
// file's header for the full bucketing strategy.
import { publicQuoteCapsForAction } from "@/lib/public-quote-rate-limit-buckets";
import {
  resolveRouteOptimizeDailyLimit,
  routeOptimizeQuotaKey,
  utcDateYmd,
} from "@/lib/google-maps-usage-core";

const RATE_LIMIT_TABLE = "auth_rate_limits";
const WINDOW_MS = 10 * 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;
const EMAIL_MAX_ATTEMPTS = 8;
const IP_MAX_ATTEMPTS = 30;
const RESET_EMAIL_MAX_ATTEMPTS = 10;
const RESET_IP_MAX_ATTEMPTS = 40;
const WEBSITE_LEAD_IP_MAX_ATTEMPTS = 20;
const WEBSITE_LEAD_SLUG_MAX_ATTEMPTS = 12;
const AI_REQUEST_IP_MAX_ATTEMPTS = 45;
const AI_REQUEST_TENANT_MAX_ATTEMPTS = 160;
const AI_REQUEST_FEATURE_MAX_ATTEMPTS = 90;
const BILL_PAY_IP_MAX_ATTEMPTS = 40;
const BILL_PAY_TENANT_MAX_ATTEMPTS = 120;
const BILL_PAY_USER_MAX_ATTEMPTS = 60;
const BILL_PAY_PLAID_IP_MAX_ATTEMPTS = 15;
const BILL_PAY_PLAID_USER_MAX_ATTEMPTS = 8;

const memoryStore = new Map();

function buildKey(scope, value) {
  return `${scope}:${String(value || "unknown")
    .trim()
    .toLowerCase()}`;
}

function nowDate() {
  return new Date();
}

function safeIp(raw) {
  const value = String(raw || "").trim();
  if (!value) return "unknown";
  return value.slice(0, 120);
}

function normalizeState(key, rawState) {
  const now = nowDate();
  if (!rawState) {
    return {
      key,
      count: 0,
      firstAttemptAt: now,
      blockedUntil: null,
      expiresAt: null,
    };
  }

  return {
    key,
    count: Number(rawState.count || 0),
    firstAttemptAt: rawState.first_attempt_at
      ? new Date(rawState.first_attempt_at)
      : rawState.firstAttemptAt
        ? new Date(rawState.firstAttemptAt)
        : now,
    blockedUntil: rawState.blocked_until
      ? new Date(rawState.blocked_until)
      : rawState.blockedUntil
        ? new Date(rawState.blockedUntil)
        : null,
    expiresAt: rawState.expires_at
      ? new Date(rawState.expires_at)
      : rawState.expiresAt
        ? new Date(rawState.expiresAt)
        : null,
  };
}

function isBlocked(state) {
  if (!state.blockedUntil) return false;
  return state.blockedUntil.getTime() > Date.now();
}

function inWindow(state, windowMs) {
  return Date.now() - state.firstAttemptAt.getTime() <= windowMs;
}

function retryAfterSeconds(state) {
  if (!state.blockedUntil) return 1;
  const seconds = Math.ceil((state.blockedUntil.getTime() - Date.now()) / 1000);
  return Math.max(seconds, 1);
}

function buildNextState(state, maxAttempts) {
  const now = nowDate();
  const freshWindow = inWindow(state, WINDOW_MS);
  const nextCount = freshWindow ? state.count + 1 : 1;
  const shouldBlock = nextCount >= maxAttempts;
  const blockedUntil = shouldBlock ? new Date(now.getTime() + BLOCK_MS) : null;
  const expiresAt = new Date(now.getTime() + Math.max(WINDOW_MS, BLOCK_MS) * 4);

  return {
    key: state.key,
    count: nextCount,
    firstAttemptAt: freshWindow ? state.firstAttemptAt : now,
    blockedUntil,
    expiresAt,
    updatedAt: now,
  };
}

async function readState(key) {
  const memoryState = memoryStore.get(key);
  if (memoryState) {
    if (
      memoryState.expiresAt &&
      memoryState.expiresAt.getTime() <= Date.now()
    ) {
      memoryStore.delete(key);
    } else {
      return normalizeState(key, memoryState);
    }
  }

  const { data, error } = await supabaseAdmin
    .from(RATE_LIMIT_TABLE)
    .select("key, count, first_attempt_at, blocked_until, expires_at")
    .eq("key", key)
    .maybeSingle();

  if (error) {
    return normalizeState(key, null);
  }

  return normalizeState(key, data);
}

async function writeState(nextState) {
  memoryStore.set(nextState.key, nextState);

  const { error } = await supabaseAdmin.from(RATE_LIMIT_TABLE).upsert(
    {
      key: nextState.key,
      count: nextState.count,
      first_attempt_at: nextState.firstAttemptAt.toISOString(),
      blocked_until: nextState.blockedUntil
        ? nextState.blockedUntil.toISOString()
        : null,
      expires_at: nextState.expiresAt
        ? nextState.expiresAt.toISOString()
        : null,
      updated_at: nextState.updatedAt.toISOString(),
    },
    { onConflict: "key" },
  );

  if (!error) {
    memoryStore.delete(nextState.key);
  }
}

async function clearState(key) {
  memoryStore.delete(key);
  await supabaseAdmin.from(RATE_LIMIT_TABLE).delete().eq("key", key);
}

export function getRequestIp(request) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const firstForwarded = forwarded.split(",")[0]?.trim();

  return safeIp(
    firstForwarded ||
      request.headers.get("x-real-ip") ||
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-client-ip") ||
      "unknown",
  );
}

export async function checkLoginRateLimit({ email, ip }) {
  const checks = [
    { key: buildKey("login:email", email) },
    { key: buildKey("login:ip", ip) },
  ];

  for (const check of checks) {
    const state = await readState(check.key);
    if (isBlocked(state)) {
      return {
        allowed: false,
        retryAfterSeconds: retryAfterSeconds(state),
      };
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordFailedLoginAttempt({ email, ip }) {
  const checks = [
    { key: buildKey("login:email", email), maxAttempts: EMAIL_MAX_ATTEMPTS },
    { key: buildKey("login:ip", ip), maxAttempts: IP_MAX_ATTEMPTS },
  ];

  for (const check of checks) {
    const state = await readState(check.key);
    const nextState = buildNextState(state, check.maxAttempts);
    await writeState(nextState);
  }
}

export async function clearLoginRateLimit({ email, ip }) {
  await Promise.all([
    clearState(buildKey("login:email", email)),
    clearState(buildKey("login:ip", ip)),
  ]);
}

export async function checkPasswordResetRateLimit({ email, ip }) {
  const superAdminEmail = String(process.env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (superAdminEmail && normalizedEmail === superAdminEmail) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const checks = [
    { key: buildKey("reset:email", email) },
    { key: buildKey("reset:ip", ip) },
  ];

  for (const check of checks) {
    const state = await readState(check.key);
    if (isBlocked(state)) {
      return {
        allowed: false,
        retryAfterSeconds: retryAfterSeconds(state),
      };
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordPasswordResetAttempt({ email, ip }) {
  const superAdminEmail = String(process.env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (superAdminEmail && normalizedEmail === superAdminEmail) {
    return { allowed: true };
  }

  const checks = [
    {
      key: buildKey("reset:email", email),
      maxAttempts: RESET_EMAIL_MAX_ATTEMPTS,
    },
    { key: buildKey("reset:ip", ip), maxAttempts: RESET_IP_MAX_ATTEMPTS },
  ];

  for (const check of checks) {
    const state = await readState(check.key);
    const nextState = buildNextState(state, check.maxAttempts);
    await writeState(nextState);
  }
}

async function checkScopedRateLimit(checks) {
  for (const check of checks) {
    const state = await readState(check.key);
    if (isBlocked(state)) {
      return {
        allowed: false,
        retryAfterSeconds: retryAfterSeconds(state),
      };
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

async function recordScopedAttempt(checks) {
  for (const check of checks) {
    const state = await readState(check.key);
    const nextState = buildNextState(state, check.maxAttempts);
    await writeState(nextState);
  }
}

function bypassPublicQuoteRateLimit() {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.E2E_BYPASS_RATE_LIMIT === "1"
  );
}

export async function checkPublicQuoteRateLimit({
  token,
  ip,
  action = "view",
}) {
  if (bypassPublicQuoteRateLimit()) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  return checkScopedRateLimit(
    [
      {
        key: buildKey(`public-quote:${action}:ip`, ip),
      },
      {
        key: buildKey(`public-quote:${action}:token`, token),
      },
    ].filter(Boolean),
  );
}

export async function recordPublicQuoteAttempt({ token, ip, action = "view" }) {
  if (bypassPublicQuoteRateLimit()) {
    return;
  }
  const caps = publicQuoteCapsForAction(action);
  return recordScopedAttempt([
    {
      key: buildKey(`public-quote:${action}:ip`, ip),
      maxAttempts: caps.ip,
    },
    {
      key: buildKey(`public-quote:${action}:token`, token),
      maxAttempts: caps.token,
    },
  ]);
}

export async function checkWebsiteLeadRateLimit({ slug, ip }) {
  return checkScopedRateLimit([
    { key: buildKey("website-lead:ip", ip) },
    { key: buildKey("website-lead:slug", slug) },
  ]);
}

export async function recordWebsiteLeadAttempt({ slug, ip }) {
  return recordScopedAttempt([
    {
      key: buildKey("website-lead:ip", ip),
      maxAttempts: WEBSITE_LEAD_IP_MAX_ATTEMPTS,
    },
    {
      key: buildKey("website-lead:slug", slug),
      maxAttempts: WEBSITE_LEAD_SLUG_MAX_ATTEMPTS,
    },
  ]);
}

export async function checkAiRateLimit({ tenantId, ip, feature }) {
  return checkScopedRateLimit([
    { key: buildKey("ai:ip", ip) },
    { key: buildKey("ai:tenant", tenantId) },
    { key: buildKey("ai:feature", feature) },
  ]);
}

export async function recordAiRateLimitAttempt({ tenantId, ip, feature }) {
  return recordScopedAttempt([
    {
      key: buildKey("ai:ip", ip),
      maxAttempts: AI_REQUEST_IP_MAX_ATTEMPTS,
    },
    {
      key: buildKey("ai:tenant", tenantId),
      maxAttempts: AI_REQUEST_TENANT_MAX_ATTEMPTS,
    },
    {
      key: buildKey("ai:feature", feature),
      maxAttempts: AI_REQUEST_FEATURE_MAX_ATTEMPTS,
    },
  ]);
}

export async function checkBillPaymentsRateLimit({
  tenantId,
  userId,
  ip,
  action = "pay",
}) {
  const prefix =
    action === "plaid" ? "bill-pay:plaid" : `bill-pay:${action}`;
  const maxIp =
    action === "plaid" ? BILL_PAY_PLAID_IP_MAX_ATTEMPTS : BILL_PAY_IP_MAX_ATTEMPTS;
  const maxUser =
    action === "plaid"
      ? BILL_PAY_PLAID_USER_MAX_ATTEMPTS
      : BILL_PAY_USER_MAX_ATTEMPTS;

  return checkScopedRateLimit([
    { key: buildKey(`${prefix}:ip`, ip) },
    { key: buildKey(`${prefix}:tenant`, tenantId) },
    { key: buildKey(`${prefix}:user`, userId) },
  ]);
}

function bypassMapsUsageQuota() {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.E2E_BYPASS_RATE_LIMIT === "1"
  );
}

function quotaDayKey(state) {
  if (!state?.firstAttemptAt) return "";
  return state.firstAttemptAt.toISOString().slice(0, 10);
}

function endOfUtcDay(date = new Date()) {
  const end = new Date(date);
  end.setUTCHours(23, 59, 59, 999);
  return end;
}

export async function getRouteOptimizeDailyQuota(tenantId) {
  const limit = resolveRouteOptimizeDailyLimit();
  if (bypassMapsUsageQuota()) {
    return { allowed: true, limit, used: 0, remaining: limit };
  }

  const day = utcDateYmd();
  const key = routeOptimizeQuotaKey(tenantId, day);
  const state = await readState(key);
  const used = quotaDayKey(state) === day ? Number(state.count || 0) : 0;
  const remaining = Math.max(0, limit - used);
  return {
    allowed: used < limit,
    limit,
    used,
    remaining,
  };
}

export async function recordRouteOptimizeDailyQuota(tenantId) {
  if (bypassMapsUsageQuota()) return;

  const day = utcDateYmd();
  const key = routeOptimizeQuotaKey(tenantId, day);
  const state = await readState(key);
  const sameDay = quotaDayKey(state) === day;
  const nextCount = sameDay ? Number(state.count || 0) + 1 : 1;
  const now = nowDate();

  await writeState({
    key,
    count: nextCount,
    firstAttemptAt: sameDay ? state.firstAttemptAt : now,
    blockedUntil: null,
    expiresAt: endOfUtcDay(now),
    updatedAt: now,
  });
}

export async function recordBillPaymentsRateLimit({
  tenantId,
  userId,
  ip,
  action = "pay",
}) {
  const prefix =
    action === "plaid" ? "bill-pay:plaid" : `bill-pay:${action}`;
  const maxIp =
    action === "plaid" ? BILL_PAY_PLAID_IP_MAX_ATTEMPTS : BILL_PAY_IP_MAX_ATTEMPTS;
  const maxUser =
    action === "plaid"
      ? BILL_PAY_PLAID_USER_MAX_ATTEMPTS
      : BILL_PAY_USER_MAX_ATTEMPTS;

  return recordScopedAttempt([
    { key: buildKey(`${prefix}:ip`, ip), maxAttempts: maxIp },
    {
      key: buildKey(`${prefix}:tenant`, tenantId),
      maxAttempts: BILL_PAY_TENANT_MAX_ATTEMPTS,
    },
    { key: buildKey(`${prefix}:user`, userId), maxAttempts: maxUser },
  ]);
}
