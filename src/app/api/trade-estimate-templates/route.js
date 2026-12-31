import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { generateEstimateDraftFromText } from "@/lib/ai-estimate-draft";
import { isPlatformFeatureEnabled } from "@/lib/platform-feature-flags";
import {
  computeTradeEstimate,
  listTradeEstimateTemplates,
} from "@/lib/trade-estimate-templates-core.js";
import { getCompanyProfileByTenant } from "@/lib/company-profile-store.js";
import { resolveTradeProfessionKey } from "@/lib/trade-profession.js";
import {
  canRead,
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export async function GET(request) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();

    const profile = await getCompanyProfileByTenant({
      tenantId: context.tenantDbId,
    });
    const prefs = profile?.serviceCatalogPreferences || {};

    return Response.json({
      success: true,
      data: {
        templates: listTradeEstimateTemplates(),
        tradeProfession: (() => {
          const raw = prefs.tradeProfession || profile?.businessType || "";
          return raw ? resolveTradeProfessionKey(raw) : "";
        })(),
        starterEstimateId: prefs.tradeStarterEstimateId || null,
      },
    });
  } catch (error) {
    console.error("[api/trade-estimate-templates][GET]", error);
    return Response.json(
      { success: false, error: error.message || "Unable to load templates" },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  const csrfBlock = applyMutationCsrfGuard(request);
  if (csrfBlock) return csrfBlock;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canWrite(context.role)) return forbiddenResponse();

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || "calculate").toLowerCase();

    if (action === "calculate") {
      const tradeKey = String(body.tradeKey || "").trim();
      const result = computeTradeEstimate(tradeKey, body.inputs || {});
      return Response.json({ success: true, data: result });
    }

    if (action === "ai_suggest") {
      const tradeKey = String(body.tradeKey || "").trim();
      const enabled = await isPlatformFeatureEnabled("feature_ai_estimate", true);
      if (!enabled) {
        return Response.json(
          { success: false, error: "AI estimate assistant is disabled" },
          { status: 403 },
        );
      }
      const calc = computeTradeEstimate(tradeKey, body.inputs || {});
      const prompt = [
        `Trade: ${tradeKey}`,
        body.prompt || "Suggest reasonable unit prices and a short scope note for this takeoff.",
        `Computed takeoff: ${JSON.stringify(calc.inputs)}`,
        `Line items: ${calc.services.map((s) => s.name).join(", ")}`,
      ].join("\n");

      const result = await generateEstimateDraftFromText({
        request,
        tenantId: context.tenantDbId,
        userId: context.userId,
        prompt,
        feature: "trade_estimate_template",
      });

      return Response.json({
        success: true,
        data: {
          calculation: calc,
          ai: result?.draft || null,
          source: result?.source || "none",
        },
      });
    }

    return Response.json(
      { success: false, error: "Unknown action" },
      { status: 400 },
    );
  } catch (error) {
    console.error("[api/trade-estimate-templates][POST]", error);
    return Response.json(
      { success: false, error: error.message || "Request failed" },
      { status: error.message?.includes("No estimate template") ? 400 : 500 },
    );
  }
}