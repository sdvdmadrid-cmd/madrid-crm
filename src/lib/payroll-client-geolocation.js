/**
 * Browser geolocation for payroll punch (admin + portal).
 */
export async function capturePayrollPunchGps({
  timeoutMs = 8000,
  enableHighAccuracy = true,
} = {}) {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { gps: null, denied: true, error: "geolocation_unavailable" };
  }

  try {
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy,
        timeout: timeoutMs,
        maximumAge: 0,
      });
    });
    return {
      gps: {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
        capturedAt: new Date().toISOString(),
      },
      denied: false,
      error: null,
    };
  } catch (error) {
    return {
      gps: null,
      denied: true,
      error: error?.code != null ? String(error.code) : "denied",
    };
  }
}