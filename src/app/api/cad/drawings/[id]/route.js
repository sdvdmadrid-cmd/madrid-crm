import { cadFeatureDisabledResponse, cadTenantMissingResponse } from "@/lib/cad-access";
import {
  archiveCadDrawing,
  getCadDrawing,
  updateCadDrawingMeta,
} from "@/lib/cad-drawings-server";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canDelete,
  canWrite,
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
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

    const { id } = await params;
    const data = await getCadDrawing(context.tenantDbId, id);
    if (!data) {
      return Response.json({ success: false, error: "Drawing not found" }, { status: 404 });
    }
    return Response.json({ success: true, data });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message || "Unable to load drawing" },
      { status: 500 },
    );
  }
}

export async function DELETE(request, { params }) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const disabled = await cadFeatureDisabledResponse();
    if (disabled) return disabled;

    const context = await getAuthenticatedTenantContext(request);
    const blocked = getSubscriptionBlockedResponse(context);
    if (blocked) return blocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canDelete(context.role)) return forbiddenResponse();
    const missingTenant = cadTenantMissingResponse(context);
    if (missingTenant) return missingTenant;

    const { id } = await params;
    const ok = await archiveCadDrawing(context.tenantDbId, id);
    if (!ok) {
      return Response.json({ success: false, error: "Drawing not found" }, { status: 404 });
    }
    return Response.json({ success: true });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message || "Unable to archive drawing" },
      { status: 500 },
    );
  }
}

export async function PATCH(request, { params }) {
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
    const body = await request.json().catch(() => ({}));
    const data = await updateCadDrawingMeta(context.tenantDbId, id, {
      title: body.title,
      clientId: body.clientId,
      jobId: body.jobId,
    });
    if (!data) {
      return Response.json({ success: false, error: "Drawing not found" }, { status: 404 });
    }
    return Response.json({ success: true, data });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message || "Unable to update drawing" },
      { status: 500 },
    );
  }
}