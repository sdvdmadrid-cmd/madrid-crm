import { recoverPendingBillPaymentSideEffects } from "@/lib/bill-payment-side-effects";
import {
  isCronAuthorized,
  unauthorizedCronResponse,
} from "@/lib/cron-auth";
import { retryOwedDisputeRecoveries } from "@/lib/invoice-returns-sync";
import { recoverPendingStripeWebhookEvents } from "@/lib/stripe-webhook-processing";

export const runtime = "nodejs";
export const maxDuration = 60;

const CRON_ENV_KEYS = ["STRIPE_WEBHOOK_RECOVERY_CRON_SECRET", "BILL_AUTOPAY_CRON_SECRET"];

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parseLimit(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), 1), 100);
}

/** Its own failure must not hide the result of the webhook recovery. */
async function retryDisputes(limit) {
  try {
    return await retryOwedDisputeRecoveries({ limit });
  } catch (error) {
    console.error("[api/payments/webhooks/stripe/recover] dispute retry", error);
    return { scanned: 0, failed: 1 };
  }
}

/**
 * Authenticated recovery dispatcher.
 * Finds pending/expired Stripe webhook claims and processes stored payloads
 * without requiring another Stripe delivery.
 */
async function handleRecover(request) {
  if (!isCronAuthorized(request, CRON_ENV_KEYS)) {
    return unauthorizedCronResponse();
  }

  const url = new URL(request.url);
  const limit = parseLimit(url.searchParams.get("limit"), 10);
  const maxAttempts = parseLimit(url.searchParams.get("maxAttempts"), 25);

  try {
    const result = await recoverPendingStripeWebhookEvents({
      limit,
      maxAttempts,
      leaseSeconds: 120,
    });

    if (!result.success) {
      return jsonResponse(
        {
          success: false,
          error: result.reason || "Recovery list failed",
          status: result.status,
        },
        result.status === "unavailable" ? 503 : 500,
      );
    }

    const sideEffects = await recoverPendingBillPaymentSideEffects({
      limit,
      maxAttempts,
    });

    const disputeRecoveries = await retryDisputes(limit);

    const recovered = result.results.filter((row) => row.status === "recovered").length;
    const busy = result.results.filter((row) => row.status === "busy").length;
    const failed = result.results.filter((row) => row.status === "failed").length;
    const sideEffectCompleted = (sideEffects.results || []).filter(
      (row) => row.status === "completed",
    ).length;

    return jsonResponse({
      success: true,
      scanned: result.scanned,
      recovered,
      busy,
      failed,
      results: result.results,
      disputeRecoveries,
      sideEffects: {
        scanned: sideEffects.scanned || 0,
        completed: sideEffectCompleted,
        results: sideEffects.results || [],
      },
    });
  } catch (error) {
    console.error("[api/payments/webhooks/stripe/recover] error", error);
    return jsonResponse(
      {
        success: false,
        error: error instanceof Error ? error.message : "Recovery failed",
      },
      500,
    );
  }
}

export async function GET(request) {
  return handleRecover(request);
}

export async function POST(request) {
  return handleRecover(request);
}
