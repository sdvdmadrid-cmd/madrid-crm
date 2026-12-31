const EARTH_RADIUS_M = 6_371_000;

export const GEOFENCE_STATUS = {
  OK: "ok",
  OUTSIDE: "outside",
  MISSING_GPS: "missing_gps",
  DISABLED: "disabled",
  NOT_CONFIGURED: "not_configured",
};

export function parseWorkGeofence(settings = {}) {
  const metadata =
    settings.metadata && typeof settings.metadata === "object"
      ? settings.metadata
      : {};
  const raw =
    settings.workGeofence && typeof settings.workGeofence === "object"
      ? settings.workGeofence
      : metadata.workGeofence && typeof metadata.workGeofence === "object"
        ? metadata.workGeofence
        : {};

  const enabled = Boolean(raw.enabled);
  const latitude = Number(raw.latitude);
  const longitude = Number(raw.longitude);
  const radiusMeters = Number(raw.radiusMeters ?? raw.radius ?? 0);
  const label = String(raw.label || raw.address || "").trim();

  const configured =
    enabled &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Number.isFinite(radiusMeters) &&
    radiusMeters > 0;

  return {
    enabled,
    configured,
    latitude,
    longitude,
    radiusMeters,
    label,
  };
}

export function normalizePunchGps(input = {}) {
  if (input == null) return null;
  const gps = input.gps && typeof input.gps === "object" ? input.gps : input;
  const lat = Number(gps.lat ?? gps.latitude);
  const lng = Number(gps.lng ?? gps.longitude);
  const accuracy = Number(gps.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return {
    lat,
    lng,
    accuracy: Number.isFinite(accuracy) ? accuracy : null,
    capturedAt: gps.capturedAt || new Date().toISOString(),
  };
}

export function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

const NO_LOCATION_REASONS = new Set(["denied", "unavailable", "timeout", "unsupported"]);

/** Why a punch has no location. Anything else a client sends is dropped. */
export function normalizeNoLocationReason(value) {
  const reason = String(value || "").toLowerCase();
  return NO_LOCATION_REASONS.has(reason) ? reason : "unknown";
}

/**
 * Describes where a punch was made. It never decides whether the punch is accepted.
 * @returns {{ status: string, distanceMeters: number|null, warning: string|null }}
 */
export function evaluatePunchGeofence(settings = {}, gpsInput = null) {
  const fence = parseWorkGeofence(settings);
  const gps = normalizePunchGps(gpsInput);

  if (!fence.configured) {
    return {
      status: fence.enabled ? GEOFENCE_STATUS.NOT_CONFIGURED : GEOFENCE_STATUS.DISABLED,
      distanceMeters: null,
      warning: null,
    };
  }

  if (!gps) {
    return {
      status: GEOFENCE_STATUS.MISSING_GPS,
      distanceMeters: null,
      warning: "No location was recorded for this punch.",
    };
  }

  const distanceMeters = haversineDistanceMeters(
    gps.lat,
    gps.lng,
    fence.latitude,
    fence.longitude,
  );

  if (distanceMeters > fence.radiusMeters) {
    return {
      status: GEOFENCE_STATUS.OUTSIDE,
      distanceMeters,
      warning: `Punch location is outside the work area (${Math.round(distanceMeters)} m from site, limit ${Math.round(fence.radiusMeters)} m).`,
    };
  }

  return {
    status: GEOFENCE_STATUS.OK,
    distanceMeters,
    warning: null,
  };
}