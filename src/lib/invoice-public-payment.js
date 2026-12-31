import "server-only";
import { getCompanyProfileByTenant } from "@/lib/company-profile-store";
import { getEstimateBrandingByTenant } from "@/lib/estimate-email-branding";
import {
  expireCheckoutSession,
  inspectInvoiceCheckoutSessions,
} from "@/lib/invoice-checkout-sessions";
import {
  INVOICE_PAY_STATE,
  isPayableState,
  resolveInvoiceAmounts,
  resolveInvoicePayState,
} from "@/lib/invoice-pay-state";
import {
  buildInvoicePayLink,
  readInvoicePayToken,
} from "@/lib/invoice-public-access";
import {
  computePlatformFeeCents,
  getConnectStatusForTenant,
  isStripeConnectEnabled,
} from "@/lib/stripe-connect";
import {
  createStripeCheckoutSessionForInvoice,
  getStripeSecretKey,
  listInvoicePayments,
  summarizeInvoicePayments,
} from "@/lib/stripe-payments";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getRequestOrigin } from "@/lib/supabase-auth";
import { resolveUiLanguage } from "@/lib/ui-language-storage";

export const PUBLIC_CHECKOUT_SOURCE = "invoice_public";

/**
 * Short on purpose. The link itself is durable and makes a new session when
 * needed, so a short session limits how long an out-of-date amount stays payable.
 */
const CHECKOUT_SESSION_MINUTES = 60;
const MIN_REUSE_MS = 10 * 60 * 1000;

async function resolveCardPayments(tenantId) {
  if (!getStripeSecretKey()) return { available: false, accountId: "" };
  if (!isStripeConnectEnabled()) return { available: true, accountId: "" };
  const connect = await getConnectStatusForTenant(tenantId);
  return {
    available: Boolean(connect.onboarded && connect.accountId),
    accountId: connect.accountId || "",
  };
}

async function loadPaymentFacts(invoice) {
  const [paymentRows, cardPayments] = await Promise.all([
    listInvoicePayments(invoice.id, invoice.tenant_id),
    resolveCardPayments(invoice.tenant_id),
  ]);
  const ledger = summarizeInvoicePayments(invoice, paymentRows);
  return {
    invoice,
    amounts: resolveInvoiceAmounts(invoice, ledger),
    cardPayments,
  };
}

/** Everything is read from the database here; nothing comes from the browser. */
async function loadByToken(token) {
  const access = readInvoicePayToken(token);
  if (!access.ok) return { deniedState: access.reason };

  const { data: invoice, error } = await supabaseAdmin
    .from("invoices")
    .select("*")
    .eq("id", access.invoiceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!invoice?.tenant_id) return { deniedState: INVOICE_PAY_STATE.NOT_FOUND };

  return loadPaymentFacts(invoice);
}

function stateFor(facts, awaitingConfirmation = false) {
  return resolveInvoicePayState({
    invoice: facts.invoice,
    amounts: facts.amounts,
    cardPaymentsAvailable: facts.cardPayments.available,
    awaitingConfirmation,
  });
}

/** The only fields the public page may see. No ids, contact details or line items. */
async function buildView(facts, state) {
  const [profile, branding] = await Promise.all([
    getCompanyProfileByTenant({ tenantId: facts.invoice.tenant_id }).catch(
      () => null,
    ),
    getEstimateBrandingByTenant(facts.invoice.tenant_id),
  ]);
  return {
    state,
    companyName:
      profile?.publicDisplayName || profile?.companyName || branding.companyName,
    logoUrl: branding.logoUrl,
    language: resolveUiLanguage(branding.documentLanguage),
    invoiceNumber: String(facts.invoice.invoice_number || ""),
    invoiceTotal: facts.amounts.total,
    amountPaid: facts.amounts.amountPaid,
    ...(facts.amounts.amountReturned > 0
      ? { amountReturned: facts.amounts.amountReturned }
      : {}),
    balanceDue: facts.amounts.balanceDue,
  };
}

function inspectFor(facts) {
  return inspectInvoiceCheckoutSessions({
    invoiceId: facts.invoice.id,
    tenantId: facts.invoice.tenant_id,
  });
}

/**
 * @param {{ token: string, returnedFromCheckout?: boolean }} input
 *   returnedFromCheckout only matters when Stripe cannot be reached: the page then
 *   says "confirming" instead of offering to pay again. It never marks anything paid.
 */
