import QRCode from "qrcode";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  disconnectTenantAi,
  getTenantAiConnectStatus,
  rotateTenantAiPairingCode,
  saveTenantAiCredential,
  TENANT_AI_PROVIDERS,
} from "@/lib/tenant-ai-connect.js";
import { invalidateTenantOpenAiClient } from "@/lib/openai-client.js";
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

function resolveAppOrigin(request) {
  const fromEnv = (process.env.APP_URL || process.env.APP_BASE_URL || "").replace(
    /\/$/,
    "",
  );
  if (fromEnv) return fromEnv;
  try {
    return new URL(request.url).origin;
  } catch {
    return "http://localhost:3000";
  }
}

async function buildQr({ request, pairingCode }) {
  const origin = resolveAppOrigin(request);
  const connectUrl = new URL("/connect-ai", origin);
  if (pairingCode) {
    connectUrl.searchParams.set("code", pairingCode.replace(/^FB-/, ""));
  }
  const dataUrl = await QRCode.toDataURL(connectUrl.toString(), {
    margin: 1,
    width: 256,
    errorCorrectionLevel: "M",
  });
  return { connectUrl: connectUrl.toString(), qrDataUrl: dataUrl };
}

export async function GET(request) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const status = await getTenantAiConnectStatus(tenantDbId);
    const qr = await buildQr({ request, pairingCode: status.pairingCode });
    return json({
      success: true,
      data: {
        ...status,
        providers: TENANT_AI_PROVIDERS,
        ...qr,
      },
    });
  } catch (error) {
    console.error("[api/settings/ai-connect][GET]", error);
    return json({ success: false, error: error.message }, 500);
  }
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
    const action = String(body.action || "save").toLowerCase();

    if (action === "disconnect") {
      const status = await disconnectTenantAi(tenantDbId, userId);
      invalidateTenantOpenAiClient(tenantDbId);
      return json({ success: true, data: status });
    }

    if (action === "rotate_code") {
      const pairingCode = await rotateTenantAiPairingCode(tenantDbId, userId);
      const status = await getTenantAiConnectStatus(tenantDbId);
      const qr = await buildQr({ request, pairingCode });
      return json({ success: true, data: { ...status, pairingCode, ...qr } });
    }

    const status = await saveTenantAiCredential({
      tenantId: tenantDbId,
      userId,
      provider: body.provider,
      apiKey: body.apiKey,
      baseUrl: body.baseUrl,
      model: body.model,
    });
    invalidateTenantOpenAiClient(tenantDbId);
    const qr = await buildQr({ request, pairingCode: status.pairingCode });
    return json({ success: true, data: { ...status, ...qr } });
  } catch (error) {
    console.error("[api/settings/ai-connect][POST]", error);
    return json({ success: false, error: error.message }, 400);
  }
}