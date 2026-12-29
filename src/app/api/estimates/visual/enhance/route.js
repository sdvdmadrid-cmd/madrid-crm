import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { enhanceSitePhotoWithPrompt } from "@/lib/estimate-visual-ai.js";
import { normalizeVisualProposal } from "@/lib/estimate-notes.js";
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
    const { authenticated, tenantDbId, userId, role } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const body = await request.json().catch(() => ({}));
    const sourceImageDataUrl = String(body.sourceImageDataUrl || body.dataUrl || "").trim();
    const prompt = String(body.prompt || "").trim();

    const enhanced = await enhanceSitePhotoWithPrompt({
      request,
      tenantId: tenantDbId,
      userId,
      sourceImageDataUrl,
      prompt,
    });

    const visualProposal = normalizeVisualProposal({
      prompt: enhanced.prompt,
      sourceImageDataUrl,
      resultImageDataUrl: enhanced.resultImageDataUrl,
      sourceLabel: body.sourceLabel || "street_view",
      createdAt: new Date().toISOString(),
    });

    return json({ success: true, data: visualProposal });
  } catch (error) {
    console.error("[api/estimates/visual/enhance]", error);
    return json({ success: false, error: error.message }, 500);
  }
}