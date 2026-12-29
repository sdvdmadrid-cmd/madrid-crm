import "server-only";

import { getProfileByUserId, upsertProfile } from "@/lib/profiles";
import { generatePayrollWorkerPassword } from "@/lib/payroll-worker-password.js";
import { PAYROLL_TABLES } from "@/lib/payroll-constants.js";
import { findAuthUserByEmail } from "@/lib/supabase-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";

export { generatePayrollWorkerPassword } from "@/lib/payroll-worker-password.js";

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

async function assertEmailAvailableForPayrollEmployee({
  tenantDbId,
  email,
  excludeEmployeeId,
}) {
  const normalized = String(email || "").trim().toLowerCase();
  let query = supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .select("id")
    .eq("tenant_id", tenantDbId)
    .eq("email", normalized);
  if (excludeEmployeeId) {
    query = query.neq("id", excludeEmployeeId);
  }
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.id) {
    throw new Error("A payroll employee with this email already exists in your company.");
  }
}

async function assertUserNotLinkedToOtherEmployee({ tenantDbId, userId }) {
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .select("id")
    .eq("tenant_id", tenantDbId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.id) {
    throw new Error("This login is already linked to another payroll employee.");
  }
}

/**
 * Create or refresh a worker auth account scoped to the company tenant.
 * Returns a one-time initial password for the owner to share with the employee.
 */
export async function provisionPayrollWorkerAuth({
  email,
  firstName,
  lastName,
  tenantDbId,
  excludeEmployeeId,
}) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) {
    throw new Error("A valid email is required to create punch login for this employee.");
  }
  if (!tenantDbId) {
    throw new Error("Company tenant is required.");
  }

  await assertEmailAvailableForPayrollEmployee({
    tenantDbId,
    email: normalizedEmail,
    excludeEmployeeId,
  });

  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim() || normalizedEmail;
  const initialPassword = generatePayrollWorkerPassword();
  const existingUser = await findAuthUserByEmail(normalizedEmail);

  if (existingUser?.id) {
    const profile = await getProfileByUserId(existingUser.id);
    const profileTenant = String(profile?.tenantId || "").trim();
    const tenantDbIdStr = String(tenantDbId).trim();

    if (profileTenant && profileTenant !== tenantDbIdStr) {
      throw new Error("This email is registered on another company account.");
    }

    const role = String(profile?.role || existingUser.app_metadata?.role || "").toLowerCase();
    if (role === "owner" || role === "admin" || role === "super_admin") {
      throw new Error(
        "This email belongs to an admin or owner account and cannot be used for employee punch login.",
      );
    }

    await assertUserNotLinkedToOtherEmployee({
      tenantDbId: tenantDbIdStr,
      userId: existingUser.id,
    });

    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(
      existingUser.id,
      {
        password: initialPassword,
        email_confirm: true,
        app_metadata: {
          ...(existingUser.app_metadata || {}),
          tenant_id: tenantDbIdStr,
          tenant_db_id: tenantDbIdStr,
          role: "worker",
        },
        user_metadata: {
          ...(existingUser.user_metadata || {}),
          name: fullName,
          status: "active",
        },
      },
    );
    if (updateError) throw new Error(updateError.message);

    await upsertProfile({
      id: existingUser.id,
      tenantId: tenantDbIdStr,
      role: "worker",
    });

    return {
      userId: existingUser.id,
      initialPassword,
      linkedExistingAuth: true,
    };
  }

  const { data: createdUserData, error: createError } =
    await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password: initialPassword,
      email_confirm: true,
      app_metadata: {
        tenant_id: String(tenantDbId),
        tenant_db_id: String(tenantDbId),
        role: "worker",
      },
      user_metadata: {
        name: fullName,
        status: "active",
      },
    });

  if (createError) {
    const message = String(createError.message || "").toLowerCase();
    if (message.includes("already") || message.includes("exists")) {
      throw new Error("This email is already registered.");
    }
    throw new Error(createError.message);
  }

  const createdUser = createdUserData?.user;
  if (!createdUser?.id) {
    throw new Error("Unable to create employee login.");
  }

  await upsertProfile({
    id: createdUser.id,
    tenantId: String(tenantDbId),
    role: "worker",
  });

  return {
    userId: createdUser.id,
    initialPassword,
    linkedExistingAuth: false,
  };
}

/** Attach worker login to an existing payroll row (e.g. idempotent replay without user_id). */
export async function attachWorkerAuthToPayrollEmployee({
  tenantDbId,
  employeeId,
  email,
  firstName,
  lastName,
}) {
  const workerAuth = await provisionPayrollWorkerAuth({
    email,
    firstName,
    lastName,
    tenantDbId,
    excludeEmployeeId: employeeId,
  });

  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .update({ user_id: workerAuth.userId, updated_at: now })
    .eq("tenant_id", tenantDbId)
    .eq("id", employeeId)
    .select("*")
    .single();

  if (error) throw new Error(error.message);

  return {
    row: data,
    workerAuth,
  };
}

export async function deletePayrollWorkerAuthUser(userId) {
  const id = String(userId || "").trim();
  if (!id) return;
  try {
    await supabaseAdmin.from("profiles").delete().eq("id", id);
  } catch (error) {
    console.warn("[payroll-employee-auth] profile cleanup failed", error?.message || error);
  }
  const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
  if (error) {
    console.warn("[payroll-employee-auth] auth user cleanup failed", error.message);
  }
}