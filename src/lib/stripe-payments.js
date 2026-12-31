import "server-only";
import fs from "node:fs";
import path from "node:path";
import Stripe from "stripe";
import { isCancelledInvoice } from "@/lib/invoice-pay-state";
import {
  computeInvoicePaymentState,
  normalizeMoney,
  sanitizePaymentEntry,
  serializeInvoiceRow,
  validatePaymentInput,
} from "@/lib/invoice-payments";
import { returnFieldsForPaymentRow } from "@/lib/invoice-payment-returns";
import { buildInvoicePayLink } from "@/lib/invoice-public-access";
import {
  computePlatformFeeCents,
  getConnectStatusForTenant,
  CONNECT_PAYOUT_REQUIRED_CODE,
  isStripeConnectEnabled,
} from "@/lib/stripe-connect";
import { isComplimentaryTenant } from "@/lib/complimentary-access";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getRequestOrigin } from "@/lib/supabase-auth";
import { logSupabaseError } from "@/lib/supabase-db";
import {
  canManageSensitive,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  unauthenticatedResponse,
} from "@/lib/tenant";
import { requireTenantIdForInsert } from "@/lib/tenant-row-guard";
import {
  collectStripeWebhookSecrets,
  verifyStripeWebhookPayload as verifyStripeWebhookPayloadCore,
} from "@/lib/stripe-webhook-verify";

const CLIENTS = "clients";
const INVOICES = "invoices";
const JOBS = "jobs";
const PAYMENTS = "payments";
const PUBLIC_BILLING_NAME = String(process.env.PUBLIC_BILLING_NAME || "FieldBase").trim();

function paymentTenantIdFromInvoice(invoice, contextLabel) {
  return requireTenantIdForInsert(invoice?.tenant_id, contextLabel);
}

function getStatementDescriptorSuffix() {
  return PUBLIC_BILLING_NAME.replace(/[^A-Za-z0-9 .*-]/g, "").slice(0, 22) || "FieldBase";
}

let cachedLocalEnv = null;

function getEnvFileCandidates() {
  const candidates = [];
  const visited = new Set();
  let currentDir = path.resolve(/* turbopackIgnore: true */ process.cwd());

  while (currentDir && !visited.has(currentDir)) {
    visited.add(currentDir);
    candidates.push(path.join(currentDir, ".env"));
    candidates.push(path.join(currentDir, ".env.local"));

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  return candidates;
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isSuperAdmin(role) {
  return (
    String(role || "")
      .trim()
      .toLowerCase() === "super_admin"
  );
}

function buildResourceError(message, status = 409, code) {
  const normalizedMessage =
    String(message || "") === "Missing STRIPE_SECRET_KEY"
      ? "Online payments are not configured"
      : message;
  const payload = { success: false, error: normalizedMessage };
  if (code) {
    payload.code = String(code);
  }
  return jsonResponse(payload, status);
}

function loadLocalEnvMap() {
  if (cachedLocalEnv) {
    return cachedLocalEnv;
  }

  const values = {};

  for (const envFilePath of getEnvFileCandidates()) {
    if (!fs.existsSync(envFilePath)) {
      continue;
    }

    const content = fs.readFileSync(envFilePath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(line)) {
        continue;
      }

      const separatorIndex = line.indexOf("=");
      const key = line.slice(0, separatorIndex).trim();
      const rawValue = line.slice(separatorIndex + 1).trim();
      values[key] = rawValue;
    }
  }

  cachedLocalEnv = values;
  return values;
}

function getServerEnvValue(key) {
  const directValue = String(process.env[key] || "").trim();
  if (directValue) {
    return directValue;
  }

  // Never read .env files for secrets in production — vercel env pull can
  // leave empty placeholders locally and must not override deployed env.
  if (process.env.NODE_ENV === "production" || process.env.VERCEL === "1") {
    return "";
  }

  return String(loadLocalEnvMap()[key] || "").trim();
}

export function getStripeSecretKey() {
  return getServerEnvValue("STRIPE_SECRET_KEY");
}

export function publicStripeErrorMessage(error, fallback = "Stripe request failed") {
  const message = String(error?.message || "");
  if (/invalid api key/i.test(message) || /\b[sr]k_(live|test)_/i.test(message)) {
    return "Stripe rejected the secret key. In the Stripe dashboard, open Developers → API keys and replace STRIPE_SECRET_KEY with the full secret key.";
  }
  return fallback;
}

export function getStripeWebhookSecrets() {
  const env = {
    STRIPE_WEBHOOK_SECRET: getServerEnvValue("STRIPE_WEBHOOK_SECRET"),
    STRIPE_WEBHOOK_SECRET_PREVIOUS: getServerEnvValue("STRIPE_WEBHOOK_SECRET_PREVIOUS"),
    STRIPE_WEBHOOK_SECRETS: getServerEnvValue("STRIPE_WEBHOOK_SECRETS"),
  };
  return collectStripeWebhookSecrets(env);
}

export function getStripeWebhookSecret() {
  return getStripeWebhookSecrets()[0] || "";
}

export function verifyStripeWebhookPayload(stripe, rawBody, signature) {
  return verifyStripeWebhookPayloadCore(
    stripe,
    rawBody,
    signature,
    getStripeWebhookSecrets(),
  );
}

export function getStripeServerClient() {
  const secret = getStripeSecretKey();
  if (!secret) return null;
  return new Stripe(secret);
}

function requireStripeClient() {
  const stripe = getStripeServerClient();
  if (!stripe) {
    throw new Error("Missing STRIPE_SECRET_KEY");
  }
  return stripe;
}

export async function createPaymentIntent(amount, currency, metadata) {
  try {
    const stripe = requireStripeClient();
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency,
      metadata,
      statement_descriptor_suffix: getStatementDescriptorSuffix(),
    });
    return paymentIntent;
  } catch (error) {
    console.error("Error creating payment intent:", error);
    throw error;
  }
}

