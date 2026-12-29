import "server-only";

import {
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  unauthenticatedResponse,
} from "@/lib/tenant";
import {
  complimentaryBillingBlockedPayload,
  isComplimentaryTenant,
} from "@/lib/complimentary-access";
import { getStripeServerClient } from "@/lib/stripe-payments";
import { findPortalSubscription } from "@/lib/contractor-subscription-queries";

export async function POST(request) {
  try {
    let requestBody = {};
    try {
      requestBody = await request.json();
    } catch {
      requestBody = {};
    }

    const source = String(requestBody?.source || "").trim().toLowerCase();
    const isBillPaymentsFlow = source === "bill-payments";

    const context = await getAuthenticatedTenantContext(request);

    if (!context.authenticated) {
      return unauthenticatedResponse();
    }

    if (!canWrite(context.role)) {
      return forbiddenResponse();
    }

    if (isComplimentaryTenant(context.tenantDbId)) {
      return new Response(JSON.stringify(complimentaryBillingBlockedPayload()), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }

    const stripe = getStripeServerClient();
    if (!stripe) {
      return new Response(
        JSON.stringify({ success: false, error: "Stripe is not configured" }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }

    const { data: subscription, error: queryError } = await findPortalSubscription(
      context.tenantDbId,
      "stripe_customer_id, status",
    );

    if (queryError) {
      throw new Error(`Error finding subscription: ${queryError.message}`);
    }

    if (!subscription?.stripe_customer_id) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "No subscription customer found for billing setup",
        }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );
    }

    const origin = new URL(request.url).origin;
    const returnUrl = isBillPaymentsFlow
      ? `${origin}/bill-payments?subscription=updated`
      : `${origin}/subscriptions?billing=updated`;

    const portalSession = await stripe.billingPortal.sessions.create({
      customer: subscription.stripe_customer_id,
      return_url: returnUrl,
    });

    return new Response(
      JSON.stringify({ success: true, url: portalSession.url }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("[subscriptions/portal] error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message || "Failed to create billing portal session",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}
