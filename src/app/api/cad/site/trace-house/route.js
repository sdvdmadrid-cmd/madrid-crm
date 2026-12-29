import { cadFeatureDisabledResponse } from "@/lib/cad-access";
import { fetchSatelliteImage } from "@/lib/cad-satellite";
import { parseVisionHouseResponse } from "@/lib/cad-trace-house-ai";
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
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error("trace_json_parse_failed");
  }
}

/**
 * POST /api/cad/site/trace-house
 * Body: { lat, lng, zoom?, source?, maptype?, site: { x,y,widthIn,heightIn } }
 * Uses OpenAI vision on the satellite photo to outline the main house roof.
 */
export async function POST(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const disabled = await cadFeatureDisabledResponse();
    if (disabled) return disabled;

    const context = await getAuthenticatedTenantContext(request);
    const blocked = getSubscriptionBlockedResponse(context);
    if (blocked) return blocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();

    const apiKey = String(process.env.OPENAI_API_KEY || "").trim();
    if (!apiKey) {
      return Response.json(
        { success: false, code: "no_openai", error: "Falta OPENAI_API_KEY para trazar la casa con IA." },
        { status: 409 },
      );
    }

    const body = await request.json().catch(() => ({}));
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return Response.json({ success: false, error: "Faltan coordenadas del sitio" }, { status: 400 });
    }

    const source = body.source === "esri" ? "esri" : body.source === "generated" ? "generated" : "google";
    const maptype = body.maptype === "hybrid" ? "hybrid" : "satellite";
    const photo = await fetchSatelliteImage(lat, lng, { source, maptype, zoom: body.zoom });
    if (!photo.ok) {
      return Response.json(
        { success: false, code: photo.code || "photo_failed", error: photo.message || "No se pudo obtener la foto aérea" },
        { status: photo.code === "not_configured" ? 409 : 502 },
      );
    }

    const site = {
      x: Number(body.site?.x) || 0,
      y: Number(body.site?.y) || 0,
      widthIn: Number(body.site?.widthIn) || Number(body.widthIn) || 2400,
      heightIn: Number(body.site?.heightIn) || Number(body.heightIn) || 1600,
      lat,
      lng,
      zoom: Number(photo.zoom || body.zoom) || 20,
    };

    const mime = photo.mime || "image/jpeg";
    const b64 = Buffer.from(photo.buffer).toString("base64");
    const dataUrl = `data:${mime};base64,${b64}`;

    const { getOpenAiClient } = await import("@/lib/openai-client");
    const client = getOpenAiClient();
    const model = String(process.env.OPENAI_VISION_MODEL || process.env.OPENAI_MODEL || "gpt-4o").trim();

    const completion = await client.chat.completions.create({
      model,
      temperature: 0,
      max_tokens: 800,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'You are a surveying assistant for landscaping CAD. Outline ONLY the MAIN HOUSE roof footprint (structure nearest image center). Reply JSON only: {"house":[{"u":0.0,"v":0.0},...],"buildingType":"house","stories":1,"roofType":"flat","roofColor":"#rrggbb","sidingColor":"#rrggbb","confidence":0.0}. Rules: (1) Every vertex must sit on a visible roof-edge pixel — hug the eaves tightly, not a loose box. (2) Follow L/U/T shapes and include an attached garage when it shares the roof mass. (3) Exclude yard, driveway, patio, pool, sidewalk, trees, cars, fences, and neighbor roofs. (4) 4–16 vertices, clockwise, no duplicate closing point. (5) u,v are fractions of THIS image (0=left/top, 1=right/bottom). (6) roofColor = dominant shingle/tile color; sidingColor ≈ wall. (7) confidence 0–1 (use <0.45 if the roof is obscured). Never invent a rectangle when the roof is irregular.',
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Trace the main house roof footprint at ~${lat.toFixed(5)}, ${lng.toFixed(5)}. Return tight roof-edge u/v fractions for THIS photo only.`,
            },
            { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
          ],
        },
      ],
    });

    const raw = String(completion.choices?.[0]?.message?.content || "").trim();
    const json = parseAssistJson(raw);
    const candidate = parseVisionHouseResponse(json, site);
    if (!candidate) {
      return Response.json(
        {
          success: false,
          code: "no_house",
          error: "La IA no pudo delimitar la casa en la foto. Traza a mano o reintenta.",
          raw: typeof json === "object" ? { confidence: json?.confidence } : undefined,
        },
        { status: 422 },
      );
    }

    return Response.json({
      success: true,
      data: {
        ...candidate,
        attribution: photo.attribution,
        photoSource: photo.source,
        zoom: photo.zoom,
        widthPx: photo.widthPx,
        heightPx: photo.heightPx,
      },
    });
  } catch (error) {
    return Response.json(
      { success: false, code: "unavailable", error: error.message || "No se pudo trazar la casa con IA" },
      { status: 500 },
    );
  }
}