export async function createSetupIntent(customerId) {
  try {
    const stripe = requireStripeClient();
    const setupIntent = await stripe.setupIntents.create({
      customer: customerId,
    });
    return setupIntent;
  } catch (error) {
    console.error("Error creating setup intent:", error);
    throw error;
  }
}

export async function retrievePaymentMethod(paymentMethodId) {
  try {
    const stripe = requireStripeClient();
    const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
    return paymentMethod;
  } catch (error) {
    console.error("Error retrieving payment method:", error);
    throw error;
  }
}

async function loadInvoiceAccessResources({ invoiceId, tenantDbId, role }) {
  let invoiceQuery = supabaseAdmin
    .from(INVOICES)
    .select("*")
    .eq("id", invoiceId);
  if (!isSuperAdmin(role)) {
    invoiceQuery = invoiceQuery.eq("tenant_id", tenantDbId);
  }

  const { data: invoice, error: invoiceError } =
    await invoiceQuery.maybeSingle();
  if (invoiceError) {
    logSupabaseError("[stripe-payments] invoice query error", invoiceError, {
      invoiceId,
      tenantDbId,
      role,
    });
    throw new Error(invoiceError.message);
  }

  if (!invoice) {
    return { response: buildResourceError("Invoice not found", 404) };
  }

  const [jobResult, clientResult] = await Promise.all([
    invoice.job_id
      ? supabaseAdmin
          .from(JOBS)
          .select("id, tenant_id, client_id, user_id")
          .eq("id", invoice.job_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    invoice.client_id
      ? supabaseAdmin
          .from(CLIENTS)
          .select("id, tenant_id, user_id")
          .eq("id", invoice.client_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (jobResult.error) {
    logSupabaseError("[stripe-payments] job query error", jobResult.error, {
      invoiceId,
      jobId: invoice.job_id,
      tenantDbId,
      role,
    });
    throw new Error(jobResult.error.message);
  }

  if (clientResult.error) {
    logSupabaseError(
      "[stripe-payments] client query error",
      clientResult.error,
      {
        invoiceId,
        clientId: invoice.client_id,
        tenantDbId,
        role,
      },
    );
    throw new Error(clientResult.error.message);
  }

  const job = jobResult.data;
  const client = clientResult.data;
  const expectedTenantId = String(invoice.tenant_id || tenantDbId || "");

  if (invoice.job_id && !job) {
    return {
      response: buildResourceError("Invoice references a missing job", 409),
    };
  }

  if (invoice.client_id && !client) {
    return {
      response: buildResourceError("Invoice references a missing client", 409),
    };
  }

  if (job && String(job.tenant_id || "") !== expectedTenantId) {
    return {
      response: buildResourceError("Job tenant mismatch for invoice", 403),
    };
  }

  if (client && String(client.tenant_id || "") !== expectedTenantId) {
    return {
      response: buildResourceError("Client tenant mismatch for invoice", 403),
    };
  }

  if (
    job &&
    client &&
    job.client_id &&
    invoice.client_id &&
    String(job.client_id) !== String(invoice.client_id)
  ) {
    return {
      response: buildResourceError(
        "Invoice job/client linkage is inconsistent",
        409,
      ),
    };
  }

  return { invoice, job, client };
}

export async function requireInvoicePaymentAccess(request, invoiceId) {
  const context = await getAuthenticatedTenantContext(request);
  if (!context.authenticated) {
    return { response: unauthenticatedResponse() };
  }

  if (!canManageSensitive(context.role)) {
    return { response: forbiddenResponse() };
  }

  const resources = await loadInvoiceAccessResources({
    invoiceId,
    tenantDbId: context.tenantDbId,
    role: context.role,
  });

  if (resources.response) {
    return resources;
  }

  return {
    context,
    invoice: resources.invoice,
    job: resources.job,
    client: resources.client,
  };
}

export async function requireWebhookPaymentResources({
  invoiceId,
  tenantId,
  jobId,
  clientId,
}) {
  const resources = await loadInvoiceAccessResources({
    invoiceId,
    tenantDbId: tenantId,
    role: null,
  });

  if (resources.response) {
    return resources;
  }

  if (jobId && String(resources.invoice.job_id || "") !== String(jobId)) {
    return {
      response: buildResourceError("Webhook job metadata mismatch", 403),
    };
  }

  if (
    clientId &&
    String(resources.invoice.client_id || "") !== String(clientId)
  ) {
    return {
      response: buildResourceError("Webhook client metadata mismatch", 403),
    };
  }

  return resources;
}

export async function listInvoicePayments(invoiceId, tenantId) {
  const query = supabaseAdmin
    .schema("public")
    .from(PAYMENTS)
    .select("*")
    .eq("invoice_id", invoiceId)
    .eq("contractor_id", tenantId)
    .order("created_at", { ascending: true });

  const { data, error } = await query;
  if (error) {
    logSupabaseError("[stripe-payments] payments query error", error, {
      invoiceId,
      tenantId,
    });
    throw new Error(error.message);
  }

  return data || [];
}

function mapCompletedPaymentRowToInvoicePayment(row) {
  const completedAt = row.completed_at || row.updated_at || row.created_at;
  const meta =
    row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const isStripe = String(row.provider || "").toLowerCase() === "stripe";
  return sanitizePaymentEntry({
    amount: row.amount,
    method: meta.method || (isStripe ? "credit_card" : "other"),
    date:
      meta.paymentDate ||
      (completedAt ? String(completedAt).slice(0, 10) : ""),
    reference:
      meta.reference ||
      row.stripe_session_id ||
      row.stripe_payment_intent_id ||
      row.id,
    notes:
      meta.notes ||
      (isStripe ? "Paid via Stripe Checkout" : "Recorded manual payment"),
    ...(isStripe ? returnFieldsForPaymentRow(row) : {}),
  });
}

export function summarizeInvoicePayments(invoice, paymentRows = []) {
  const completedPayments = paymentRows.filter((row) => {
    const status = String(row.status || "").toLowerCase();
    return status === "paid" || status === "completed";
  });
  const payments = completedPayments.map(
    mapCompletedPaymentRowToInvoicePayment,
  );
  const state = computeInvoicePaymentState({
    amount: invoice.amount,
    payments,
  });

  const latestCompleted = [...completedPayments].sort((left, right) => {
    const leftTime = new Date(
      left.completed_at || left.updated_at || left.created_at || 0,
    ).getTime();
    const rightTime = new Date(
      right.completed_at || right.updated_at || right.created_at || 0,
    ).getTime();
    return rightTime - leftTime;
  })[0];

  return {
    ...state,
    stripeLastPaymentSessionId: latestCompleted?.stripe_session_id || "",
    stripeLastPaymentAt:
      latestCompleted?.completed_at || latestCompleted?.updated_at || null,
  };
}

const ledgerVersion = (rows) =>
  rows.map((row) => `${row.id}:${row.status}:${row.updated_at}`).join("|");

/**
 * Two webhooks for one invoice can run at the same time, for example a payment and
 * its refund. Reading the ledger again after writing keeps the slower one from
 * leaving an out-of-date summary behind.
 */
export async function syncInvoicePaymentSummary(invoice) {
  let paymentRows = await listInvoicePayments(invoice.id, invoice.tenant_id);
  for (let attempt = 0; ; attempt += 1) {
    const summary = await writeInvoicePaymentSummary(invoice, paymentRows);
    const latestRows = await listInvoicePayments(invoice.id, invoice.tenant_id);
    if (ledgerVersion(latestRows) === ledgerVersion(paymentRows)) return summary;
    if (attempt >= 4) throw new Error("Invoice payments kept changing");
    paymentRows = latestRows;
  }
}

async function writeInvoicePaymentSummary(invoice, paymentRows) {
  const summary = summarizeInvoicePayments(invoice, paymentRows);
  // Recording money must not reopen an invoice the contractor cancelled.
  if (isCancelledInvoice(invoice)) summary.status = invoice.status;

  const { error } = await supabaseAdmin
    .from(INVOICES)
    .update({
      payments: summary.payments,
      paid_amount: summary.paidAmount,
      balance_due: summary.balanceDue,
      status: summary.status,
      stripe_last_payment_session_id: summary.stripeLastPaymentSessionId,
      stripe_last_payment_at: summary.stripeLastPaymentAt,
      updated_at: new Date().toISOString(),
    })
    .eq("id", invoice.id)
    .eq("tenant_id", invoice.tenant_id);

  if (error) {
    logSupabaseError("[stripe-payments] invoice summary update error", error, {
      invoiceId: invoice.id,
      tenantId: invoice.tenant_id,
    });
    throw new Error(error.message);
  }

  return summary;
}

export async function recordManualInvoicePayment({ access, body }) {
  const validation = validatePaymentInput(body, {
    maxAmount: summarizeInvoicePayments(
      access.invoice,
      await listInvoicePayments(access.invoice.id, access.invoice.tenant_id),
    ).balanceDue,
  });

  if (!validation.valid) {
    return {
      response: buildResourceError(validation.error, 400),
    };
  }

  const payment = validation.payment;
  const paymentId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const completedAt = payment.date
    ? `${payment.date}T12:00:00.000Z`
    : nowIso;
  const paymentTenantId = paymentTenantIdFromInvoice(
    access.invoice,
    "stripe-payments manual payment",
  );

  const { error: insertError } = await supabaseAdmin
    .schema("public")
    .from(PAYMENTS)
    .insert({
      id: paymentId,
      tenant_id: paymentTenantId,
      contractor_id: paymentTenantId,
      user_id: access.context.userId || null,
      invoice_id: access.invoice.id,
      job_id: access.invoice.job_id || null,
      client_id: access.invoice.client_id || null,
      amount: payment.amount,
      currency: "usd",
      provider: "manual",
      status: "paid",
      metadata: {
        source: "manual_registration",
        method: payment.method,
        reference: payment.reference,
        notes: payment.notes,
        paymentDate: payment.date,
        recordedBy: access.context.userId || null,
      },
      completed_at: completedAt,
      created_by: access.context.userId || null,
      created_at: nowIso,
      updated_at: nowIso,
    });

  if (insertError) {
    logSupabaseError("[stripe-payments] manual payment insert error", insertError, {
      invoiceId: access.invoice.id,
      paymentId,
    });
    throw new Error(insertError.message);
  }

  await syncInvoicePaymentSummary(access.invoice);

  const { data: updated, error: fetchError } = await supabaseAdmin
    .from(INVOICES)
    .select("*")
    .eq("id", access.invoice.id)
    .eq("tenant_id", access.invoice.tenant_id)
    .maybeSingle();

  if (fetchError) {
    throw new Error(fetchError.message);
  }

  return { invoice: serializeInvoiceRow(updated || access.invoice) };
}

/**
 * @param {boolean} [options.includeClientDetails] false for public links, which
 *   can be forwarded: the Stripe page then shows no client name or email
 * @param {number|null} [options.expiresInMinutes] Stripe allows 30 minutes to 24
 *   hours; its default is 24 hours
 */
export async function createStripeCheckoutSessionForInvoice({
  request,
  invoice,
  amount,
  source = "invoice_checkout",
  successUrl = null,
  cancelUrl = null,
  userId = null,
  includeClientDetails = true,
  expiresInMinutes = null,
}) {
  const stripe = getStripeServerClient();
  if (!stripe) {
    return {
      response: buildResourceError("Missing STRIPE_SECRET_KEY", 500),
      reason: "stripe_missing",
      errorCode: "stripe_missing",
    };
  }

  if (!invoice?.id || !invoice?.tenant_id) {
    return {
      response: buildResourceError("Invoice is required", 400),
      reason: "missing_invoice",
      errorCode: "missing_invoice",
    };
  }

  const paymentRows = await listInvoicePayments(invoice.id, invoice.tenant_id);
  const paymentState = summarizeInvoicePayments(invoice, paymentRows);
  const explicitAmount = normalizeMoney(amount);
  const payableAmount =
    explicitAmount > 0 ? explicitAmount : paymentState.balanceDue;

  if (!(payableAmount > 0)) {
    return {
      response: buildResourceError(
        "This invoice has no outstanding balance",
        400,
      ),
      reason: "zero_total",
      errorCode: "zero_total",
    };
  }

  if (payableAmount > paymentState.balanceDue) {
    return {
      response: buildResourceError(
        "Requested amount exceeds outstanding balance",
        400,
      ),
      reason: "amount_exceeds_balance",
      errorCode: "amount_exceeds_balance",
    };
  }

  const paymentId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const paymentTenantId = paymentTenantIdFromInvoice(
    invoice,
    "stripe-payments checkout session",
  );

  const { error: insertError } = await supabaseAdmin
    .schema("public")
    .from(PAYMENTS)
    .insert({
      id: paymentId,
      tenant_id: paymentTenantId,
      contractor_id: paymentTenantId,
      user_id: userId || null,
      invoice_id: invoice.id,
      job_id: invoice.job_id || null,
      client_id: invoice.client_id || null,
      amount: payableAmount,
      currency: "usd",
      provider: "stripe",
      status: "pending",
      metadata: {
        source,
        invoiceNumber: String(invoice.invoice_number || ""),
      },
      created_by: userId || null,
      created_at: nowIso,
      updated_at: nowIso,
    });

  if (insertError) {
    logSupabaseError("[stripe-payments] payment insert error", insertError, {
      invoiceId: invoice.id,
      paymentId,
      tenantId: invoice.tenant_id,
      source,
    });
    throw new Error(insertError.message);
  }

  const baseUrl = getRequestOrigin(request);
  if (!baseUrl) {
    await supabaseAdmin.schema("public").from(PAYMENTS).delete().eq("id", paymentId);
    throw new Error(
      "APP_BASE_URL or APP_URL must be configured for Stripe checkout redirects",
    );
  }
  const safeBase = String(baseUrl || "").replace(/\/$/, "");
  const amountCents = Math.round(payableAmount * 100);

  let connectAccountId = "";
  let applicationFeeCents = 0;
  if (isStripeConnectEnabled()) {
    const connect = await getConnectStatusForTenant(invoice.tenant_id);
    if (!connect.onboarded || !connect.accountId) {
      await supabaseAdmin.schema("public").from(PAYMENTS).delete().eq("id", paymentId);
      return {
        response: buildResourceError(
          "Connect your Stripe payout account before accepting card payments online.",
          400,
          CONNECT_PAYOUT_REQUIRED_CODE,
        ),
        reason: "connect_required",
        errorCode: CONNECT_PAYOUT_REQUIRED_CODE,
        code: CONNECT_PAYOUT_REQUIRED_CODE,
      };
    }
    connectAccountId = connect.accountId;
    applicationFeeCents = computePlatformFeeCents(amountCents);
  }

  const resolvedSuccessUrl = successUrl
    ? successUrl.startsWith("http")
      ? successUrl
      : `${safeBase}${successUrl.startsWith("/") ? "" : "/"}${successUrl}`
    : `${safeBase}/invoices?payment=success&invoiceId=${invoice.id}`;
  const resolvedCancelUrl = cancelUrl
    ? cancelUrl.startsWith("http")
      ? cancelUrl
      : `${safeBase}${cancelUrl.startsWith("/") ? "" : "/"}${cancelUrl}`
    : `${safeBase}/invoices?payment=cancel&invoiceId=${invoice.id}`;

  let stripeSessionCreated = false;
  try {
    const payLink = buildInvoicePayLink(invoice.id, safeBase);
    const stripeClient = requireStripeClient();
    const paymentIntentData = {
      statement_descriptor_suffix: getStatementDescriptorSuffix(),
    };

    if (connectAccountId) {
      paymentIntentData.application_fee_amount = applicationFeeCents;
      paymentIntentData.transfer_data = { destination: connectAccountId };
    }

    const session = await stripeClient.checkout.sessions.create(
      {
        mode: "payment",
        payment_method_types: ["card"],
        success_url: resolvedSuccessUrl,
        cancel_url: resolvedCancelUrl,
        payment_intent_data: paymentIntentData,
        ...(expiresInMinutes
          ? { expires_at: Math.floor(Date.now() / 1000) + expiresInMinutes * 60 }
          : {}),
        customer_email: includeClientDetails
          ? String(invoice.client_email || "")
              .trim()
              .toLowerCase() || undefined
          : undefined,
        client_reference_id: paymentId,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: amountCents,
              product_data: {
                name:
                  invoice.invoice_title ||
                  invoice.invoice_number ||
                  "Invoice payment",
                description: includeClientDetails
                  ? `Invoice ${invoice.invoice_number || invoice.id} for ${invoice.client_name || "Client"}`
                  : `Invoice ${invoice.invoice_number || ""}`.trim(),
              },
            },
          },
        ],
        metadata: {
          paymentId,
          tenantId: invoice.tenant_id,
          companyId: invoice.tenant_id,
          contractorId: invoice.tenant_id,
          contractor_id: invoice.tenant_id,
          invoiceId: invoice.id,
          invoice_id: invoice.id,
          estimateId: invoice.estimate_id || "",
          estimate_id: invoice.estimate_id || "",
          jobId: invoice.job_id || "",
          clientId: invoice.client_id || "",
          invoiceNumber: String(invoice.invoice_number || ""),
          paymentAmount: payableAmount.toFixed(2),
          source,
          stripeConnectAccountId: connectAccountId || "",
          applicationFeeCents: String(applicationFeeCents),
        },
      },
      {
        idempotencyKey: paymentId,
      },
    );
    stripeSessionCreated = true;

    const updatePayload = {
      stripe_session_id: session.id,
      checkout_url: session.url || "",
      updated_at: new Date().toISOString(),
    };

    const [{ error: paymentUpdateError }, { error: invoiceUpdateError }] =
      await Promise.all([
        supabaseAdmin
          .schema("public")
          .from(PAYMENTS)
          .update(updatePayload)
          .eq("id", paymentId),
        supabaseAdmin
          .from(INVOICES)
          .update({
            last_checkout_session_id: session.id,
            last_checkout_url: payLink,
            updated_at: new Date().toISOString(),
          })
          .eq("id", invoice.id)
          .eq("tenant_id", invoice.tenant_id),
      ]);

    if (paymentUpdateError) {
      logSupabaseError(
        "[stripe-payments] payment session update error",
        paymentUpdateError,
        {
          name: PUBLIC_BILLING_NAME,
          paymentId,
          tenantId: invoice.tenant_id,
        },
      );
      throw new Error(paymentUpdateError.message);
    }

    if (invoiceUpdateError) {
      logSupabaseError(
        "[stripe-payments] invoice checkout update error",
        invoiceUpdateError,
        {
          invoiceId: invoice.id,
          paymentId,
          tenantId: invoice.tenant_id,
        },
      );
      throw new Error(invoiceUpdateError.message);
    }

    return {
      paymentId,
      payableAmount,
      sessionId: session.id,
      checkoutUrl: session.url || "",
    };
  } catch (error) {
    // Never delete the payment row after Stripe may have created a session.
    // The paymentId is the idempotency key; discarding it risks a second session.
    if (!stripeSessionCreated) {
      await supabaseAdmin
        .schema("public")
        .from(PAYMENTS)
        .delete()
        .eq("id", paymentId);
    } else {
      console.warn(
        "[stripe-payments] checkout session created but local save failed; keeping payment row",
        { paymentId, invoiceId: invoice.id },
      );
    }
    throw error;
  }
}

export async function createStripeCheckoutSessionForAccess({
  request,
  access,
  amount,
  source = "invoice_checkout",
}) {
  return createStripeCheckoutSessionForInvoice({
    request,
    invoice: access.invoice,
    amount,
    source,
    userId: access.context?.userId || null,
  });
}

/**
 * Attach a Plaid-linked bank account to a Stripe customer using a one-time bank account token.
 * Stripe stores this as a reusable customer bank account source that can be charged via PaymentIntents.
 */
export async function attachPlaidBankAccountToStripeCustomer(
  stripeCustomerId,
  processorToken,
) {
  const stripe = getStripeServerClient();
  if (!stripe) throw new Error("Stripe is not configured");

  const bankAccount = await stripe.customers.createSource(stripeCustomerId, {
    source: processorToken,
  });

  if (!bankAccount || bankAccount.object !== "bank_account") {
    throw new Error("Stripe did not return a customer bank account source");
  }

  return bankAccount;
}

/**
 * Get or create a Stripe customer for a tenant
 */
export async function getOrCreateStripeCustomer(tenantId, email, name) {
  const stripe = requireStripeClient();

  // Check if customer already exists in our database
  const { data: existing, error: queryError } = await supabaseAdmin
    .from("bill_payment_customers")
    .select("stripe_customer_id")
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (queryError) {
    throw new Error(`Error querying existing customer: ${queryError.message}`);
  }

  if (existing?.stripe_customer_id) {
    return existing.stripe_customer_id;
  }

  // Create new customer
  const customer = await stripe.customers.create({
    email,
    name,
    metadata: {
      tenant_id: tenantId,
    },
  });

  // Save to our database
  const { error: insertError } = await supabaseAdmin
    .from("bill_payment_customers")
    .insert({
      tenant_id: tenantId,
      stripe_customer_id: customer.id,
    });

  if (insertError) {
    console.error("Error saving Stripe customer:", insertError);
  }

  return customer.id;
}

/**
 * Create a subscription for a tenant
 */
export async function createContractorSubscription({
  tenantId,
  planId,
  email,
  name,
  userId,
  trialDays = 15,
  source = "app",
}) {
  const stripe = requireStripeClient();
  const {
    completeSubscriptionProvision,
    newProvisionHolderKey,
    releaseSubscriptionProvision,
    reserveSubscriptionProvision,
  } = await import("@/lib/subscription-provision");

  const holderKey = newProvisionHolderKey();
  const reservation = await reserveSubscriptionProvision({
    tenantId,
    planId,
    purpose: "create",
    holderKey,
    leaseSeconds: 900,
  });

  if (reservation.status === "already_subscribed") {
    const error = new Error("You already have an active subscription");
    error.code = "SUBSCRIPTION_EXISTS";
    throw error;
  }
  if (reservation.status === "busy") {
    const error = new Error("Subscription provisioning is already in progress");
    error.code = "SUBSCRIPTION_PROVISION_BUSY";
    throw error;
  }
  if (reservation.status !== "reserved") {
    throw new Error(reservation.reason || "Unable to reserve subscription create");
  }

  try {
    const stripeCustomerId = await getOrCreateStripeCustomer(
      tenantId,
      email,
      name,
    );

    const { data: plan, error: planError } = await supabaseAdmin
      .from("subscription_plans")
      .select("*")
      .eq("id", planId)
      .single();

    if (planError || !plan) {
      throw new Error("Subscription plan not found");
    }

    const priceInCents = Math.round(plan.price_monthly * 100);

    const product = await stripe.products.create(
      {
        name: plan.name,
        description: plan.description || undefined,
        metadata: {
          plan_id: planId,
        },
      },
      { idempotencyKey: `${reservation.stripeIdempotencyKey}_product` },
    );

    const hasTrial = Number(trialDays) > 0;

    const subscription = await stripe.subscriptions.create(
      {
        customer: stripeCustomerId,
        items: [
          {
            price_data: {
              currency: "usd",
              product: product.id,
              unit_amount: priceInCents,
              recurring: {
                interval: "month",
                interval_count: 1,
              },
            },
            quantity: 1,
          },
        ],
        ...(hasTrial ? { trial_period_days: Number(trialDays) } : {}),
        metadata: {
          tenant_id: tenantId,
          plan_id: planId,
          user_id: userId || "",
          source: source || "app",
        },
      },
      { idempotencyKey: reservation.stripeIdempotencyKey },
    );

    const trialEndsAt = new Date();
    trialEndsAt.setDate(trialEndsAt.getDate() + trialDays);

    const row = {
      tenant_id: tenantId,
      plan_id: planId,
      stripe_subscription_id: subscription.id,
      stripe_customer_id: stripeCustomerId,
      status: subscription.status === "active" ? "active" : "trialing",
      trial_ends_at: hasTrial ? trialEndsAt.toISOString() : null,
      current_period_start: subscription.current_period_start
        ? new Date(subscription.current_period_start * 1000).toISOString()
        : null,
      current_period_end: subscription.current_period_end
        ? new Date(subscription.current_period_end * 1000).toISOString()
        : null,
      metadata: {
        created_from_api: true,
      },
      updated_at: new Date().toISOString(),
    };

    const { data: dbSubscription, error: dbError } = await supabaseAdmin
      .from("contractor_subscriptions")
      .upsert(row, { onConflict: "tenant_id,plan_id" })
      .select()
      .single();

    if (dbError) {
      throw new Error(`Error saving subscription: ${dbError.message}`);
    }

    await completeSubscriptionProvision({
      tenantId,
      holderKey,
      stripeObjectId: subscription.id,
    });

    return dbSubscription;
  } catch (error) {
    await releaseSubscriptionProvision({
      tenantId,
      holderKey,
      errorMessage: error instanceof Error ? error.message : "create_failed",
    });
    throw error;
  }
}

/**
 * Get current subscription for a tenant.
 * Prefers an active/trialing row so a newer cancelled plan does not hide a granting plan.
 */
export async function getContractorSubscription(tenantId) {
  const { findDisplaySubscription } = await import(
    "@/lib/contractor-subscription-queries"
  );
  const select = `
      id,
      tenant_id,
      plan_id,
      stripe_subscription_id,
      status,
      trial_ends_at,
      current_period_start,
      current_period_end,
      cancelled_at,
      created_at,
      updated_at,
      metadata,
      subscription_plans (
        id,
        name,
        price_monthly,
        features
      )
    `;

  if (isComplimentaryTenant(tenantId)) {
    const { data, error } = await findDisplaySubscription(tenantId, select);

    if (error) {
      throw new Error(`Error fetching subscription: ${error.message}`);
    }

    if (data) {
      return {
        ...data,
        status: "active",
        trial_ends_at: null,
        metadata: { ...(data.metadata || {}), complimentary: true },
      };
    }

    return {
      tenant_id: tenantId,
      status: "active",
      trial_ends_at: null,
      metadata: { complimentary: true },
      subscription_plans: { name: "Complimentary", price_monthly: 0 },
    };
  }

  const { data, error } = await findDisplaySubscription(tenantId, select);

  if (error) {
    throw new Error(`Error fetching subscription: ${error.message}`);
  }

  return data;
}

/**
 * Cancel a subscription
 */
export async function cancelContractorSubscription(subscriptionId) {
  const stripe = requireStripeClient();

  const { data: subscription, error: queryError } = await supabaseAdmin
    .from("contractor_subscriptions")
    .select("stripe_subscription_id")
    .eq("id", subscriptionId)
    .single();

  if (queryError) {
    throw new Error(`Error finding subscription: ${queryError.message}`);
  }

  // Cancel in Stripe
  await stripe.subscriptions.del(subscription.stripe_subscription_id);

  // Update in database
  const { error: updateError } = await supabaseAdmin
    .from("contractor_subscriptions")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", subscriptionId);

  if (updateError) {
    throw new Error(`Error updating subscription: ${updateError.message}`);
  }

  return true;
}

/**
 * Get subscription invoices history
 */
export async function getSubscriptionInvoices(tenantId, limit = 12) {
  const { data, error } = await supabaseAdmin
    .from("subscription_invoices")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Error fetching invoices: ${error.message}`);
  }

  return data || [];
}

/**
 * Create a Stripe Checkout session for FieldBase SaaS subscription (post-trial).
 */
export async function createSubscriptionCheckoutSession({
  tenantId,
  planId,
  email,
  name,
  userId,
  origin,
  trialDays = 0,
  source = "app",
}) {
  const stripe = requireStripeClient();
  const {
    attachSubscriptionProvisionObject,
    newProvisionHolderKey,
    releaseSubscriptionProvision,
    reserveSubscriptionProvision,
  } = await import("@/lib/subscription-provision");

  const holderKey = newProvisionHolderKey();
  const reservation = await reserveSubscriptionProvision({
    tenantId,
    planId,
    purpose: "checkout",
    holderKey,
    leaseSeconds: 1800,
  });

  if (reservation.status === "already_subscribed") {
    const error = new Error("You already have an active subscription.");
    error.code = "SUBSCRIPTION_EXISTS";
    throw error;
  }
  if (reservation.status === "busy") {
    const error = new Error("Subscription checkout is already in progress");
    error.code = "SUBSCRIPTION_PROVISION_BUSY";
    throw error;
  }
  if (reservation.status !== "reserved") {
    throw new Error(reservation.reason || "Unable to reserve subscription checkout");
  }

  try {
    // Reuse an in-flight Stripe session when the same reservation is retried.
    if (reservation.stripeObjectId) {
      try {
        const existing = await stripe.checkout.sessions.retrieve(
          reservation.stripeObjectId,
        );
        if (existing?.url && existing.status !== "expired") {
          await attachSubscriptionProvisionObject({
            tenantId,
            holderKey,
            stripeObjectId: existing.id,
            extendSeconds: 1800,
          });
          return {
            sessionId: existing.id,
            url: existing.url || "",
            customerId: existing.customer || null,
            reused: true,
          };
        }
      } catch {
        // Fall through and create a fresh session with the stable idempotency key.
      }
    }

    const { data: plan, error: planError } = await supabaseAdmin
      .from("subscription_plans")
      .select("*")
      .eq("id", planId)
      .single();

    if (planError || !plan) {
      throw new Error("Subscription plan not found");
    }

    const stripeCustomerId = await getOrCreateStripeCustomer(tenantId, email, name);
    const priceInCents = Math.round(Number(plan.price_monthly || 0) * 100);

    const product = await stripe.products.create(
      {
        name: plan.name,
        description: plan.description || undefined,
        metadata: { plan_id: planId },
      },
      { idempotencyKey: `${reservation.stripeIdempotencyKey}_product` },
    );

    const isExpiredTrialFlow = source === "expired_trial";
    const successUrl = isExpiredTrialFlow
      ? `${origin}/subscribe?checkout=success`
      : `${origin}/subscriptions?checkout=success`;
    const cancelUrl = isExpiredTrialFlow
      ? `${origin}/subscribe?checkout=cancelled`
      : `${origin}/subscriptions?checkout=cancelled`;

    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        customer: stripeCustomerId,
        line_items: [
          {
            price_data: {
              currency: "usd",
              product: product.id,
              unit_amount: priceInCents,
              recurring: { interval: "month", interval_count: 1 },
            },
            quantity: 1,
          },
        ],
        success_url: successUrl,
        cancel_url: cancelUrl,
        allow_promotion_codes: true,
        billing_address_collection: "auto",
        metadata: {
          tenant_id: tenantId,
          plan_id: planId,
          user_id: userId || "",
          source: source || "app",
        },
        subscription_data: {
          ...(Number(trialDays) > 0 ? { trial_period_days: Number(trialDays) } : {}),
          metadata: {
            tenant_id: tenantId,
            plan_id: planId,
            user_id: userId || "",
            source: source || "app",
          },
        },
      },
      { idempotencyKey: reservation.stripeIdempotencyKey },
    );

    // Stay reserved (not completed) so overlapping checkout requests remain busy
    // until the lease expires or a granting subscription appears.
    await attachSubscriptionProvisionObject({
      tenantId,
      holderKey,
      stripeObjectId: session.id,
      extendSeconds: 1800,
    });

    return {
      sessionId: session.id,
      url: session.url || "",
      customerId: stripeCustomerId,
    };
  } catch (error) {
    await releaseSubscriptionProvision({
      tenantId,
      holderKey,
      errorMessage: error instanceof Error ? error.message : "checkout_failed",
    });
    throw error;
  }
}
