import "server-only";

import { isAdminRole, isWorkerRole } from "@/lib/access-control.js";
import { PAYROLL_TABLES } from "@/lib/payroll-constants.js";
import { supabaseAdmin } from "@/lib/supabase-admin.js";

export async function getPayrollEmployeeByUserId({ tenantDbId, userId }) {
  if (!tenantDbId || !userId) return null;

  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data || null;
}

export async function getPayrollEmployeeById({ tenantDbId, employeeId }) {
  if (!tenantDbId || !employeeId) return null;

  const { data, error } = await supabaseAdmin
    .from(PAYROLL_TABLES.EMPLOYEES)
    .select("*")
    .eq("tenant_id", tenantDbId)
    .eq("id", employeeId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data || null;
}

/**
 * Fail-closed: workers always punch as their linked row; admins must pass employeeId.
 */
export async function resolvePayrollEmployeeForTimeAction({
  tenantDbId,
  userId,
  role,
  requestedEmployeeId,
}) {
  if (isWorkerRole(role)) {
    const linked = await getPayrollEmployeeByUserId({ tenantDbId, userId });
    if (!linked) {
      throw new Error("No payroll profile is linked to your login. Contact your employer.");
    }
    if (
      requestedEmployeeId &&
      String(requestedEmployeeId) !== String(linked.id)
    ) {
      throw new Error("You may only clock time for your own employee profile.");
    }
    return linked;
  }

  if (!isAdminRole(role) && !isWorkerRole(role)) {
    throw new Error("You are not allowed to record payroll time.");
  }

  const employeeId = String(requestedEmployeeId || "").trim();
  if (!employeeId) {
    throw new Error("employeeId is required.");
  }

  const employee = await getPayrollEmployeeById({ tenantDbId, employeeId });
  if (!employee) {
    throw new Error("Payroll employee not found.");
  }
  if (String(employee.status || "").toLowerCase() !== "active") {
    throw new Error("This employee is not active.");
  }
  return employee;
}

export async function assertPayrollEmployeeReadable({
  tenantDbId,
  userId,
  role,
  employeeId,
}) {
  if (!employeeId) {
    throw new Error("employeeId is required.");
  }

  if (isWorkerRole(role)) {
    const linked = await getPayrollEmployeeByUserId({ tenantDbId, userId });
    if (!linked || String(linked.id) !== String(employeeId)) {
      throw new Error("You may only view your own time records.");
    }
    return linked;
  }

  const employee = await getPayrollEmployeeById({ tenantDbId, employeeId });
  if (!employee) {
    throw new Error("Payroll employee not found.");
  }
  return employee;
}