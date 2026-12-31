import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";

const MAX_WRITE_ATTEMPTS = 6;

export const paymentsTable = () => supabaseAdmin.schema("public").from("payments");

export const metadataOf = (row) =>
  row?.metadata && typeof row.metadata === "object" ? row.metadata : {};

export async function selectOne(query) {
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
}

export async function readPayment(paymentId) {
  return selectOne(paymentsTable().select("*").eq("id", paymentId));
}

/**
 * Write only if nobody changed the row since it was read.
 * @returns {Promise<object | null>} null when the caller has to read again
 */
async function writePaymentMetadata(row, metadata) {
  // Always later than the version we read, also when the clock has not moved on.
  const previous = Date.parse(row.updated_at || "") || 0;
  const updatedAt = new Date(Math.max(Date.now(), previous + 1)).toISOString();
  const { data, error } = await paymentsTable()
    .update({ metadata, updated_at: updatedAt })
    .eq("id", row.id)
    .eq("updated_at", row.updated_at)
    .select("id");
  if (error) throw new Error(error.message);
  return (data || []).length > 0
    ? { ...row, metadata, updated_at: updatedAt }
    : null;
}

/**
 * Change payment metadata safely next to webhooks and other requests.
 * `change(row)` returns the new metadata, or null to leave the row alone.
 */
export async function updatePaymentMetadata(paymentId, change) {
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
    const row = await readPayment(paymentId);
    if (!row) return null;
    const metadata = await change(row);
    if (!metadata) return row;
    const written = await writePaymentMetadata(row, metadata);
    if (written) return written;
  }
  throw new Error("Payment record kept changing; try again");
}
