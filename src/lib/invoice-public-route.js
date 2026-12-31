import "server-only";
import crypto from "node:crypto";
import {
  checkPublicQuoteRateLimit,
  getRequestIp,
  recordPublicQuoteAttempt,
} from "@/lib/rate-limit";

const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

export function publicInvoiceJson(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...HEADERS, ...headers } });
}

/**
 * Shared wrapper for the two public invoice endpoints: rate limit first, and
 * never return an internal error message to an anonymous visitor.
 */
export async function handlePublicInvoiceRequest({ request, token, action, run }) {
  try {
    const limitInput = {
      // Limit keys are stored and lowercased, so never store the link itself.
      token: crypto.createHash("sha256").update(token).digest("hex"),
      ip: getRequestIp(request),
      action,
    };
    const limit = await checkPublicQuoteRateLimit(limitInput);
    if (!limit.allowed) {
      return publicInvoiceJson({ success: false, code: "RATE_LIMITED" }, 429, {
        "Retry-After": String(limit.retryAfterSeconds),
      });
    }
    await recordPublicQuoteAttempt(limitInput);
    return publicInvoiceJson({ success: true, data: await run() });
  } catch (error) {
    console.error(`[api/public/invoices] ${action} failed`, error);
    return publicInvoiceJson({ success: false, code: "UNAVAILABLE" }, 503);
  }
}
