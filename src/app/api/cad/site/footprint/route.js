import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";
import { fetchFootprints } from "@/lib/cad-site-osm";

export const dynamic = "force-dynamic";

/** GET /api/cad/site/footprint?lat=&lng= → OpenStreetMap building footprints near the point (no key needed). */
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
    const result = await fetchFootprints(lat, lng, { radiusM: 45 });
    if (!result.ok) {
      return Response.json({ success: false, code: result.code, error: result.message }, { status: 502 });
    }
    const candidates = result.candidates.slice(0, 6).map((item) => ({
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
    }));
    return Response.json({
      success: true,
      data: { candidates, source: "OpenStreetMap contributors (ODbL)", endpoint: result.endpoint },
    });
  } catch (error) {
    return Response.json({ success: false, error: error.message || "No se pudo leer OpenStreetMap" }, { status: 500 });
  }
}
