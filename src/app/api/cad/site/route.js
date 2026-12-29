import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { geocodeAddress, googleConfigured, siteMetaFromPlace } from "@/lib/cad-satellite";
import {
  canRead,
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

    const params = new URL(request.url).searchParams;
    if (params.get("status")) {
      return Response.json({ success: true, data: { google: googleConfigured() } });
    }
    const query = String(params.get("q") || "").trim();
    if (query.length < 3) {
      return Response.json({ success: false, error: "Escribe la dirección de la casa" }, { status: 400 });
    }

    const place = await geocodeAddress(query);
    if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) {
      return Response.json(
        { success: false, error: "No encontramos esa dirección. Pon calle, ciudad y estado." },
        { status: 404 },
      );
    }

    const site = siteMetaFromPlace(place);
    if (!site) {
      return Response.json({ success: false, error: "Address not found" }, { status: 404 });
    }

    return Response.json({ success: true, data: site });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message || "Unable to load satellite site" },
      { status: 500 },
    );
  }
}
