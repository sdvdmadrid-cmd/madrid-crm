import { cadFeatureDisabledResponse, cadTenantMissingResponse } from "@/lib/cad-access";
import { saveCadRevision } from "@/lib/cad-drawings-server";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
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

    const { id } = await params;
    const body = await request.json();
    const data = await saveCadRevision(
      context.tenantDbId,
      context.userId,
      id,
      body.geometry,
    );
    if (!data) {
      return Response.json({ success: false, error: "Drawing not found" }, { status: 404 });
    }
    return Response.json({ success: true, data });
  } catch (error) {
    const status = /too large/i.test(error.message || "") ? 413 : 500;
    return Response.json(
      { success: false, error: error.message || "Unable to save revision" },
      { status },
    );
  }
}
