import "server-only";

import { serializeInvoiceRow } from "@/lib/invoice-payments";
import { hydrateInvoiceDocsParty } from "@/lib/invoice-party";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { logSupabaseError } from "@/lib/supabase-db";
import { scopeByTenant } from "@/lib/tenant-scope";
import { applyListSearchOr } from "@/lib/list-search-server";

const INVOICES = "invoices";

/** Lean list projection — omit heavy items JSON; payments kept for status math. */
export const INVOICES_LIST_SELECT_COLUMNS = [
  "id",
  "tenant_id",
  "user_id",
  "invoice_number",
  "invoice_title",
  "quote_id",
  "quote_number",
  "job_id",
  "client_id",
  "client_name",
  "client_email",
  "client_phone",
  "client_address",
  "property_address",
  "amount",
  "subtotal_cents",
  "tax_cents",
  "total_cents",
  "due_date",
  "notes",
  "internal_notes",
  "preferred_payment_method",
  "payments",
  "paid_amount",
  "balance_due",
  "status",
  "created_at",
  "updated_at",
].join(",");

export const INVOICES_UI_PAGE_SIZE = 50;

export { serializeInvoiceRow };

export async function listInvoicesForTenant(
  { tenantDbId, role, page = 1, limit = INVOICES_UI_PAGE_SIZE, search = "" } = {},
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(
    100,
    Math.max(1, Number(limit) || INVOICES_UI_PAGE_SIZE),
  );
  const from = (safePage - 1) * safeLimit;
  const to = from + safeLimit - 1;

  let query = scopeByTenant(
    supabaseAdmin
      .from(INVOICES)
      .select(INVOICES_LIST_SELECT_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false }),
    { tenantDbId, role },
  );

  query = applyListSearchOr(
    query,
    ["client_name", "invoice_number", "invoice_title", "status"],
    search,
  );

  query = query.range(from, to);

  const { data, error, count } = await query;
  if (error) {
    logSupabaseError("[invoices-list-server] Supabase query error", error, {
      tenantDbId,
      role,
    });
    throw new Error(error.message);
  }

  const hydrated = await hydrateInvoiceDocsParty(
    supabaseAdmin,
    tenantDbId,
    data || [],
  );
  const docs = hydrated.map(serializeInvoiceRow);
  const total = Number(count || 0);

  return {
    data: docs,
    total,
    page: safePage,
    limit: safeLimit,
    pages: safeLimit > 0 ? Math.max(1, Math.ceil(total / safeLimit)) : 1,
  };
}
