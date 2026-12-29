import "server-only";

import {
  buildDirectionsRequestParams,
  formatLatLng,
  reorderStopsByWaypointOrder,
  sumRouteLegMetrics,
  MAX_OPTIMIZE_WAYPOINTS,
  resolveStoredStopCoordinates,
} from "@/lib/google-route-optimization-core";

const DIRECTIONS_URL = "https://maps.googleapis.com/maps/api/directions/json";
const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";
const ROUTES_COMPUTE_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const ROUTES_FIELD_MASK =
  "routes.duration,routes.distanceMeters,routes.optimizedIntermediateWaypointIndex";

export function getGoogleRouteOptimizationKey() {
  return String(
    process.env.GOOGLE_MAPS_API_KEY ||
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_PLACES_API_KEY ||
      "",
  ).trim();
}

export function isGoogleRouteOptimizationConfigured() {
  return Boolean(getGoogleRouteOptimizationKey());
}

async function geocodeAddressWithMapsApi(text) {
  const key = getGoogleRouteOptimizationKey();
  if (!key) return { ok: false, error: "Missing Google Maps API key" };
  const qs = new URLSearchParams({
    address: text,
    key,
    region: "us",
  });
  try {
    const res = await fetch(`${GEOCODE_URL}?${qs.toString()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const json = await res.json().catch(() => ({}));
    if (json?.status !== "OK" || !json?.results?.[0]?.geometry?.location) {
      return {
        ok: false,
        error: json?.error_message || json?.status || "Geocoding failed",
      };
    }
    const { lat, lng } = json.results[0].geometry.location;
    return {
      ok: true,
      lat: Number(lat),
      lng: Number(lng),
      address: json.results[0].formatted_address || text,
    };
  } catch {
    return { ok: false, error: "Geocoding timed out" };
  }
}

export { resolveStoredStopCoordinates };

/** Depot / shop address — one geocode per optimize when coords are not cached. */
function latLngWaypoint(point) {
  return {
    location: {
      latLng: {
        latitude: Number(point.lat),
        longitude: Number(point.lng),
      },
    },
  };
}

function parseRoutesDurationSeconds(duration) {
  const raw = String(duration || "").trim();
  const match = raw.match(/^(\d+(?:\.\d+)?)s$/);
  if (match) return Math.round(Number(match[1]));
  return 0;
}

function buildOrderedStopsFromRoute({
  waypointsForApi,
  waypointOrder,
  roundTrip,
  hasDepot,
  sorted,
}) {
  const orderedMiddle = reorderStopsByWaypointOrder(waypointsForApi, waypointOrder);
  if (roundTrip) return orderedMiddle;
  if (hasDepot) return [...orderedMiddle, sorted[sorted.length - 1]];
  return [sorted[0], ...orderedMiddle, sorted[sorted.length - 1]];
}

async function optimizeWithGoogleRoutesApi({
  key,
  origin,
  destination,
  waypointsForApi,
}) {
  const body = {
    origin: latLngWaypoint(origin),
    destination: latLngWaypoint(destination),
    intermediates: waypointsForApi.map(latLngWaypoint),
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_UNAWARE",
    optimizeWaypointOrder: true,
    units: "IMPERIAL",
  };

  const res = await fetch(ROUTES_COMPUTE_URL, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": ROUTES_FIELD_MASK,
    },
    body: JSON.stringify(body),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.routes?.[0]) {
    const reason =
      json?.error?.message ||
      json?.error?.status ||
      `Routes API failed (${res.status})`;
    return { ok: false, error: reason, status: json?.error?.status || String(res.status) };
  }

  const route = json.routes[0];
  const waypointOrder = Array.isArray(route.optimizedIntermediateWaypointIndex)
    ? route.optimizedIntermediateWaypointIndex
    : [];

  return {
    ok: true,
    waypointOrder,
    metrics: {
      distanceMeters: Number(route.distanceMeters || 0),
      durationSeconds: parseRoutesDurationSeconds(route.duration),
    },
    provider: "google_routes",
  };
}

async function optimizeWithGoogleDirectionsLegacy({
  key,
  origin,
  destination,
  waypointsForApi,
}) {
  const built = buildDirectionsRequestParams({
    origin,
    destination,
    waypoints: waypointsForApi,
    optimize: true,
  });
  if (!built.ok) {
    return { ok: false, error: built.error };
  }

  const qs = new URLSearchParams({
    ...built.params,
    key,
    mode: "driving",
    units: "imperial",
  });

  const res = await fetch(`${DIRECTIONS_URL}?${qs.toString()}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  const status = String(json?.status || "");
  if (status !== "OK" || !json?.routes?.[0]) {
    const reason = json?.error_message || status || "Directions request failed";
    return { ok: false, error: reason, status };
  }

  const route = json.routes[0];
  return {
    ok: true,
    waypointOrder: Array.isArray(route.waypoint_order) ? route.waypoint_order : [],
    metrics: sumRouteLegMetrics(route.legs || []),
    provider: "google_directions",
    polyline: route.overview_polyline?.points || null,
  };
}

function shouldTryRoutesAfterDirectionsError(error, status) {
  const blob = `${error || ""} ${status || ""}`.toLowerCase();
  return (
    blob.includes("legacy") ||
    blob.includes("request_denied") ||
    blob.includes("not enabled")
  );
}

export async function resolveDepotCoordinates(depot) {
  const stored = resolveStoredStopCoordinates(depot);
  if (stored.ok) return stored;
  const text = String(depot?.address || depot?.location || "").trim();
  if (!text) return { ok: false, error: "Missing depot address" };
  return geocodeAddressWithMapsApi(text);
}

/**
 * Optimize stop order via Google Directions API (waypoints=optimize:true).
 */
export async function optimizeRouteWithGoogleDirections({
  depot,
  stops,
  roundTrip = true,
} = {}) {
  const key = getGoogleRouteOptimizationKey();
  if (!key) {
    return {
      ok: false,
      code: "not_configured",
      error:
        "Route optimization needs GOOGLE_MAPS_API_KEY (Directions API enabled).",
    };
  }

  const rawStops = Array.isArray(stops) ? stops : [];
  if (!rawStops.length) {
    return { ok: false, error: "No stops to optimize." };
  }
  if (rawStops.length > MAX_OPTIMIZE_WAYPOINTS) {
    return {
      ok: false,
      error: `Too many stops (max ${MAX_OPTIMIZE_WAYPOINTS}). Split across days.`,
    };
  }

  const resolvedStops = [];
  for (const stop of rawStops) {
    const coords = resolveStoredStopCoordinates(stop);
    if (!coords.ok) {
      return {
        ok: false,
        error: `Stop "${stop.label || stop.id || stop.location}": ${coords.error}`,
      };
    }
    resolvedStops.push({
      ...stop,
      lat: coords.lat,
      lng: coords.lng,
      address: coords.address || stop.address || stop.location,
    });
  }

  const depotCoords = depot ? await resolveDepotCoordinates(depot) : null;
  const hasDepot = Boolean(depotCoords?.ok);

  const sorted = [...resolvedStops].sort((a, b) =>
    String(a.time || "").localeCompare(String(b.time || "")),
  );

  const origin = hasDepot
    ? { lat: depotCoords.lat, lng: depotCoords.lng, address: depotCoords.address }
  : {
      lat: sorted[0].lat,
      lng: sorted[0].lng,
      address: sorted[0].address,
    };

  let destination;
  let waypointsForApi;

  if (roundTrip) {
    destination = origin;
    waypointsForApi = hasDepot ? sorted : sorted.slice(1);
  } else if (hasDepot) {
    const last = sorted[sorted.length - 1];
    destination = {
      lat: last.lat,
      lng: last.lng,
      address: last.address,
    };
    waypointsForApi =
      sorted.length > 1 ? sorted.slice(0, sorted.length - 1) : [];
  } else {
    const last = sorted[sorted.length - 1];
    destination = {
      lat: last.lat,
      lng: last.lng,
      address: last.address,
    };
    waypointsForApi = sorted.length > 2 ? sorted.slice(1, sorted.length - 1) : [];
  }

  if (!waypointsForApi.length) {
    return {
      ok: true,
      orderedStops: resolvedStops,
      waypointOrder: [],
      metrics: { distanceMeters: 0, durationSeconds: 0 },
      provider: "google_directions",
    };
  }

  const preferRoutes =
    String(process.env.GOOGLE_ROUTE_USE_ROUTES_API || "1").trim() !== "0";

  let routeResult = preferRoutes
    ? await optimizeWithGoogleRoutesApi({
        key,
        origin,
        destination,
        waypointsForApi,
      })
    : await optimizeWithGoogleDirectionsLegacy({
        key,
        origin,
        destination,
        waypointsForApi,
      });

  if (
    !routeResult.ok &&
    preferRoutes &&
    shouldTryRoutesAfterDirectionsError(routeResult.error, routeResult.status)
  ) {
    routeResult = await optimizeWithGoogleRoutesApi({
      key,
      origin,
      destination,
      waypointsForApi,
    });
  }

  if (
    !routeResult.ok &&
    !preferRoutes &&
    shouldTryRoutesAfterDirectionsError(routeResult.error, routeResult.status)
  ) {
    routeResult = await optimizeWithGoogleRoutesApi({
      key,
      origin,
      destination,
      waypointsForApi,
    });
  }

  if (
    !routeResult.ok &&
    preferRoutes &&
    /routes api failed/i.test(String(routeResult.error || ""))
  ) {
    routeResult = await optimizeWithGoogleDirectionsLegacy({
      key,
      origin,
      destination,
      waypointsForApi,
    });
  }

  if (!routeResult.ok) {
    return {
      ok: false,
      error: routeResult.error,
      status: routeResult.status,
      code: "optimize_failed",
    };
  }

  const orderedStops = buildOrderedStopsFromRoute({
    waypointsForApi,
    waypointOrder: routeResult.waypointOrder,
    roundTrip,
    hasDepot,
    sorted,
  });

  return {
    ok: true,
    orderedStops,
    waypointOrder: routeResult.waypointOrder,
    metrics: routeResult.metrics,
    provider: routeResult.provider,
    depot: hasDepot
      ? { lat: depotCoords.lat, lng: depotCoords.lng, address: depotCoords.address }
      : null,
    polyline: routeResult.polyline || null,
  };
}

export { formatLatLng };