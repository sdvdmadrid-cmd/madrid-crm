/**
 * FieldBase session identity.
 * New cookies and tokens use FieldBase names.
 * Older madrid_session cookies and madrid-app tokens are still accepted
 * so a deploy does not log current users out. Logout and new logins clear them.
 */

export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production"
    ? "__Host-fieldbase_session"
    : "fieldbase_session";

export const SESSION_COOKIE_CANDIDATES = [
  "__Host-fieldbase_session",
  "fieldbase_session",
  "__Host-madrid_session",
  "madrid_session",
];

const LEGACY_ISSUERS = new Set(["madrid-app"]);
const LEGACY_AUDIENCES = new Set(["madrid-app-users"]);

export function sessionJwtIssuer() {
  const fromEnv = String(process.env.SESSION_JWT_ISSUER || "").trim();
  if (!fromEnv || LEGACY_ISSUERS.has(fromEnv)) return "fieldbase";
  return fromEnv;
}

export function sessionJwtAudience() {
  const fromEnv = String(process.env.SESSION_JWT_AUDIENCE || "").trim();
  if (!fromEnv || LEGACY_AUDIENCES.has(fromEnv)) return "fieldbase-users";
  return fromEnv;
}

export function acceptedSessionIssuers() {
  return [...new Set([sessionJwtIssuer(), "fieldbase", "madrid-app"])];
}

export function acceptedSessionAudiences() {
  return [...new Set([sessionJwtAudience(), "fieldbase-users", "madrid-app-users"])];
}

export function sessionIssuerAccepted(issuer) {
  return acceptedSessionIssuers().includes(String(issuer || ""));
}

export function sessionAudienceAccepted(audience) {
  const values = Array.isArray(audience) ? audience : [audience];
  const accepted = new Set(acceptedSessionAudiences());
  return values.some((value) => accepted.has(String(value || "")));
}

export function readCookieStoreSession(cookieStore) {
  if (!cookieStore || typeof cookieStore.get !== "function") return "";
  for (const name of SESSION_COOKIE_CANDIDATES) {
    const value = cookieStore.get(name)?.value;
    if (value) return value;
  }
  return "";
}

export function readSessionTokenFromCookieHeader(cookieHeader) {
  const header = String(cookieHeader || "");
  if (!header) return "";

  const values = {};
  for (const pair of header.split(";")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    if (values[key]) continue;
    const raw = trimmed.slice(index + 1).trim();
    try {
      values[key] = decodeURIComponent(raw);
    } catch {
      values[key] = raw;
    }
  }

  for (const name of SESSION_COOKIE_CANDIDATES) {
    if (values[name]) return values[name];
  }
  return "";
}

export function readRequestSessionCookie(request) {
  if (request?.cookies && typeof request.cookies.get === "function") {
    for (const name of SESSION_COOKIE_CANDIDATES) {
      const value = request.cookies.get(name)?.value;
      if (value) return value;
    }
  }
  const header = request?.headers?.get?.("cookie");
  return readSessionTokenFromCookieHeader(header);
}

export function cookieHeaderHasSession(cookieHeader) {
  return Boolean(readSessionTokenFromCookieHeader(cookieHeader));
}

export function expireLegacySessionCookies(response) {
  if (!response?.cookies?.set) return;
  for (const name of SESSION_COOKIE_CANDIDATES) {
    if (name === SESSION_COOKIE_NAME) continue;
    response.cookies.set(name, "", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 0,
    });
  }
}

export function clearLegacySessionCookieHeaders() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return SESSION_COOKIE_CANDIDATES.filter((name) => name !== SESSION_COOKIE_NAME).map(
    (name) => `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  );
}

export function clearSessionCookieHeaders() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return SESSION_COOKIE_CANDIDATES.map(
    (name) => `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  );
}
