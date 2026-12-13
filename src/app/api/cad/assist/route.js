import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { mergeCadAssist, parseCadIntent } from "@/lib/cad-assist-intent";
import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  let message = "";
  try {
    const disabled = await cadFeatureDisabledResponse();
    if (disabled) return disabled;

    const context = await getAuthenticatedTenantContext(request);
    const blocked = getSubscriptionBlockedResponse(context);
    if (blocked) return blocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();

    const body = await request.json().catch(() => ({}));
    message = String(body.message || "").slice(0, 500);
    const snapshot = body.snapshot && typeof body.snapshot === "object" ? body.snapshot : {};

    const fallback = parseCadIntent(message, snapshot);
    const apiKey = String(process.env.OPENAI_API_KEY || "").trim();
    if (!apiKey) {
      return Response.json({ success: true, data: { ...fallback, source: "rules" } });
    }

    const { getOpenAiClient } = await import("@/lib/openai-client");
    const client = getOpenAiClient();
    const completion = await client.chat.completions.create({
      model: String(process.env.OPENAI_MODEL || "gpt-4o-mini").trim(),
      temperature: 0.1,
      max_tokens: 500,
      messages: [
        {
          role: "system",
          content:
            'You are the FieldBase outdoor CAD agent (OpenAI). The user speaks Spanish or English. Always do the work; do not refuse. Reply JSON only: {"reply":"short Spanish of what you are drawing","actions":[...]}. Action types: load_site (query:address), draw_house, patio_back (widthFt,depthFt), patio_free (widthFt,depthFt for a free patio when no house), fire_pit, walk (lengthFt,widthFt), tree (count), zoom_in, zoom_out, fit, undo. Combine actions in one turn. "patio 24x24" without house → patio_free. "patio atrás" / arrimar → patio_back. zoom/acercar mapa → zoom_in. Never return empty actions when they asked to draw.',
        },
        {
          role: "user",
          content: `Snapshot: ${JSON.stringify(snapshot)}\nPedido: ${message}`,
        },
      ],
    });
    const raw = String(completion.choices?.[0]?.message?.content || "").trim();
    const json = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ""));
    const merged = mergeCadAssist(fallback, json);
    return Response.json({
      success: true,
      data: {
        reply: merged.reply,
        actions: merged.actions,
        source: "ai",
      },
    });
  } catch {
    return Response.json({ success: true, data: { ...parseCadIntent(message), source: "rules" } });
  }
}
