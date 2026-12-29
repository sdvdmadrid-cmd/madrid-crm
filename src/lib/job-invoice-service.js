import "server-only";

import {
  formatInvoiceNumber,
  pickMaxInvoiceSequence,
  INVOICE_LOOKUP_LIMIT,
} from "./invoice-number.js";
import { normalizeInvoiceLineItemsForSave } from "./invoice-line-items.js";
import { computeInvoicePaymentState } from "./invoice-payments.js";
import { getJobProjectPl } from "./project-pl.js";
import { roundMoney } from "./payroll-money.js";
import { computeJobInvoiceAmount } from "./project-pl-utils.js";
import { supabaseAdmin } from "./supabase-admin.js";
import { attachFreshPartyFieldsToInvoiceRow } from "./invoice-party.js";

async function nextInvoiceNumber(tenantId) {
  const { data, error } = await supabaseAdmin
    .from("invoices")
    .select("invoice_number, created_at")
    .eq("tenant_id", tenantId)
    .ilike("invoice_number", "INV-%")
    .order("created_at", { ascending: false })
    .limit(INVOICE_LOOKUP_LIMIT);

  if (error) throw new Error(error.message);
  return formatInvoiceNumber(pickMaxInvoiceSequence(data) + 1);
}

/**
 * Create invoice from job P&L.
 * billingType: progress | final | change_order | full
 */
export async function createInvoiceFromJob({
  tenantDbId,
  userId,
  jobId,
  billingType = "full",
  percent = 100,
  changeOrderAmount = 0,
  notes = "",
}) {
  const pl = await getJobProjectPl(tenantDbId, jobId);
  const contractValue =
    Number(pl.estimate?.estimatedRevenue) > 0
      ? Number(pl.estimate.estimatedRevenue)
      : Number(pl.revenue) || 0;
  const alreadyInvoiced = Number(
    pl.invoices?.contractInvoicedTotal ?? pl.invoices?.invoicedTotal,
  ) || 0;
  const amount = computeJobInvoiceAmount({
    billingType,
    percent,
    changeOrderAmount,
    contractValue,
    alreadyInvoiced,
  });
  const progressPercent = Math.min(
    100,
    Math.max(0, Number.isFinite(Number(percent)) ? Number(percent) : 100),
  );

  let titleSuffix = "Invoice";
  if (billingType === "change_order") titleSuffix = "Change Order";
  else if (billingType === "progress") {
    titleSuffix = `Progress (${Math.round(progressPercent)}%)`;
  } else if (billingType === "final") titleSuffix = "Final Billing";

  if (amount <= 0) {
    throw new Error("Invoice amount must be greater than zero.");
  }

  const lineItems = normalizeInvoiceLineItemsForSave([
    {
      description: `${pl.jobTitle} — ${titleSuffix}`,
      quantity: 1,
      unitPrice: amount,
      amount,
    },
  ]);

  const invoiceNumber = await nextInvoiceNumber(tenantDbId);
  const now = new Date().toISOString();
  const amountCents = Math.round(amount * 100);

  const row = await attachFreshPartyFieldsToInvoiceRow(
    supabaseAdmin,
    tenantDbId,
    {
    tenant_id: tenantDbId,
    user_id: userId || null,
    job_id: jobId,
    client_id: pl.clientId || null,
    client_name: pl.clientName || "",
    invoice_number: invoiceNumber,
    invoice_title: `${pl.jobTitle} — ${titleSuffix}`,
    items: lineItems,
    amount: String(amount),
    total_cents: amountCents,
    notes: notes || "",
    internal_notes: `Generated from job P&L (${billingType})`,
    status: "Unpaid",
    due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    created_at: now,
    updated_at: now,
    },
    {
      clientId: pl.clientId,
      clientName: pl.clientName,
    },
  );

  const { data, error } = await supabaseAdmin
    .from("invoices")
    .insert(row)
    .select("*")
    .single();

  if (error) throw new Error(error.message);

  const billedAgainstContract = billingType === "change_order" ? 0 : amount;
  const remaining = roundMoney(
    Math.max(0, contractValue - alreadyInvoiced - billedAgainstContract),
  );
  let jobInvoicedUpdated = false;
  if (remaining <= 0 && contractValue > 0) {
    const { error: jobError } = await supabaseAdmin
      .from("jobs")
      .update({ invoiced: true, updated_at: now })
      .eq("id", jobId)
      .eq("tenant_id", tenantDbId);
    if (jobError) {
      console.error("[job-invoice] failed to mark job invoiced", jobError.message);
    } else {
      jobInvoicedUpdated = true;
    }
  }

  const base = {
    id: data.id,
    invoiceNumber: data.invoice_number,
    amount: String(amount),
    jobId,
    clientName: pl.clientName,
    lineItems,
    status: data.status,
  };

  return {
    invoice: { ...base, ...computeInvoicePaymentState(base) },
    billingType,
    jobTitle: pl.jobTitle,
    contractValue: roundMoney(contractValue),
    alreadyInvoiced,
    jobInvoicedUpdated,
  };
}
