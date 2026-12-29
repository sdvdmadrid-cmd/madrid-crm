import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { loadEnvLocal } from "../../scripts/load-env-local.mjs";
import { computeInvoicePaymentState } from "../../src/lib/invoice-payments.js";

loadEnvLocal(process.cwd());

const TENANT_ID = String(process.env.FIELD_BASE_INVOICE_TENANT_ID || "").trim();

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

test("configured company has clients and a company profile", async (t) => {
  const supabase = getSupabase();
  if (!supabase || !TENANT_ID) {
    t.skip("Set FIELD_BASE_INVOICE_TENANT_ID to run this check");
    return;
  }

  const { count } = await supabase
    .from("clients")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", TENANT_ID);

  assert.ok((count || 0) >= 50, `expected ~61 clients, got ${count}`);

  const { data: company } = await supabase
    .from("company_profiles")
    .select("company_name")
    .eq("tenant_id", TENANT_ID)
    .maybeSingle();

  assert.ok(String(company?.company_name || "").trim());
});

test("invoice rows compute a balance for the configured company", async (t) => {
  const supabase = getSupabase();
  if (!supabase || !TENANT_ID) {
    t.skip("Set FIELD_BASE_INVOICE_TENANT_ID to run this check");
    return;
  }

  const { data: rows } = await supabase
    .from("invoices")
    .select("amount, balance_due, status, total_cents")
    .eq("tenant_id", TENANT_ID)
    .limit(5);

  assert.ok(rows?.length, "expected at least one invoice");

  for (const row of rows) {
    const state = computeInvoicePaymentState({
      amount: row.amount,
      balance_due: row.balance_due,
      status: row.status,
      total_cents: row.total_cents,
    });
    assert.ok(Number.isFinite(state.balanceDue));
    assert.ok(["Sent", "Partial", "Paid"].includes(state.status));
  }
});
