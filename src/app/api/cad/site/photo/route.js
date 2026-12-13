import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { fetchSatelliteJpeg } from "@/lib/cad-satellite";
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

    const photo = await fetchSatelliteJpeg(lat, lng);
    if (!photo) {
      return new Response("Satellite photo unavailable", { status: 502 });
    }

    return new Response(photo.buffer, {
      status: 200,
      headers: {
        "Content-Type": photo.mime,
        "Cache-Control": "private, max-age=600",
      },
    });
  } catch (error) {
    return new Response(error.message || "Satellite photo failed", { status: 500 });
  }
}
