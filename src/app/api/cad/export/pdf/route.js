import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { assertGeometrySize, normalizeGeometry } from "@/lib/cad-geometry";
import { buildCadPlanPdf } from "@/lib/cad-plan-pdf";
import { pdfResponse, pdfSafeFilename } from "@/lib/document-pdf-core";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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
    if (!canRead(context.role)) return forbiddenResponse();

    const body = await request.json().catch(() => ({}));
    const geometry = normalizeGeometry(body.geometry || {});
    assertGeometrySize(geometry);
    const title = String(body.title || "Plano").trim().slice(0, 120) || "Plano";
    const buffer = await buildCadPlanPdf({ geometry, title });
    return pdfResponse(buffer, pdfSafeFilename("plano", title), { download: true });
  } catch (error) {
    const status = /too large/i.test(error.message || "") ? 413 : 500;
    return Response.json(
      { success: false, error: error.message || "No se pudo exportar el PDF" },
      { status },
    );
  }
}
