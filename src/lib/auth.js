import "server-only";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { resolveSessionSecret } from "@/lib/session-secret";
import {
  LOGOUT_GUARD_COOKIE,
  LOGOUT_GUARD_MAX_AGE_SECONDS,
} from "@/lib/auth-logout-guard.js";
import {
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_CANDIDATES,
  acceptedSessionAudiences,
  acceptedSessionIssuers,
  sessionJwtAudience,
  sessionJwtIssuer,
} from "@/lib/session-cookie";

const SESSION_TTL_SECONDS = Number(
  process.env.SESSION_TTL_SECONDS || 60 * 60 * 24 * 7,
);
const SESSION_PERSISTENT_COOKIE = process.env.SESSION_PERSISTENT_COOKIE === "1";
const MIN_SECRET_LENGTH = Number(process.env.SESSION_SECRET_MIN_LENGTH || 32);
const JWT_ISSUER = sessionJwtIssuer();
const JWT_AUDIENCE = sessionJwtAudience();
const SESSION_VERSION = process.env.SESSION_VERSION || "2026-05-05-global-logout-1";

function assertSessionSecret() {
  const resolved = resolveSessionSecret();
  const secret = resolved.value;

  if (!secret) {
    throw new Error("SESSION_SECRET must be configured");
  }

  if (process.env.NODE_ENV === "production" && secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production`,
    );
  }

  return secret;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== "string" || !stored.includes(":"))
    return false;
  const [salt, originalHash] = stored.split(":");
  try {
    const computedHash = crypto.scryptSync(password, salt, 64).toString("hex");
    const original = Buffer.from(originalHash, "hex");
    const computed = Buffer.from(computedHash, "hex");
    if (original.length !== computed.length) return false;
    return crypto.timingSafeEqual(original, computed);
  } catch {
    return false;
  }
}

const JWT_STANDARD_CLAIMS = new Set([
  "exp",
  "iat",
  "nbf",
  "aud",
  "iss",
  "sub",
  "jti",
]);

/** jwt.verify returns standard claims that must not be passed back into jwt.sign. */
export function normalizeSessionPayloadForSigning(payload = {}) {
  const clean = { ...(payload && typeof payload === "object" ? payload : {}) };
  for (const key of JWT_STANDARD_CLAIMS) {
    delete clean[key];
  }
  delete clean.sv;
  return clean;
}

export function createSessionToken(payload) {
  const sessionSecret = assertSessionSecret();
  const normalized = normalizeSessionPayloadForSigning(payload);
  return jwt.sign({ ...normalized, sv: SESSION_VERSION }, sessionSecret, {
    algorithm: "HS256",
    expiresIn: SESSION_TTL_SECONDS,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}

export function verifySessionToken(token) {
  const sessionSecret = assertSessionSecret();
  if (!token || typeof token !== "string") return null;

  try {
    const payload = jwt.verify(token, sessionSecret, {
      algorithms: ["HS256"],
      issuer: acceptedSessionIssuers(),
      audience: acceptedSessionAudiences(),
    });
    if (!payload || payload.sv !== SESSION_VERSION) {
      return null;
    }
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader) {
  const values = {};
  if (!cookieHeader) return values;

  for (const pair of cookieHeader.split(";")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim();
    try {
      values[key] = decodeURIComponent(value);
    } catch {
      values[key] = value;
    }
  }

  return values;
}

export function getSessionFromRequest(request) {
  const authHeader = request.headers.get("authorization") || "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";

  const cookieMap = parseCookieHeader(request.headers.get("cookie") || "");
  const cookieToken =
    SESSION_COOKIE_CANDIDATES.map((name) => cookieMap[name]).find(Boolean) || "";

  const token = bearer || cookieToken;
  return verifySessionToken(token);
}

export function buildSessionCookie(token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const maxAge = SESSION_PERSISTENT_COOKIE
    ? `; Max-Age=${SESSION_TTL_SECONDS}`
    : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${maxAge}${secure}`;
}

export function clearSessionCookie() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export {
  LOGOUT_GUARD_COOKIE,
  LOGOUT_GUARD_MAX_AGE_SECONDS,
} from "@/lib/auth-logout-guard.js";

export function buildLogoutGuardCookie() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${LOGOUT_GUARD_COOKIE}=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=${LOGOUT_GUARD_MAX_AGE_SECONDS}${secure}`;
}

export function clearLogoutGuardCookie() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${LOGOUT_GUARD_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

// ---------------------------------------------------------------------------
// Email confirmation tokens — HMAC-signed JWTs using SESSION_SECRET.
// These are self-contained and do NOT rely on Supabase OTP.
// ---------------------------------------------------------------------------
const EMAIL_CONFIRM_TTL_SECONDS = 60 * 60 * 24; // 24 hours

export function createEmailConfirmToken(userId, email) {
  const secret = assertSessionSecret();
  return jwt.sign(
    { sub: userId, email, purpose: "email-confirm" },
    secret,
    { algorithm: "HS256", expiresIn: EMAIL_CONFIRM_TTL_SECONDS },
  );
}

export function verifyEmailConfirmToken(token) {
  const secret = assertSessionSecret();
  if (!token || typeof token !== "string") return null;
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (
      !payload ||
      typeof payload !== "object" ||
      payload.purpose !== "email-confirm" ||
      !payload.sub ||
      !payload.email
    ) {
      return null;
    }
    return { userId: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}
