import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { billPayDisabledResponse } from "@/lib/bill-pay-disabled";
import {
  BILL_PAYMENT_REMITTANCE_QUEUE_TABLE,
  BILL_PAYMENT_TRANSACTION_TABLE,
  BILL_PLATFORM_FEE_TABLE,
  BILL_PROVIDER_TABLE,
} from "@/lib/bill-payments";
import { verifySessionToken } from "@/lib/auth";
import { enforceSameOriginForMutation } from "@/lib/request-security";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { readCookieStoreSession } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";


function normalizeRole(session) {
  return String(session?.role || "").toLowerCase();
}

async function requireSuperAdminSession() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);
  if (!session || normalizeRole(session) !== "super_admin") {
    return null;
  }
  return session;
}

function resolveChargeMonth(now = new Date()) {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function countRows(table, filters = []) {
  let query = supabaseAdmin.from(table).select("id", { count: "exact", head: true });
  for (const filter of filters) {
    if (!filter) continue;
    if (filter.op === "eq") query = query.eq(filter.key, filter.value);
    if (filter.op === "in") query = query.in(filter.key, filter.value);
  }
  const { count } = await query;
  return Number(count || 0);
}

export async function GET() {
  const session = await requireSuperAdminSession();
  if (!session) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
  }

  try {
    const currentMonth = resolveChargeMonth();

    const [
      pendingQueueCount,
      failedQueueCount,
      processingTxCount,
      paidTxCount,
      failedTxCount,
      platformFeeFailedCount,
      providerCount,
      { data: recentQueue },
      { data: recentTransactions },
      { data: recentPlatformFees },
    ] = await Promise.all([
      countRows(BILL_PAYMENT_REMITTANCE_QUEUE_TABLE, [{ op: "eq", key: "status", value: "pending_submission" }]),
      countRows(BILL_PAYMENT_REMITTANCE_QUEUE_TABLE, [{ op: "eq", key: "status", value: "failed" }]),
      countRows(BILL_PAYMENT_TRANSACTION_TABLE, [{ op: "eq", key: "status", value: "processing" }]),
      countRows(BILL_PAYMENT_TRANSACTION_TABLE, [{ op: "eq", key: "status", value: "paid" }]),
      countRows(BILL_PAYMENT_TRANSACTION_TABLE, [{ op: "eq", key: "status", value: "failed" }]),
      countRows(BILL_PLATFORM_FEE_TABLE, [
        { op: "eq", key: "charge_month", value: currentMonth },
        { op: "eq", key: "status", value: "failed" },
      ]),
      countRows(BILL_PROVIDER_TABLE),
      supabaseAdmin
        .from(BILL_PAYMENT_REMITTANCE_QUEUE_TABLE)
        .select("id, tenant_id, bill_id, transaction_id, provider_name, status, attempts, next_attempt_at, remittance_reference, updated_at")
        .order("updated_at", { ascending: false })
        .limit(40),
      supabaseAdmin
        .from(BILL_PAYMENT_TRANSACTION_TABLE)
        .select("id, tenant_id, bill_id, provider_name, amount, currency, status, source, created_at, processed_at, metadata")
        .order("created_at", { ascending: false })
        .limit(40),
      supabaseAdmin
        .from(BILL_PLATFORM_FEE_TABLE)
        .select("id, tenant_id, user_id, charge_month, amount, status, failure_reason, updated_at")
        .order("updated_at", { ascending: false })
        .limit(20),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        kpis: {
          pendingQueueCount,
          failedQueueCount,
          processingTxCount,
          paidTxCount,
          failedTxCount,
          platformFeeFailedCount,
          providerCount,
          currentMonth,
        },
        recentQueue: recentQueue || [],
        recentTransactions: recentTransactions || [],
        recentPlatformFees: recentPlatformFees || [],
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error?.message || "Unable to load operations data" },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  const csrfResponse = enforceSameOriginForMutation(request);
  if (csrfResponse) return csrfResponse;
  const session = await requireSuperAdminSession();
  if (!session) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
  }

  // Align with tenant bill-pay retirement: no remittance/autopay/platform-fee charges.
  return billPayDisabledResponse();
}
