const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function readHeaderOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

export function resolveRequestTrustedOrigin(requestUrl, appBaseUrl) {
  try {
    const url = new URL(requestUrl);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      return url.origin;
    }
  } catch {
    // Fall through to the configured app origin.
  }

  const configured = readHeaderOrigin(appBaseUrl);
  if (configured) return configured;

  try {
    return new URL(requestUrl).origin;
  } catch {
    return "";
  }
}

/**
 * Cookie-authenticated mutations must send a matching Origin or Referer.
 * Bearer clients and requests without a session cookie are not CSRF targets.
 * Returns null when the request may continue.
 */
export function csrfBlocksMutation({
  method,
  hasSessionCookie = false,
  hasBearerToken = false,
  trustedOrigin = "",
  originHeader = "",
  refererHeader = "",
} = {}) {
  const verb = String(method || "GET").toUpperCase();
  if (!MUTATION_METHODS.has(verb)) return null;
  if (hasBearerToken) return null;
  if (!hasSessionCookie) return null;

  const trusted = readHeaderOrigin(trustedOrigin);
  if (!trusted) {
    return { status: 500, error: "Security origin is not configured" };
  }

  const origin = readHeaderOrigin(originHeader);
  const referer = readHeaderOrigin(refererHeader);
  if (origin) {
    if (origin !== trusted) {
      return { status: 403, error: "CSRF validation failed" };
    }
    return null;
  }
  if (referer) {
    if (referer !== trusted) {
      return { status: 403, error: "CSRF validation failed" };
    }
    return null;
  }
  return { status: 403, error: "Missing origin headers" };
}
