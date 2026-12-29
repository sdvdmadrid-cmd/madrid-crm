import "server-only";

import { fetchGooglePlaceDetails } from "@/lib/places-server";

function hasFiniteCoords(body) {
  const lat = Number(body?.latitude);
  const lng = Number(body?.longitude);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

/**
 * Fill latitude/longitude from Places when the client sent a place id only.
 * Called on appointment create/update before persistence.
 */
export async function enrichAppointmentGeoBody(body) {
  if (hasFiniteCoords(body)) return { body, enriched: false };

  const placeId = String(
    body?.addressPlaceId || body?.address_place_id || "",
  ).trim();
  if (!placeId) return { body, enriched: false };

  const details = await fetchGooglePlaceDetails(placeId);
  if (!details.ok) {
    return {
      body,
      enriched: false,
      error: details.error || "Could not resolve address coordinates.",
    };
  }

  const location = String(body?.location || "").trim() || details.formattedAddress;
  return {
    body: {
      ...body,
      location,
      latitude: details.latitude,
      longitude: details.longitude,
      addressPlaceId: placeId,
    },
    enriched: true,
  };
}