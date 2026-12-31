import "server-only";

import { randomUUID } from "node:crypto";
import { isAdminRole, isWorkerRole } from "@/lib/access-control";
import { getProfileByUserId, upsertProfile } from "@/lib/profiles";
import { getPayrollEmployeeById } from "@/lib/payroll-employee-resolve.js";
import { generatePayrollWorkerPassword } from "@/lib/payroll-worker-password.js";
import { PAYROLL_TABLES } from "@/lib/payroll-constants.js";
import { findAuthUserByEmail, normalizeAuthUser } from "@/lib/supabase-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isAuthUserBanned } from "@/lib/worker-api-access";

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

function loginError(message, statusCode = 409) {
  return Object.assign(new Error(message), { statusCode });
}

/**
 * Only this company's own worker logins may be given a password or switched off here.
 * Any sign of an owner or admin account is refused, including an owner whose profile
 * was stored as "worker".
 */
function assertCompanyWorkerLogin({ user, profile, tenantDbId }) {
  const company = String(tenantDbId || "").trim();
  const login = normalizeAuthUser(user, profile);

  if (login.tenantDbId && String(login.tenantDbId) !== company) {
    throw loginError("This email is registered on another company account.");
  }
  if (
    String(user.id) === company ||
    isAdminRole(login.role) ||
    isAdminRole(user.app_metadata?.role)
  ) {
    throw loginError(
      "This email belongs to an admin or owner account and cannot be used for employee punch login.",
    );
  }
  if (!login.tenantDbId || !isWorkerRole(login.role)) {
    throw loginError("This email already has a FieldBase account that is not an employee login.");
  }
}

/** A new session version ends every session opened with the old password. */
function workerAppMetadata(user, tenantDbId) {
  return {
    ...(user?.app_metadata || {}),
    tenant_id: String(tenantDbId),
    tenant_db_id: String(tenantDbId),
    role: "worker",
    worker_session_version: randomUUID(),
  };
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
    const tenantDbIdStr = String(tenantDbId).trim();
    assertCompanyWorkerLogin({ user: existingUser, profile, tenantDbId: tenantDbIdStr });

    await assertUserNotLinkedToOtherEmployee({
      tenantDbId: tenantDbIdStr,
      userId: existingUser.id,
    });

    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(
      existingUser.id,
      {
        password: initialPassword,
        email_confirm: true,
        ban_duration: "none",
        app_metadata: workerAppMetadata(existingUser, tenantDbIdStr),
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

  if (error) {
    if (!workerAuth.linkedExistingAuth) await deletePayrollWorkerAuthUser(workerAuth.userId);
    throw new Error(error.message);
  }

  return {
    row: data,
    workerAuth,
  };
}

/**
 * "Create login" and "New password" on the employees page.
 * The password is returned once and is never stored or logged by FieldBase.
 */
export async function issuePayrollWorkerLogin({ tenantDbId, employeeId }) {
  const employee = await getPayrollEmployeeById({ tenantDbId, employeeId });
  if (!employee) throw loginError("Employee not found", 404);
  if (String(employee.status || "").toLowerCase() !== "active") {
    throw loginError("This employee is not active. Mark them active before giving them a login.");
  }

  let user = null;
  if (employee.user_id) {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(employee.user_id);
    if (error && error.status !== 404) throw new Error(error.message);
    user = data?.user || null;
  }

  if (!user) {
    const { row, workerAuth } = await attachWorkerAuthToPayrollEmployee({
      tenantDbId,
      employeeId: employee.id,
      email: employee.email,
      firstName: employee.first_name,
      lastName: employee.last_name,
    });
    return {
      action: "created",
      userId: workerAuth.userId,
      email: String(row.email || "").trim().toLowerCase(),
      initialPassword: workerAuth.initialPassword,
    };
  }

  const profile = await getProfileByUserId(user.id);
  assertCompanyWorkerLogin({ user, profile, tenantDbId });

  const initialPassword = generatePayrollWorkerPassword();
  const { error } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
    password: initialPassword,
    ban_duration: "none",
    app_metadata: workerAppMetadata(user, tenantDbId),
  });
  if (error) throw new Error(error.message);

  return { action: "reset", userId: user.id, email: user.email, initialPassword };
}

/**
 * Switches a worker login off when the employee is no longer active, and back on again.
 * Owner and admin accounts linked to an employee record are left alone.
 */
export async function setPayrollWorkerLoginEnabled({ tenantDbId, userId, enabled }) {
  const id = String(userId || "").trim();
  if (!id) return { changed: false, reason: "no_login" };

  const { data, error } = await supabaseAdmin.auth.admin.getUserById(id);
  if (error && error.status !== 404) throw new Error(error.message);
  const user = data?.user;
  if (!user) return { changed: false, reason: "no_login" };
  if (isAuthUserBanned(user) === !enabled) return { changed: false, reason: "already_set" };

  try {
    assertCompanyWorkerLogin({ user, profile: await getProfileByUserId(id), tenantDbId });
  } catch (loginProblem) {
    if (!loginProblem.statusCode) throw loginProblem;
    return { changed: false, reason: "not_a_worker_login" };
  }

  if (!enabled) {
    const { data: stillActive, error: activeError } = await supabaseAdmin
      .from(PAYROLL_TABLES.EMPLOYEES)
      .select("id")
      .eq("tenant_id", tenantDbId)
      .eq("user_id", id)
      .eq("status", "active")
      .limit(1);
    if (activeError) throw new Error(activeError.message);
    if (stillActive?.length) return { changed: false, reason: "still_active" };
  }

  const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(id, {
    ban_duration: enabled ? "none" : "876000h",
    ...(enabled ? {} : { app_metadata: workerAppMetadata(user, tenantDbId) }),
  });
  if (updateError) throw new Error(updateError.message);
  return { changed: true };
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