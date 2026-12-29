import { getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse, unauthenticatedResponse } from "@/lib/tenant";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { PAYROLL_TABLES } from "@/lib/payroll-constants.js";
import { serializePayrollEmployee } from "@/lib/payroll-serializer.js";
import { listEmployeePayrollHistory } from "@/lib/payroll-service.js";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { encryptDirectDeposit } from "@/lib/payroll-pii.js";

export const dynamic = "force-dynamic";

async function getLinkedEmployee(tenantDbId, userId) {
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data;
}

export async function GET(request) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, userId  } = context;
        if (!authenticated) return unauthenticatedResponse();

    const employee = await getLinkedEmployee(tenantDbId, userId);
    if (!employee) {
      return Response.json(
        { success: false, error: "No employee profile linked to your account." },
        { status: 404 },
      );
    }

    const history = await listEmployeePayrollHistory({
      tenantDbId,
      role: "viewer",
      employeeId: employee.id,
    });

    return Response.json({
      success: true,
      data: {
        profile: serializePayrollEmployee(employee),
        payStubs: history,
        ptoBalanceHours: Number(employee.pto_balance_hours || 0),
        sickBalanceHours: Number(employee.sick_balance_hours || 0),
      },
    });
  } catch (error) {
    console.error("[api/portal/payroll][GET]", error);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, userId  } = context;
        if (!authenticated) return unauthenticatedResponse();

    const employee = await getLinkedEmployee(tenantDbId, userId);
    if (!employee) {
      return Response.json({ success: false, error: "Employee profile not found." }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    // Self-service allowlist only — never status, pay rates, tax form, balances, or hire/term.
    const row = {
      first_name: body.firstName != null ? String(body.firstName).trim() : undefined,
      last_name: body.lastName != null ? String(body.lastName).trim() : undefined,
      email: body.email != null ? String(body.email).trim().toLowerCase() : undefined,
      phone: body.phone != null ? String(body.phone).trim() : undefined,
      address_street:
        body.addressStreet != null ? String(body.addressStreet).trim() : undefined,
      address_city: body.addressCity != null ? String(body.addressCity).trim() : undefined,
      address_state:
        body.addressState != null
          ? String(body.addressState).trim().toUpperCase()
          : undefined,
      address_zip: body.addressZip != null ? String(body.addressZip).trim() : undefined,
      filing_status:
        body.filingStatus != null
          ? String(body.filingStatus).trim().toLowerCase()
          : undefined,
      w4_extra_withholding:
        body.w4ExtraWithholding != null ? Number(body.w4ExtraWithholding) : undefined,
      w4_data:
        body.w4Data && typeof body.w4Data === "object" ? body.w4Data : undefined,
      state_withholding_extra:
        body.stateWithholdingExtra != null
          ? Number(body.stateWithholdingExtra)
          : undefined,
      state_withholding_data:
        body.stateWithholdingData && typeof body.stateWithholdingData === "object"
          ? body.stateWithholdingData
          : undefined,
      date_of_birth: body.dateOfBirth != null ? body.dateOfBirth : undefined,
      updated_at: new Date().toISOString(),
    };
    for (const key of Object.keys(row)) {
      if (row[key] === undefined || (typeof row[key] === "number" && !Number.isFinite(row[key]))) {
        delete row[key];
      }
    }

    if (body.directDeposit) {
      const dd = encryptDirectDeposit(body.directDeposit);
      row.direct_deposit_encrypted = dd.encrypted;
      row.direct_deposit_last4 = dd.last4;
    }

    const { data, error } = await supabaseAdmin
      .from(PAYROLL_TABLES.EMPLOYEES)
      .update(row)
      .eq("id", employee.id)
      .eq("tenant_id", tenantDbId)
      .eq("user_id", userId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);

    return Response.json({ success: true, data: serializePayrollEmployee(data) });
  } catch (error) {
    console.error("[api/portal/payroll][PATCH]", error);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}
