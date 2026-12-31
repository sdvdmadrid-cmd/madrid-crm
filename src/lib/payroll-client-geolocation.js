const REASON_BY_CODE = { 1: "denied", 2: "unavailable", 3: "timeout" };

/**
 * Reads the location once, for a clock-in or clock-out. Never throws and never
 * waits long, because the punch is saved with or without a location.
 * @returns {Promise<{ gps: object|null, reason: string|null }>}
 */
export function capturePayrollPunchGps({ timeoutMs = 6000, overallMs = 8000 } = {}) {
  const geolocation = globalThis.navigator?.geolocation;
  if (!geolocation) return Promise.resolve({ gps: null, reason: "unsupported" });

  return new Promise((resolve) => {
    // The browser's own timeout does not run while its permission prompt is open.
    const timer = setTimeout(() => resolve({ gps: null, reason: "timeout" }), overallMs);
    const finish = (result) => {
      clearTimeout(timer);
      resolve(result);
    };
    try {
      geolocation.getCurrentPosition(
        ({ coords }) =>
          finish({
            gps: {
              lat: coords.latitude,
              lng: coords.longitude,
              accuracy: coords.accuracy,
              capturedAt: new Date().toISOString(),
            },
            reason: null,
          }),
        (error) => finish({ gps: null, reason: REASON_BY_CODE[error?.code] || "unavailable" }),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
      );
    } catch {
      finish({ gps: null, reason: "unavailable" });
    }
  });
}

/** Metadata to send with a punch. */
export async function readPunchMetadata() {
  const { gps, reason } = await capturePayrollPunchGps();
  return gps ? { gps } : { locationReason: reason };
}
