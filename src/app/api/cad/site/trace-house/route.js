import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { reconstructHouse } from "@/lib/cad-reconstruct";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

/**
 * POST /api/cad/site/trace-house
 * Accepts a permitted footprint already in plan inches:
 *   { source: "openstreetmap" | "measurement", points | widthIn+depthIn, verified? }
 * Satellite and Street View imagery are reference only and are not read here.
 */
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
    const source = body.source === "measurement" || body.geometrySource === "measurement"
      ? "measurement"
      : body.source === "openstreetmap" || body.geometrySource === "openstreetmap"
        ? "openstreetmap"
        : "";
    const hasPermittedGeometry = Array.isArray(body.points) || (body.widthIn && (body.depthIn || body.heightIn));
    if (!source || !hasPermittedGeometry || body.image || body.photo) {
      return Response.json(
        {
          success: false,
          code: "imagery_not_geometry",
          error: "La foto es solo referencia. Envía una huella de OpenStreetMap o medidas del cliente.",
        },
        { status: 422 },
      );
    }

    const result = reconstructHouse({
      source,
      points: body.points,
      widthIn: body.widthIn,
      depthIn: body.depthIn || body.heightIn,
      x: body.x,
      y: body.y,
      verified: body.verified === true,
      wallHeightIn: body.wallHeightIn,
      roofPitch: body.roofPitch,
      roofType: body.roofType,
      stories: body.stories,
      buildingType: body.buildingType,
      name: body.name,
      osmId: body.osmId,
      openings: body.openings,
      id: body.id,
    });
    if (!result.ok) {
      return Response.json({ success: false, code: result.code, error: result.message }, { status: 422 });
    }

    return Response.json({
      success: true,
      data: {
        building: result.building,
        parts: result.parts,
        estimated: result.building.estimated === true,
        geometrySource: result.building.geometrySource,
      },
    });
  } catch (error) {
    return Response.json(
      { success: false, code: "unavailable", error: error.message || "No se pudo reconstruir la casa" },
      { status: 500 },
    );
  }
}
