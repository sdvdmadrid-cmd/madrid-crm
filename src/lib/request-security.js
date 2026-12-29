import "server-only";
import crypto from "node:crypto";
import { csrfBlocksMutation, resolveRequestTrustedOrigin } from "@/lib/csrf-origin";
import { cookieHeaderHasSession } from "@/lib/session-cookie";

function toBuffer(value) {
  return Buffer.from(String(value || ""));
}

export function timingSafeEqualString(left, right) {
  const leftBuffer = toBuffer(left);
  const rightBuffer = toBuffer(right);
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function hasSessionCookie(request) {
  const cookieHeader = String(request.headers.get("cookie") || "");
  return (
    cookieHeaderHasSession(cookieHeader)
  );
}

function hasBearerToken(request) {
  const authHeader = String(request.headers.get("authorization") || "").trim();
  return authHeader.toLowerCase().startsWith("bearer ");
}

export function enforceSameOriginForMutation(request) {
  const decision = csrfBlocksMutation({
    method: request.method,
    hasSessionCookie: hasSessionCookie(request),
    hasBearerToken: hasBearerToken(request),
    trustedOrigin: resolveRequestTrustedOrigin(
      request.url,
      process.env.APP_BASE_URL,
    ),
    originHeader: request.headers.get("origin"),
    refererHeader: request.headers.get("referer"),
  });
  if (!decision) return null;
  return new Response(
    JSON.stringify({ success: false, error: decision.error }),
    {
      status: decision.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
    },
  );
}
