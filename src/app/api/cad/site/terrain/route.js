import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { fetchUsgsTerrainGrid } from "@/lib/studio-v2/geo/terrain-3dep";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

/** GET /api/cad/site/terrain?lat=&lng= → USGS 3DEP site-local terrain grid. */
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
    const terrain = await fetchUsgsTerrainGrid(lat, lng);
    return Response.json({ success: true, data: terrain });
  } catch (error) {
    return Response.json({ success: false, error: error.message || "No se pudo leer el terreno" }, { status: 500 });
  }
}
