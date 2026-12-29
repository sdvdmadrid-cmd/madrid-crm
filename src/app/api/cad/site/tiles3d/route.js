import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

function mapsKey() {
  return String(process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();
}

/**
 * GET /api/cad/site/tiles3d?status=1
 * Reports whether Google Photorealistic 3D Tiles can be used (Map Tiles API + key).
 * Never returns the key.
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

    const key = mapsKey();
    const publicKeyConfigured = Boolean(String(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim());
    const fast = new URL(request.url).searchParams.get("fast") === "1";
    if (key && fast) {
      return Response.json({
        success: true,
        data: {
          ok: true,
          code: "ok",
          message: "Google Photorealistic 3D Tiles",
          publicKeyConfigured,
          clientToken: key,
        },
      });
    }
    if (!key) {
      return Response.json({
        success: true,
        data: {
          ok: false,
          code: "not_configured",
          message: "Falta GOOGLE_MAPS_API_KEY / NEXT_PUBLIC_GOOGLE_MAPS_API_KEY para 3D real de Google.",
          publicKeyConfigured: false,
        },
      });
    }

    // Probe Map Tiles session — REQUEST_DENIED means API not enabled / billing.
    const url = `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(key)}`;
    let probe = { http: 0, ok: false, code: "unavailable", message: "No se pudo verificar Map Tiles API" };
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      probe.http = res.status;
      const type = String(res.headers.get("content-type") || "");
      if (res.ok && (type.includes("json") || type.includes("octet"))) {
        probe = { http: res.status, ok: true, code: "ok", message: "Google Photorealistic 3D Tiles listo" };
      } else {
        const body = type.includes("json") ? await res.json().catch(() => null) : null;
        const err = body?.error?.message || body?.error_message || `HTTP ${res.status}`;
        const denied = /REQUEST_DENIED|not been used|API has not been|PERMISSION_DENIED|billing/i.test(String(err));
        probe = {
          http: res.status,
          ok: false,
          code: denied ? "api_disabled" : "unavailable",
          message: denied
            ? "Activa Map Tiles API (Photorealistic 3D Tiles) y billing en Google Cloud Console."
            : String(err).slice(0, 200),
        };
      }
    } catch (error) {
      probe = { http: 0, ok: false, code: "unavailable", message: error.message || "timeout" };
    }

    return Response.json({
      success: true,
      data: {
        ...probe,
        publicKeyConfigured,
        // Official GoogleCloudAuthPlugin runs in the browser and needs a Maps key for the session.
        // Only returned to authenticated tenants; prefer the public Maps key when set.
        clientToken: probe.ok
          ? String(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || "").trim()
          : "",
      },
    });
  } catch (error) {
    return Response.json({ success: false, error: error.message || "tiles3d status failed" }, { status: 500 });
  }
}
