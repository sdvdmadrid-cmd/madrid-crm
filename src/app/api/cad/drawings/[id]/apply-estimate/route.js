import { cadFeatureDisabledResponse, cadTenantMissingResponse } from "@/lib/cad-access";
import { applyCadTakeoffToEstimate } from "@/lib/cad-apply-estimate-server";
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
    const body = await request.json().catch(() => ({}));
    const result = await applyCadTakeoffToEstimate({
      tenantId: context.tenantDbId,
      userId: context.userId,
      drawingId: id,
      estimateId: body.estimateId || null,
      clientName: body.clientName || "",
      clientId: body.clientId || null,
      jobId: body.jobId || null,
      replaceCad: body.replaceCad !== false,
    });

    return Response.json({ success: true, data: result });
  } catch (error) {
    const raw = String(error?.message || "Unable to apply takeoff").slice(0, 300);
    const friendly = {
      "Drawing not found or has no geometry":
        "Plano no encontrado o sin geometría. Guarda el dibujo e inténtalo de nuevo.",
      "No takeoff quantities to apply":
        "No hay cantidades de takeoff/assembly para aplicar. Dibuja un patio u hardscape primero.",
      "Estimate not found": "Estimado no encontrado para este plano.",
      "Estimate items must not include CAD geometry":
        "Error interno: las líneas del estimado no pueden incluir geometría CAD.",
    };
    const message = friendly[raw] || raw;
    let status = 500;
    let code = "apply_failed";
    if (/not found/i.test(raw)) {
      status = 404;
      code = "not_found";
    } else if (/No takeoff/i.test(raw)) {
      status = 400;
      code = "no_takeoff";
    } else if (/must not include CAD geometry/i.test(raw)) {
      status = 400;
      code = "geometry_leak";
    } else if (/invalid|uuid|required/i.test(raw)) {
      status = 400;
      code = "bad_request";
    }
    return Response.json({ success: false, error: message, code }, { status });
  }
}
