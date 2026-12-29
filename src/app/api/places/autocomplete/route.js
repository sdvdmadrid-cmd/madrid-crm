import {
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";
import { sanitizePlacesSessionToken } from "@/lib/places-session-core";

const PLACES_API_BASE =
  "https://maps.googleapis.com/maps/api/place/autocomplete/json";

/**
 * GET /api/places/autocomplete?input=123+Main&sessionToken=...
 *
 * Server-side proxy so the Google API key is never sent to the browser.
 * Pass sessionToken from the client and reuse it on /api/places/details after select
 * so autocomplete keystrokes bill as one session where possible.
 */
export async function GET(request) {
  const context = await getAuthenticatedTenantContext(request);
  const subscriptionBlocked = getSubscriptionBlockedResponse(context);
  if (subscriptionBlocked) return subscriptionBlocked;
  const { authenticated } = context;
  if (!authenticated) return unauthenticatedResponse();

  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return Response.json(
      { success: false, error: "Places API not configured" },
      { status: 503 },
    );
  }

  const { searchParams } = new URL(request.url);
  const input = (searchParams.get("input") || "").trim();
  const sessionToken = sanitizePlacesSessionToken(searchParams.get("sessionToken"));

  if (!input || input.length < 3) {
    return Response.json({ success: true, predictions: [] });
  }

  const searchType = String(searchParams.get("type") || "address").trim().toLowerCase();
  const types = searchType === "establishment" ? "establishment" : "address";

  const params = new URLSearchParams({
    input,
    types,
    language: "en",
    components: "country:us",
    location: "41.8781,-87.6298",
    radius: "200000",
    key: apiKey,
  });
  if (sessionToken) {
    params.set("sessiontoken", sessionToken);
  }

  try {
    const res = await fetch(`${PLACES_API_BASE}?${params.toString()}`, {
      signal: AbortSignal.timeout(3000),
    });

    if (!res.ok) {
      return Response.json(
        { success: false, error: "Upstream error" },
        { status: 502 },
      );
    }

    const data = await res.json();

    const predictions = (data.predictions || []).map((p) => ({
      placeId: p.place_id,
      description: p.description,
      mainText: p.structured_formatting?.main_text || p.description,
      secondaryText: p.structured_formatting?.secondary_text || "",
    }));

    return Response.json(
      { success: true, predictions },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, max-age=30, stale-while-revalidate=60",
        },
      },
    );
  } catch (_err) {
    return Response.json(
      { success: false, error: "Places lookup failed" },
      { status: 500 },
    );
  }
}