export async function getPublicInvoiceView({
  token,
  returnedFromCheckout = false,
}) {
  const facts = await loadByToken(token);
  if (facts.deniedState) return { state: facts.deniedState };

  let awaitingConfirmation = false;
  if (facts.amounts.balanceCents > 0) {
    try {
      ({ awaitingConfirmation } = await inspectFor(facts));
    } catch (error) {
      console.warn("[invoice-public-payment] checkout lookup failed", error?.message);
      awaitingConfirmation = returnedFromCheckout;
    }
  }
  return buildView(facts, stateFor(facts, awaitingConfirmation));
}

function isReusableSession(session, facts) {
  const { balanceCents } = facts.amounts;
  const { accountId } = facts.cardPayments;
  const expectedFee = isStripeConnectEnabled()
    ? computePlatformFeeCents(balanceCents)
    : 0;
  return (
    Boolean(session.url) &&
    session.metadata?.source === PUBLIC_CHECKOUT_SOURCE &&
    Number(session.amount_total) === balanceCents &&
    String(session.metadata?.stripeConnectAccountId || "") === accountId &&
    Number(session.metadata?.applicationFeeCents || 0) === expectedFee &&
    Number(session.expires_at || 0) * 1000 > Date.now() + MIN_REUSE_MS
  );
}

/**
 * Keep the oldest matching session and close every other one, so a client never
 * has two payable pages for one balance. Two requests racing each other pick the
 * same survivor.
 */
async function settleOpenSessions(facts) {
  const { awaitingConfirmation, open } = await inspectFor(facts);
  const keep = awaitingConfirmation
    ? null
    : open.find((session) => isReusableSession(session, facts)) || null;

  const results = await Promise.all(
    open
      .filter((session) => session !== keep)
      .map((session) => expireCheckoutSession(session.id)),
  );
  if (!awaitingConfirmation && !results.includes("complete")) {
    return { awaitingConfirmation: false, keep };
  }

  // A payment just went through, so the amount on the kept session is out of date.
  if (keep) await expireCheckoutSession(keep.id);
  return { awaitingConfirmation: true, keep: null };
}

/**
 * @returns {Promise<{ checkoutUrl: string } | { view: object }>} a view when the
 *   invoice cannot be paid right now
 */
export async function startPublicInvoicePayment({ request, token }) {
  const facts = await loadByToken(token);
  if (facts.deniedState) return { view: { state: facts.deniedState } };

  const initialState = stateFor(facts);
  if (!isPayableState(initialState)) {
    return { view: await buildView(facts, initialState) };
  }

  const before = await settleOpenSessions(facts);
  if (before.awaitingConfirmation) {
    return { view: await buildView(facts, INVOICE_PAY_STATE.CONFIRMING) };
  }
  if (before.keep) return { checkoutUrl: before.keep.url };

  const payPath = `/pay/${token}`;
  const checkout = await createStripeCheckoutSessionForInvoice({
    request,
    invoice: facts.invoice,
    amount: facts.amounts.balanceDue,
    source: PUBLIC_CHECKOUT_SOURCE,
    successUrl: `${payPath}?returned=1`,
    cancelUrl: payPath,
    includeClientDetails: false,
    expiresInMinutes: CHECKOUT_SESSION_MINUTES,
  });

  if (checkout.response) {
    // A payment or payout change landed between our read and this call.
    const latest = await loadByToken(token);
    if (latest.deniedState) return { view: { state: latest.deniedState } };
    const latestState = stateFor(latest);
    if (isPayableState(latestState)) {
      throw new Error(`Checkout refused: ${checkout.reason || "unknown"}`);
    }
    return { view: await buildView(latest, latestState) };
  }

  const after = await settleOpenSessions(facts);
  if (after.awaitingConfirmation) {
    return { view: await buildView(facts, INVOICE_PAY_STATE.CONFIRMING) };
  }
  const checkoutUrl = after.keep?.url || checkout.checkoutUrl;
  if (!checkoutUrl) throw new Error("Stripe did not return a checkout URL");
  return { checkoutUrl };
}

/**
 * Durable link for contractor-side senders (email, text, share, PDF).
 * `url` is empty when a client opening it could not pay; `state` says why.
 */
export async function resolveInvoicePayLink({ request, invoice }) {
  const facts = await loadPaymentFacts(invoice);
  const state = stateFor(facts);
  return {
    state,
    url: isPayableState(state)
      ? buildInvoicePayLink(invoice.id, getRequestOrigin(request))
      : "",
  };
}
