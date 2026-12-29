import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { fetchSatelliteImage } from "@/lib/cad-satellite";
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

    const url = new URL(request.url);
    const lat = Number(url.searchParams.get("lat"));
    const lng = Number(url.searchParams.get("lng"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return Response.json({ success: false, error: "Missing coordinates" }, { status: 400 });
    }

    const source = url.searchParams.get("source") === "google" ? "google" : "esri";
    const maptype = url.searchParams.get("maptype") === "hybrid" ? "hybrid" : "satellite";
    const photo = await fetchSatelliteImage(lat, lng, { source, maptype });
    if (!photo.ok) {
      return Response.json(
        { success: false, code: photo.code, error: photo.message, source },
        { status: photo.code === "not_configured" ? 409 : 502 },
      );
    }

    return new Response(photo.buffer, {
      status: 200,
      headers: {
        "Content-Type": photo.mime,
        "Cache-Control": "private, max-age=600",
        "X-Site-Source": photo.source,
        "X-Site-Zoom": String(photo.zoom),
        "X-Site-Width-Px": String(photo.widthPx),
        "X-Site-Height-Px": String(photo.heightPx),
        "X-Site-Attribution": photo.attribution,
      },
    });  } catch (error) {
    return Response.json({ success: false, code: "unavailable", error: error.message || "Satellite photo failed" }, { status: 500 });
  }
}
