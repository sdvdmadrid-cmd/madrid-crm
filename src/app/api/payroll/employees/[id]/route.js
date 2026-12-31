import { PAYROLL_TABLES } from "@/lib/payroll-constants";
import {
  canUsePayrollEncryption,
  encryptDirectDeposit,
  encryptSsn,
} from "@/lib/payroll-pii";
import {
  buildEmployeeUpdateRow,
  serializePayrollEmployee,
} from "@/lib/payroll-serializer";
import {
  countEmployeePayrollHistory,
  deletePayrollEmployeePermanently,
  listEmployeePayrollHistory,
} from "@/lib/payroll-service";
import { setPayrollWorkerLoginEnabled } from "@/lib/payroll-employee-auth.js";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { scopeByTenant } from "@/lib/tenant-scope";
import {
  canDelete,
  canManageSensitive,
  canRead,
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

function json(data, status = 200) {
  return Response.json(data, { status });
}

export async function GET(request, { params }) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role  } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canRead(role)) return forbiddenResponse();

    const { id } = await params;
    const url = new URL(request.url);
    const includeHistory = url.searchParams.get("history") === "1";

    const { data, error } = await scopeByTenant(
      supabaseAdmin
        .from(PAYROLL_TABLES.EMPLOYEES)
        .select("*")
        .eq("id", id)
        .maybeSingle(),
      { tenantDbId, role },
    );

    if (error) throw new Error(error.message);
    if (!data) return json({ success: false, error: "Employee not found" }, 404);

    const payload = serializePayrollEmployee(data);
    payload.payrollHistoryCount = await countEmployeePayrollHistory({
      tenantDbId,
      role,
      employeeId: id,
    });
    if (includeHistory) {
      payload.payrollHistory = await listEmployeePayrollHistory({
        tenantDbId,
        role,
        employeeId: id,
      });
    }

    return json({ success: true, data: payload });
  } catch (error) {
    console.error("[api/payroll/employees/:id][GET]", error);
    return json({ success: false, error: error.message }, 500);
  }
}

export async function PATCH(request, { params }) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const { id } = await params;
    const body = await request.json();
    const row = buildEmployeeUpdateRow(body);

    if (body.ssn && canManageSensitive(role)) {
      if (!canUsePayrollEncryption()) {
        return json(
          { success: false, error: "ENCRYPTION_KEY is not configured." },
          503,
        );
      }
      const ssn = encryptSsn(body.ssn);
      row.ssn_encrypted = ssn.encrypted;
      row.ssn_last4 = ssn.last4;
    }

    if (body.directDeposit && canManageSensitive(role)) {
      if (!canUsePayrollEncryption()) {
        return json(
          { success: false, error: "ENCRYPTION_KEY is not configured." },
          503,
        );
      }
      const dd = encryptDirectDeposit(body.directDeposit);
      row.direct_deposit_encrypted = dd.encrypted;
      row.direct_deposit_last4 = dd.last4;
    }

    const { data, error } = await scopeByTenant(
      supabaseAdmin
        .from(PAYROLL_TABLES.EMPLOYEES)
        .update(row)
        .eq("id", id)
        .select("*")
        .maybeSingle(),
      { tenantDbId, role },
    );

    if (error) throw new Error(error.message);
    if (!data) return json({ success: false, error: "Employee not found" }, 404);

    if (row.status !== undefined && data.user_id) {
      // The clock also checks for an active record, so access stops even if this fails.
      await setPayrollWorkerLoginEnabled({
        tenantDbId: data.tenant_id,
        userId: data.user_id,
        enabled: data.status === "active",
      }).catch((loginError) => {
        console.error("[api/payroll/employees/:id][PATCH] login update failed", loginError?.message);
      });
    }

    return json({ success: true, data: serializePayrollEmployee(data) });
  } catch (error) {
    console.error("[api/payroll/employees/:id][PATCH]", error);
    return json({ success: false, error: error.message }, 500);
  }
}

export async function DELETE(request, { params }) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role  } = context;
        if (!authenticated) return unauthenticatedResponse();
    if (!canDelete(role)) return forbiddenResponse();

    const { id } = await params;
    const result = await deletePayrollEmployeePermanently({
      tenantDbId,
      role,
      employeeId: id,
    });

    return json({ success: true, data: result });
  } catch (error) {
    console.error("[api/payroll/employees/:id][DELETE]", error);
    const status = Number(error?.statusCode) || 500;
    return json(
      { success: false, error: error?.message || "Unable to delete employee" },
      status,
    );
  }
}
