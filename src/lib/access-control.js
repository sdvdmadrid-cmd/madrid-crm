const OWNER_ROLES = new Set(["owner"]);
const ADMIN_ROLES = new Set(["admin"]);
const WORKER_ROLES = new Set(["worker", "contractor"]);
const VIEWER_ROLES = new Set(["viewer"]);

export function normalizeAppRole(role) {
  const normalized = String(role || "")
    .trim()
    .toLowerCase();
  if (normalized === "super_admin") return "super_admin";
  if (OWNER_ROLES.has(normalized)) return "owner";
  if (ADMIN_ROLES.has(normalized)) return "admin";
  if (WORKER_ROLES.has(normalized)) return "worker";
  if (VIEWER_ROLES.has(normalized)) return "viewer";
  return "worker";
}

/**
 * Company owners saved as "worker" in profiles. All three must be true:
 * profile role is worker, app_metadata role is owner or admin (never user_metadata),
 * and the profile's tenant_id equals its own id. Missing ids keep the stored role.
 */
export function isOwnerStoredAsWorker({
  profileRole = "",
  appRole = "",
  profileId = "",
  profileTenantId = "",
} = {}) {
  const id = String(profileId || "").trim();
  const tenantId = String(profileTenantId || "").trim();
  if (!id || !tenantId || id !== tenantId) return false;
  if (String(profileRole || "").trim().toLowerCase() !== "worker") return false;
  const fromApp = String(appRole || "")
    .trim()
    .toLowerCase();
  return fromApp === "owner" || fromApp === "admin";
}

/**
 * Session role for main: keep the existing profile / app_metadata / user_metadata
 * fallback and super_admin rules, except recover owners stored as workers.
 * Recovery reads app_metadata only.
 */
export function resolveAuthorizedRole({
  profileRole = "",
  appRole = "",
  userRole = "",
  isPlatformOperator = false,
  profileId = "",
  profileTenantId = "",
} = {}) {
  if (
    String(appRole || "")
      .trim()
      .toLowerCase() === "super_admin" ||
    isPlatformOperator
  ) {
    return "super_admin";
  }
  if (
    isOwnerStoredAsWorker({
      profileRole,
      appRole,
      profileId,
      profileTenantId,
    })
  ) {
    return "owner";
  }
  return normalizeAppRole(profileRole || appRole || userRole);
}

export function isSuperAdminRole(role) {
  return normalizeAppRole(role) === "super_admin";
}

export function isAdminRole(role) {
  const normalized = normalizeAppRole(role);
  return normalized === "owner" || normalized === "admin" || normalized === "super_admin";
}

export function isWorkerRole(role) {
  return normalizeAppRole(role) === "worker";
}

export function canReadTenantData(role) {
  const normalized = normalizeAppRole(role);
  return (
    normalized === "owner" ||
    normalized === "admin" ||
    normalized === "worker" ||
    normalized === "super_admin"
  );
}

export function canWriteOperationalData(role) {
  const normalized = normalizeAppRole(role);
  return (
    normalized === "owner" ||
    normalized === "admin" ||
    normalized === "worker" ||
    normalized === "super_admin"
  );
}

export function canDeleteRecords(role) {
  return isAdminRole(role);
}

export function canManageSensitiveData(role) {
  return isAdminRole(role);
}

/** Bill Payments: financial reads/writes — not for read-only viewers */
export function canAccessBillPayments(role) {
  const normalized = normalizeAppRole(role);
  return normalized !== "viewer" && canReadTenantData(normalized);
}

export function canSendExternalCommunications(role) {
  return isAdminRole(role);
}

export function getRoleCapabilities(role) {
  const normalizedRole = normalizeAppRole(role);
  return {
    role: normalizedRole,
    isSuperAdmin: normalizedRole === "super_admin",
    isAdmin: normalizedRole === "admin" || normalizedRole === "super_admin",
    isWorker: normalizedRole === "worker",
    canReadTenantData: canReadTenantData(normalizedRole),
    canWriteOperationalData: canWriteOperationalData(normalizedRole),
    canDeleteRecords: canDeleteRecords(normalizedRole),
    canManageSensitiveData: canManageSensitiveData(normalizedRole),
    canAccessBillPayments: canAccessBillPayments(normalizedRole),
    canSendExternalCommunications:
      canSendExternalCommunications(normalizedRole),
  };
}
