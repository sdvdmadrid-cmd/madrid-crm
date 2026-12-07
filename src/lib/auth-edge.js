import { resolveSessionSecret } from "./session-secret.js";
import {
  sessionAudienceAccepted,
  sessionIssuerAccepted,
  sessionJwtAudience,
  sessionJwtIssuer,
} from "./session-cookie.js";

const MIN_SECRET_LENGTH = Number(process.env.SESSION_SECRET_MIN_LENGTH || 32);
const JWT_ISSUER = sessionJwtIssuer();
const JWT_AUDIENCE = sessionJwtAudience();
const SESSION_VERSION = process.env.SESSION_VERSION || "2026-05-05-global-logout-1";

const encoder = new TextEncoder();

function decodeBase64Url(input) {
  const normalized = String(input || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function decodeBase64UrlJson(input) {
  try {
    return JSON.parse(new TextDecoder().decode(decodeBase64Url(input)));
  } catch {
    return null;
  }
}

export async function verifyEdgeSessionToken(token) {
  const resolved = resolveSessionSecret();
  const sessionSecret = resolved.value;

  if (!sessionSecret) {
    throw new Error("SESSION_SECRET must be configured");
  }

  if (process.env.NODE_ENV === "production" && sessionSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production`,
    );
  }

  if (!token || typeof token !== "string") {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeBase64UrlJson(encodedHeader);
  const payload = decodeBase64UrlJson(encodedPayload);

  if (!header || !payload || header.alg !== "HS256") {
    return null;
  }

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(sessionSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );

    const validSignature = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeBase64Url(encodedSignature),
      encoder.encode(`${encodedHeader}.${encodedPayload}`),
    );

    if (!validSignature) {
      return null;
    }
  } catch {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);

  if (typeof payload.exp === "number" && payload.exp <= now) {
    return null;
  }

  if (typeof payload.nbf === "number" && payload.nbf > now) {
    return null;
  }

  if (!sessionIssuerAccepted(payload.iss)) {
    return null;
  }

  if (!sessionAudienceAccepted(payload.aud)) {
    return null;
  }

  if (payload.sv !== SESSION_VERSION) {
    return null;
  }

  return payload && typeof payload === "object" ? payload : null;
}

function encodeBase64UrlBytes(bytes) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/_/g, "/").replace(/=+$/, "");
}

/** Sign a session JWT in Edge middleware (HS256). */
export async function signEdgeSessionToken(payload = {}, expiresInSeconds = 604800) {
  const resolved = resolveSessionSecret();
  const sessionSecret = resolved.value;
  if (!sessionSecret) {
    throw new Error("SESSION_SECRET must be configured");
  }

  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const body = {
    ...payload,
    sv: SESSION_VERSION,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const encodedHeader = encodeBase64UrlBytes(encoder.encode(JSON.stringify(header)));
  const encodedPayload = encodeBase64UrlBytes(encoder.encode(JSON.stringify(body)));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(sessionSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(signingInput),
  );

  return `${signingInput}.${encodeBase64UrlBytes(new Uint8Array(signature))}`;
}