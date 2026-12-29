import {
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";
import { fetchGooglePlaceDetails } from "@/lib/places-server";
import { sanitizePlacesSessionToken } from "@/lib/places-session-core";

/**
 * GET /api/places/details?placeId=ChIJ...&sessionToken=...
 */
export async function GET(request) {
  const context = await getAuthenticatedTenantContext(request);
  const subscriptionBlocked = getSubscriptionBlockedResponse(context);
  if (subscriptionBlocked) return subscriptionBlocked;
  const { authenticated } = context;
  if (!authenticated) return unauthenticatedResponse();

  const { searchParams } = new URL(request.url);
  const placeId = (searchParams.get("placeId") || "").trim();
  const sessionToken = sanitizePlacesSessionToken(searchParams.get("sessionToken"));

  if (!placeId) {
    return Response.json(
      { success: false, error: "placeId is required" },
      { status: 400 },
    );
  }

  const details = await fetchGooglePlaceDetails(placeId, { sessionToken });
  if (!details.ok) {
    const status = details.error?.includes("not configured") ? 503 : 400;
    return Response.json(
      { success: false, error: details.error || "Request failed" },
      { status },
    );
  }

  return Response.json(
    {
      success: true,
      street: details.street,
      city: details.city,
      state: details.state,
      zip: details.zip,
      formattedAddress: details.formattedAddress,
      latitude: details.latitude,
      longitude: details.longitude,
    },
    {
      status: 200,
      headers: { "Cache-Control": "private, max-age=300" },
    },
  );
}