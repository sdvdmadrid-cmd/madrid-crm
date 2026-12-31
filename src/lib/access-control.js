const OWNER_ROLES = new Set(["owner"]);
const ADMIN_ROLES = new Set(["admin"]);
const WORKER_ROLES = new Set(["worker", "contractor"]);
const VIEWER_ROLES = new Set(["viewer"]);

/** Missing, blank, and unrecognized roles. Never a worker. */
export const DENIED_ROLE = "denied";

export function normalizeAppRole(role) {
  const normalized = String(role || "")
    .trim()
    .toLowerCase();
  if (!normalized) return DENIED_ROLE;
  if (normalized === "super_admin") return "super_admin";
  if (OWNER_ROLES.has(normalized)) return "owner";
  if (ADMIN_ROLES.has(normalized)) return "admin";
  if (WORKER_ROLES.has(normalized)) return "worker";
  if (VIEWER_ROLES.has(normalized)) return "viewer";
  return DENIED_ROLE;
}

/**
 * Signups between May and December 2026 stored company owners as "worker" in profiles.
 * Such a row is the login's own company (tenant_id = id), which a payroll worker never has.
 * Missing ids keep the stored role.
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
  if (normalizeAppRole(profileRole) !== "worker") return false;
  const fromApp = normalizeAppRole(appRole);
  return fromApp === "owner" || fromApp === "admin";
}

/**
 * Session role. Profile wins, except for owners stored as workers.
 * app_metadata is the service-role fallback.
 * user_metadata is ignored. super_admin is granted only to platform operator emails.
 */
export function resolveAuthorizedRole({
  profileRole = "",
  appRole = "",
  isPlatformOperator = false,
  profileId = "",
  profileTenantId = "",
} = {}) {
  if (isPlatformOperator) return "super_admin";
  if (isOwnerStoredAsWorker({ profileRole, appRole, profileId, profileTenantId })) {
    return "owner";
  }
  const fromProfile = normalizeAppRole(profileRole);
  if (fromProfile !== DENIED_ROLE) {
    if (fromProfile === "super_admin") return DENIED_ROLE;
    return fromProfile;
  }
  const fromApp = normalizeAppRole(appRole);
  if (fromApp === "super_admin") return DENIED_ROLE;
  return fromApp;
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
  if (normalized === DENIED_ROLE || normalized === "viewer") return false;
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
    // Keep aligned with isAdminRole(): owner is an admin-equivalent tenant role.
    isAdmin: isAdminRole(normalizedRole),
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
