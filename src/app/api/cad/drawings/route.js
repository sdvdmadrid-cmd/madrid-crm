import { cadFeatureDisabledResponse, cadTenantMissingResponse } from "@/lib/cad-access";
import { createCadDrawing, listCadDrawings } from "@/lib/cad-drawings-server";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canRead,
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const disabled = await cadFeatureDisabledResponse();
    if (disabled) return disabled;

    const context = await getAuthenticatedTenantContext(request);
    const blocked = getSubscriptionBlockedResponse(context);
    if (blocked) return blocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();
    const missingTenant = cadTenantMissingResponse(context);
    if (missingTenant) return missingTenant;

    const data = await listCadDrawings(context.tenantDbId);
    return Response.json({ success: true, data });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message || "Unable to list drawings" },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const disabled = await cadFeatureDisabledResponse();
    if (disabled) return disabled;

    const context = await getAuthenticatedTenantContext(request);
    const blocked = getSubscriptionBlockedResponse(context);
    if (blocked) return blocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canWrite(context.role)) return forbiddenResponse();
    const missingTenant = cadTenantMissingResponse(context);
    if (missingTenant) return missingTenant;

    const body = await request.json();
    const data = await createCadDrawing(
      context.tenantDbId,
      context.userId,
      body,
    );
    return Response.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message || "Unable to create drawing" },
      { status: 500 },
    );
  }
}
