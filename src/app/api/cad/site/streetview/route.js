import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";
import { fetchStreetViewImage, streetViewMetadata } from "@/lib/cad-site-osm";

export const dynamic = "force-dynamic";

/**
 * GET /api/cad/site/streetview
 *   ?meta=1&lat=&lng=            → JSON: pano availability, date, suggested heading (free metadata request)
 *   ?lat=&lng=&heading=&pitch=&fov=[&pano=] → image/jpeg proxied from the Street View Static API
 * The Google key stays on the server. Without a key the response is 409 { code: "not_configured" }.
 */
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
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return Response.json({ success: false, error: "Faltan coordenadas" }, { status: 400 });
    }
    const statusFor = (code) => (code === "not_configured" ? 409 : code === "no_coverage" ? 404 : code === "key_invalid" ? 403 : 502);

    if (params.get("meta")) {
      const meta = await streetViewMetadata(lat, lng);
      if (!meta.ok) return Response.json({ success: false, code: meta.code, error: meta.message }, { status: statusFor(meta.code) });
      return Response.json({ success: true, data: meta });
    }

    const pano = String(params.get("pano") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    const image = await fetchStreetViewImage({
      lat,
      lng,
      panoId: pano,
      heading: params.get("heading"),
      pitch: params.get("pitch"),
      fov: params.get("fov"),
    });
    if (!image.ok) return Response.json({ success: false, code: image.code, error: image.message }, { status: statusFor(image.code) });
    return new Response(image.buffer, {
      status: 200,
      headers: { "Content-Type": image.mime, "Cache-Control": "private, max-age=300", "X-Site-Attribution": "© Google" },
    });
  } catch (error) {
    return Response.json({ success: false, code: "unavailable", error: error.message || "Street View falló" }, { status: 500 });
  }
}
