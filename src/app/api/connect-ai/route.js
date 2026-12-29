import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  connectAiWithPairingCode,
  TENANT_AI_PROVIDERS,
} from "@/lib/tenant-ai-connect.js";
import { getRequestIp } from "@/lib/rate-limit";
import { invalidateTenantOpenAiClient } from "@/lib/openai-client.js";

export const dynamic = "force-dynamic";

const memoryHits = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_IP = 12;

function rateLimited(ip) {
  const key = String(ip || "unknown");
  const now = Date.now();
  const row = memoryHits.get(key);
  if (!row || now - row.started > WINDOW_MS) {
    memoryHits.set(key, { started: now, count: 1 });
    return false;
  }
  row.count += 1;
  return row.count > MAX_PER_IP;
}

function json(data, status = 200) {
  return Response.json(data, { status });
}

export async function GET() {
  return json({
    success: true,
    data: {
      providers: TENANT_AI_PROVIDERS,
      universalPath: "/connect-ai",
    },
  });
}

export async function POST(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  const ip = getRequestIp(request);
  if (rateLimited(ip)) {
    return json({ success: false, error: "Too many attempts. Try again later." }, 429);
  }

  try {
    const body = await request.json().catch(() => ({}));
    const status = await connectAiWithPairingCode({
      pairingCode: body.pairingCode || body.code,
      provider: body.provider,
      apiKey: body.apiKey,
      baseUrl: body.baseUrl,
      model: body.model,
    });
    invalidateTenantOpenAiClient(status.tenantId);
    const { tenantId: _omit, ...publicStatus } = status;
    void _omit;
    return json({
      success: true,
      data: publicStatus,
      message: "AI connected to your company in FieldBase.",
    });
  } catch (error) {
    const code = error?.code || null;
    return json(
      {
        success: false,
        error: error.message || "Connect failed",
        code,
      },
      code === "INVALID_CODE" ? 404 : 400,
    );
  }
}