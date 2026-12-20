export function requireCadTenantId(tenantId) {
  const id = String(tenantId || "").trim();
  if (!id) {
    const error = new Error("Tenant authorization required");
    error.status = 403;
    throw error;
  }
  return id;
}

export function cadTenantMissingResponse(context) {
  if (String(context?.tenantDbId || "").trim()) return null;
  return Response.json(
    { success: false, error: "Tenant authorization required" },
    { status: 403 },
  );
}
