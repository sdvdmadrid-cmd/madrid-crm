import "server-only";
import { getStripeServerClient } from "@/lib/stripe-payments";
import { supabaseAdmin } from "@/lib/supabase-admin";

const PAYMENTS = "payments";
const STRIPE_REQUEST_OPTIONS = { timeout: 5_000, maxNetworkRetries: 1 };

/**
 * Checkout sessions live 24 hours at most, but Stripe retries a failed webhook
 * for days. Looking back a week still finds a payment that has not been recorded.
 */
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

async function listPendingSessionIds({ invoiceId, tenantId }) {
  const { data, error } = await supabaseAdmin
    .schema("public")
    .from(PAYMENTS)
    .select("id, stripe_session_id, created_at")
    .eq("invoice_id", invoiceId)
    .eq("contractor_id", tenantId)
    .eq("provider", "stripe")
    .eq("status", "pending")
    .gte("created_at", new Date(Date.now() - LOOKBACK_MS).toISOString())
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data || [])
    .map((row) => String(row.stripe_session_id || ""))
    .filter(Boolean);
}

async function retrieveSession(stripe, sessionId) {
  try {
    return await stripe.checkout.sessions.retrieve(
      sessionId,
      {},
      STRIPE_REQUEST_OPTIONS,
    );
  } catch (error) {
    // Created with another key (test vs live): it cannot be paid from here.
    if (error?.code === "resource_missing") return null;
    throw error;
  }
}

/**
 * Ask Stripe about every checkout not yet settled in our ledger, oldest first.
 * Throws when Stripe cannot answer; callers decide whether that is safe to ignore.
 *
 * `awaitingConfirmation` means the client finished checkout and the webhook has
 * not recorded it yet.
 */
export async function inspectInvoiceCheckoutSessions({ invoiceId, tenantId }) {
  const sessionIds = await listPendingSessionIds({ invoiceId, tenantId });
  if (sessionIds.length === 0) return { awaitingConfirmation: false, open: [] };

  const stripe = getStripeServerClient();
  if (!stripe) return { awaitingConfirmation: false, open: [] };

  const sessions = (
    await Promise.all(sessionIds.map((id) => retrieveSession(stripe, id)))
  ).filter(Boolean);

  return {
    awaitingConfirmation: sessions.some((s) => s.status === "complete"),
    open: sessions.filter((s) => s.status === "open"),
  };
}

/**
 * Close one session so it can no longer be paid.
 * @returns {Promise<"expired" | "complete">} "complete" when the client paid first
 */
export async function expireCheckoutSession(sessionId) {
  const stripe = getStripeServerClient();
  if (!stripe) throw new Error("Missing STRIPE_SECRET_KEY");
  try {
    await stripe.checkout.sessions.expire(sessionId, {}, STRIPE_REQUEST_OPTIONS);
    return "expired";
  } catch (error) {
    const current = await retrieveSession(stripe, sessionId);
    if (!current || current.status === "expired") return "expired";
    if (current.status === "complete") return "complete";
    throw error;
  }
}

/**
 * Close open sessions that would now overcharge the client: all of them, or only
 * those above `maxBalance`. Best effort, because it runs after the payment, edit
 * or cancellation that matters has already been saved.
 */
export async function expireStaleInvoiceCheckouts({
  invoiceId,
  tenantId,
  maxBalance = 0,
}) {
  try {
    const { open } = await inspectInvoiceCheckoutSessions({ invoiceId, tenantId });
    const maxCents = Math.round(Number(maxBalance || 0) * 100);
    const stale = open.filter((s) => Number(s.amount_total || 0) > maxCents);
    await Promise.all(stale.map((s) => expireCheckoutSession(s.id)));
    return stale.length;
  } catch (error) {
    console.warn("[invoice-checkout-sessions] could not close open checkouts", {
      invoiceId,
      error: error?.message || String(error),
    });
    return 0;
  }
}
