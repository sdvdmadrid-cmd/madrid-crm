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

function parseAssistJson(raw) {
  const text = String(raw || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error("assist_json_parse_failed");
  }
}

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
      max_tokens: 900,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'You are the FieldBase outdoor CAD agent (OpenAI). The user speaks Spanish or English. Always do the work; do not refuse. Reply JSON only: {"reply":"short Spanish of what you are drawing","actions":[...]}. Action types: load_site (query:address), trace_house, show_3d (open the 3D view: aerial photo on the ground, house extruded), set_surface (target walk|patio|hardscape, material brick|porcelain|concrete|paver|flagstone — "cambia el ladrillo del sidewalk" = target walk, material brick), front_modern (modern front hardscape: porcelain landing, sidewalk past it, side beds — use for "hardscape enfrente moderno"), quote (user wants exact price, measurements and materials — the app computes the number, you only emit the action), trace_house (AI outlines the real house roof on the satellite photo and zooms in — use for "piratea/traza/delimita/detecta la casa", "casa sobre la foto"), draw_house (optional widthFt,depthFt for an exact footprint e.g. 40x28; buildingType house|garage|shed; stories 1|2; roofType gable|hip|flat; doorSide back|front|left|right adds a door — use when they give exact feet), add_door (kind door|slider|window|garage, side back|front|left|right), add_deck (widthFt,depthFt,side,atDoor:true to attach to that side\'s door,heightIn), add_bed (garden/planting bed: widthFt,depthFt,side), walk_door (side:"front" = path from the door to the street, widthFt), patio_back (widthFt,depthFt,side), patio_free (widthFt,depthFt for a free patio when no house), fire_pit, walk (lengthFt,widthFt), tree (count), zoom_in, zoom_out, fit, undo. When they name an address and want that house, emit load_site + trace_house + show_3d, never draw_house. Prefer trace_house when a site photo exists and they want the real house outlined for landscaping. Emit quote whenever they ask for price, medidas or materials. Combine actions in one turn. "patio 24x24" without house → patio_free. "patio atrás" / arrimar → patio_back. zoom/acercar mapa → zoom_in. Never return empty actions when they asked to draw. Use double-quoted JSON keys/strings only; no trailing commas.',
        },
        {
          role: "user",
          content: `Snapshot: ${JSON.stringify(snapshot)}\nPedido: ${message}`,
        },
      ],
    });
    const raw = String(completion.choices?.[0]?.message?.content || "").trim();
    const json = parseAssistJson(raw);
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
