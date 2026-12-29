import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { captureSitePhotoForAddress } from "@/lib/estimate-visual-ai.js";
import {
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

function json(data, status = 200) {
  return Response.json(data, { status });
}

export async function POST(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, role } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const body = await request.json().catch(() => ({}));
    const result = await captureSitePhotoForAddress(body.address, {
      width: body.width,
      height: body.height,
    });
    if (!result.ok) {
      return json({ success: false, error: result.error }, 400);
    }
    return json({
      success: true,
      data: {
        sourceLabel: result.sourceLabel,
        dataUrl: result.dataUrl,
        lat: result.lat,
        lng: result.lng,
        attribution: result.attribution,
      },
    });
  } catch (error) {
    console.error("[api/estimates/visual/site-photo]", error);
    return json({ success: false, error: error.message }, 500);
  }
}