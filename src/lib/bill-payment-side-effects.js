import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  createNotification,
  maybeCreateNextRecurringBill,
} from "@/lib/bill-payments";
import { logSupabaseError } from "@/lib/supabase-db";

function rpcStatus(data) {
  if (!data) return "error";
  if (typeof data === "object" && !Array.isArray(data) && data.status) {
    return String(data.status);
  }
  return "error";
}

function newHolderKey() {
  return `sfx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueBillPaymentSideEffects({
  transactionId,
  tenantId,
  nextStatus,
  payload = {},
} = {}) {
  const { data, error } = await supabaseAdmin.rpc("enqueue_bill_payment_side_effects", {
    p_transaction_id: transactionId,
    p_tenant_id: tenantId,
    p_next_status: String(nextStatus || ""),
    p_payload: payload && typeof payload === "object" ? payload : {},
  });
  if (error) {
    logSupabaseError("[bill-payment-side-effects] enqueue failed", error, {
      transactionId,
      tenantId,
      nextStatus,
    });
    return { status: "error", reason: error.message };
  }
  return { status: rpcStatus(data), raw: data };
}

async function claimEffect(effectId, holderKey) {
  const { data, error } = await supabaseAdmin.rpc("claim_bill_payment_side_effect", {
    p_effect_id: effectId,
    p_holder_key: holderKey,
    p_lease_seconds: 120,
  });
  if (error) return { status: "error", reason: error.message };
  return { status: rpcStatus(data), raw: data, holderKey };
}

async function completeEffect(effectId, holderKey) {
  const { data, error } = await supabaseAdmin.rpc("complete_bill_payment_side_effect", {
    p_effect_id: effectId,
    p_holder_key: holderKey,
  });
  if (error) return { status: "error", reason: error.message };
  return { status: rpcStatus(data), raw: data };
}

async function failEffect(effectId, holderKey, message) {
  const { data, error } = await supabaseAdmin.rpc("fail_bill_payment_side_effect", {
    p_effect_id: effectId,
    p_holder_key: holderKey,
    p_error: String(message || "").slice(0, 500),
  });
  if (error) return { status: "error", reason: error.message };
  return { status: rpcStatus(data), raw: data };
}

export async function listRecoverableBillPaymentSideEffects(limit = 25, maxAttempts = 25) {
  const { data, error } = await supabaseAdmin.rpc(
    "list_recoverable_bill_payment_side_effects",
    {
      p_limit: Math.min(Math.max(Number(limit) || 25, 1), 100),
      p_max_attempts: Math.min(Math.max(Number(maxAttempts) || 25, 1), 100),
    },
  );
  if (error) {
    return { status: "error", items: [], reason: error.message };
  }
  const payload = data && typeof data === "object" ? data : {};
  return {
    status: String(payload.status || "ok"),
    items: Array.isArray(payload.items) ? payload.items : [],
    count: Number(payload.count || 0),
  };
}

async function runOneSideEffect(claimed) {
  const effectType = String(claimed.raw?.effect_type || "");
  const payload = claimed.raw?.payload && typeof claimed.raw.payload === "object"
    ? claimed.raw.payload
    : {};
  const tenantId = String(claimed.raw?.tenant_id || payload.tenantId || "");
  const transactionId = String(claimed.raw?.transaction_id || payload.transactionId || "");
  const nextStatus = String(payload.next_status || payload.nextStatus || "");

  if (effectType === "notification") {
    const type =
      nextStatus === "paid"
        ? "bill_payment_success"
        : nextStatus === "failed"
          ? "bill_payment_failed"
          : "bill_payment_processing";
    await createNotification({
      tenantId,
      userId: payload.userId || null,
      type,
      title: String(payload.title || type),
      message: String(payload.message || type),
      metadata: {
        billId: payload.billId || null,
        transactionId,
        stripePaymentIntentId: payload.stripePaymentIntentId || null,
        fundingStatus: payload.fundingStatus || null,
        remittanceStatus: payload.remittanceStatus || null,
      },
    });
    return;
  }

  if (effectType === "recurring_bill") {
    if (!payload.bill || typeof payload.bill !== "object") {
      throw new Error("missing_bill_payload_for_recurring");
    }
    await maybeCreateNextRecurringBill({
      context: {
        tenantDbId: tenantId,
        userId: payload.userId || payload.bill.user_id || null,
      },
      bill: payload.bill,
    });
    return;
  }

  throw new Error(`unknown_effect_type:${effectType}`);
}

/**
 * Claim and execute pending side effects. Network/DB notification inserts happen
 * here — never inside the financial apply transaction.
 */
export async function processBillPaymentSideEffectsForTransaction(transactionId, options = {}) {
  const listed = await listRecoverableBillPaymentSideEffects(
    options.limit || 25,
    options.maxAttempts || 25,
  );
  const targets = (listed.items || []).filter(
    (row) => String(row.transaction_id) === String(transactionId),
  );
  const results = [];

  for (const row of targets) {
    const holderKey = newHolderKey();
    const claim = await claimEffect(row.id, holderKey);
    if (claim.status === "already_completed") {
      results.push({ id: row.id, status: "already_completed" });
      continue;
    }
    if (claim.status === "busy") {
      results.push({ id: row.id, status: "busy" });
      continue;
    }
    if (claim.status !== "claimed") {
      results.push({ id: row.id, status: claim.status, reason: claim.reason });
      continue;
    }

    try {
      await runOneSideEffect(claim);
      await completeEffect(row.id, holderKey);
      results.push({ id: row.id, status: "completed", effectType: row.effect_type });
    } catch (error) {
      await failEffect(
        row.id,
        holderKey,
        error instanceof Error ? error.message : "side_effect_failed",
      );
      results.push({
        id: row.id,
        status: "failed",
        reason: error instanceof Error ? error.message : "side_effect_failed",
      });
    }
  }

  return { success: true, results };
}

export async function recoverPendingBillPaymentSideEffects(options = {}) {
  const listed = await listRecoverableBillPaymentSideEffects(
    options.limit || 25,
    options.maxAttempts || 25,
  );
  if (listed.status !== "ok") {
    return { success: false, status: listed.status, reason: listed.reason, results: [] };
  }

  const results = [];
  for (const row of listed.items) {
    const holderKey = newHolderKey();
    const claim = await claimEffect(row.id, holderKey);
    if (claim.status !== "claimed") {
      results.push({ id: row.id, status: claim.status });
      continue;
    }
    try {
      await runOneSideEffect({ raw: { ...row, ...claim.raw } });
      await completeEffect(row.id, holderKey);
      results.push({ id: row.id, status: "completed", effectType: row.effect_type });
    } catch (error) {
      await failEffect(
        row.id,
        holderKey,
        error instanceof Error ? error.message : "side_effect_failed",
      );
      results.push({
        id: row.id,
        status: "failed",
        reason: error instanceof Error ? error.message : "side_effect_failed",
      });
    }
  }

  return { success: true, scanned: listed.items.length, results };
}
