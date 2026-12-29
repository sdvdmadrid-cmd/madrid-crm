/**
 * Pure helpers for Google Directions waypoint optimization (no fetch).
 */

export const MAX_OPTIMIZE_WAYPOINTS = 23;

export function formatLatLng(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return "";
  return `${la},${ln}`;
}

export function encodeWaypoint(stop) {
  if (!stop || typeof stop !== "object") return "";
  const coords = formatLatLng(stop.lat, stop.lng);
  if (coords) return coords;
  const address = String(stop.address || stop.location || "").trim();
  return address;
}

/**
 * @param {{ origin: object, destination: object, waypoints: object[], optimize?: boolean }} params
 */
export function buildDirectionsRequestParams({ origin, destination, waypoints, optimize = true }) {
  const originEnc = encodeWaypoint(origin);
  const destEnc = encodeWaypoint(destination);
  const parts = (waypoints || [])
    .map(encodeWaypoint)
    .filter(Boolean)
    .slice(0, MAX_OPTIMIZE_WAYPOINTS);
  if (!originEnc || !destEnc || !parts.length) {
    return { ok: false, error: "Need origin, destination, and at least one stop." };
  }
  const prefix = optimize ? "optimize:true|" : "";
  return {
    ok: true,
    params: {
      origin: originEnc,
      destination: destEnc,
      waypoints: `${prefix}${parts.join("|")}`,
    },
  };
}

export function reorderStopsByWaypointOrder(stops, waypointOrder) {
  const list = Array.isArray(stops) ? stops : [];
  const order = Array.isArray(waypointOrder) ? waypointOrder : [];
  if (!order.length) return [...list];
  return order
    .filter((i) => Number.isInteger(i) && i >= 0 && i < list.length)
    .map((i) => list[i]);
}

export function sumRouteLegMetrics(legs) {
  let distanceMeters = 0;
  let durationSeconds = 0;
  for (const leg of legs || []) {
    distanceMeters += Number(leg?.distance?.value || 0);
    durationSeconds += Number(leg?.duration?.value || 0);
  }
  return { distanceMeters, durationSeconds };
}

/** Google Maps turn-by-turn URL for an ordered list of addresses/coords. */
export function buildGoogleMapsDirectionsUrl(stops, { roundTrip = false } = {}) {
  const enc = (stops || []).map(encodeWaypoint).filter(Boolean);
  if (enc.length < 2) return "";
  const origin = enc[0];
  const destination = roundTrip ? enc[0] : enc[enc.length - 1];
  const middle = roundTrip ? enc.slice(1) : enc.slice(1, -1);
  const params = new URLSearchParams({
    api: "1",
    origin,
    destination,
    travelmode: "driving",
  });
  if (middle.length) {
    params.set("waypoints", middle.join("|"));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function formatDriveDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m} min`;
}

export function resolveStoredStopCoordinates(stop) {
  const lat = stop?.lat ?? stop?.latitude;
  const lng = stop?.lng ?? stop?.longitude;
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    return {
      ok: true,
      lat: Number(lat),
      lng: Number(lng),
      address: String(stop.address || stop.location || "").trim(),
    };
  }
  const label = stop.label || stop.clientName || stop.location || stop.id || "Visit";
  return {
    ok: false,
    error: `“${label}” is missing map coordinates. Edit the appointment and re-select the address from suggestions.`,
  };
}

export function formatDriveDistance(meters) {
  const m = Math.max(0, Number(meters) || 0);
  const miles = m / 1609.344;
  if (miles < 0.1) return `${Math.round(m)} m`;
  return `${miles.toFixed(1)} mi`;
}