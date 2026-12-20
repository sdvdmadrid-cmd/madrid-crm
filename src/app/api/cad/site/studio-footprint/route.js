import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { collectStudioFootprints } from "@/lib/studio-v2/geo/studio-footprints";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

/** GET /api/cad/site/studio-footprint?lat=&lng=&address= → Studio V2 footprints, neighbors, and enrichment. */
export async function GET(request) {
  try {
    const disabled = await cadFeatureDisabledResponse();
    if (disabled) return disabled;
    const context = await getAuthenticatedTenantContext(request);
    const blocked = getSubscriptionBlockedResponse(context);
    if (blocked) return blocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();

    const params = new URL(request.url).searchParams;
    const lat = Number(params.get("lat"));
    const lng = Number(params.get("lng"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) {
      return Response.json({ success: false, error: "Faltan coordenadas" }, { status: 400 });
    }
    const address = String(params.get("address") || "").slice(0, 180);
    const result = await collectStudioFootprints(lat, lng, { address });
    const candidates = result.candidates.map((item) => ({
      id: item.id,
      ring: item.ring,
      areaSqFt: Math.round(item.areaSqFt),
      contains: item.contains,
      distanceM: Math.round(item.distanceM * 10) / 10,
      buildingType: item.buildingType,
      stories: item.stories,
      roofType: item.roofType,
      address: item.address,
      name: item.name,
      geometrySource: item.geometrySource,
      footprintAttribution: item.footprintAttribution,
      footprintLicense: item.footprintLicense,
      heightFt: Number.isFinite(Number(item.heightFt)) ? Math.round(Number(item.heightFt) * 10) / 10 : undefined,
      heightFromSource: item.heightFromSource ?? null,
      storiesFromSource: item.storiesFromSource === true,
      occupancyClass: item.occupancyClass || "",
      primaryOccupancy: item.primaryOccupancy || "",
      groundZM: item.groundZM ?? null,
      sourceAttributes: item.sourceAttributes || null,
      enrichment: item.enrichment || [],
      enrichmentConflicts: item.enrichmentConflicts || [],
      enrichmentSources: item.enrichmentSources || [],
    }));
    return Response.json({
      success: true,
      data: {
        candidates,
        source: result.attribution || "",
        geometrySource: result.geometrySource,
        attribution: result.attribution,
        license: result.license,
        endpoint: result.endpoint,
        attempts: Array.isArray(result.attempts) ? result.attempts : [],
        neighbors: Array.isArray(result.neighbors) ? result.neighbors : [],
        enrichment: Array.isArray(result.enrichment) ? result.enrichment : [],
      },
    });
  } catch (error) {
    return Response.json({ success: false, error: error.message || "No se pudo leer la huella" }, { status: 500 });
  }
}
