import "server-only";

import { enhanceSitePhotoWithPrompt } from "@/lib/estimate-visual-ai.js";
import { humanizeOpenAiImageError } from "@/lib/openai-image-fallback.js";

function replyLanguage(message, fallback = "en") {
  const text = String(message || "");
  if (
    /[áéíóúñ¿¡]/i.test(text) ||
    /\b(haz|hazme|agrega|añade|foto|imagen|patio|techo|mas grande|más grande)\b/i.test(text)
  ) {
    return "es";
  }
  return fallback === "es" ? "es" : "en";
}

function wantsLargerPhoto(message) {
  return /\b(mas grande|más grande|más\s+grande|agrand|enlarge|expand|bigger|larger|full\s*screen|pantalla completa|ver grande)\b/i.test(
    String(message || ""),
  );
}

function wantsSmallerPhoto(message) {
  return /\b(mas chica|más chica|smaller|reduce|shrink)\b/i.test(String(message || ""));
}

function looksLikeImageEdit(message) {
  const text = String(message || "").trim();
  if (!text) return false;
  if (wantsLargerPhoto(text) || wantsSmallerPhoto(text)) return false;
  return (
    text.length >= 8 ||
    /\b(agrega|añade|add|pon|put|camb|change|mockup|patio|techo|roof|siding|landscape|jardin|jardín|walkway|camino|driveway|edit|muestra|show|dibuj|draw|remodel)\b/i.test(
      text,
    )
  );
}

function pickSourceImage(snapshot = {}) {
  return (
    String(snapshot.resultImageDataUrl || "").trim() ||
    String(snapshot.sourceImageDataUrl || "").trim() ||
    String(snapshot.sitePhoto || "").trim()
  );
}

/**
 * Maps & Earth page assistant — photo sizing + AI mockup on the site screenshot.
 */
export async function runMapsVisualAssist({
  request,
  tenantId,
  userId,
  message,
  snapshot = {},
}) {
  const spoken = replyLanguage(message);
  const text = String(message || "").trim();
  if (!text) {
    return { handled: false };
  }

  const sourceImage = pickSourceImage(snapshot);
  const hasPhoto = sourceImage.startsWith("data:image/");

  if (wantsLargerPhoto(text)) {
    return {
      handled: true,
      answer:
        spoken === "es"
          ? "Listo — agrandé la foto en la pantalla."
          : "Done — I expanded the photo on screen.",
      actions: [{ type: "maps.setPhotoExpanded", payload: { expanded: true } }],
      summaries: [spoken === "es" ? "Foto en vista grande" : "Large photo view"],
      source: "maps_visual_assist",
    };
  }

  if (wantsSmallerPhoto(text)) {
    return {
      handled: true,
      answer:
        spoken === "es"
          ? "Reducí el tamaño de la foto."
          : "I made the photo view smaller.",
      actions: [{ type: "maps.setPhotoExpanded", payload: { expanded: false } }],
      summaries: [spoken === "es" ? "Vista normal" : "Normal photo view"],
      source: "maps_visual_assist",
    };
  }

  if (!hasPhoto) {
    if (looksLikeImageEdit(text) || wantsLargerPhoto(text)) {
      return {
        handled: true,
        answer:
          spoken === "es"
            ? "Primero toca **Foto calle/satélite aquí** (o sube una foto) y luego dime el cambio."
            : "Load a **street/satellite photo** (or upload one) first, then tell me what to change.",
        actions: [],
        summaries: [],
        source: "maps_visual_assist",
      };
    }
    return { handled: false };
  }

  if (!looksLikeImageEdit(text)) {
    return { handled: false };
  }

  try {
    const enhanced = await enhanceSitePhotoWithPrompt({
      request,
      tenantId,
      userId,
      sourceImageDataUrl: String(snapshot.sourceImageDataUrl || snapshot.sitePhoto || sourceImage).trim(),
      prompt: text,
    });
    return {
      handled: true,
      answer:
        spoken === "es"
          ? "Generé una vista previa con tus cambios en la foto. Revísala abajo; si quieres otra cosa, dímelo."
          : "I generated a preview with your changes on the site photo. Check it below — tell me if you want another version.",
      actions: [
        {
          type: "maps.setVisualResult",
          payload: {
            resultImageDataUrl: enhanced.resultImageDataUrl,
            prompt: enhanced.prompt,
          },
        },
        { type: "maps.setPhotoExpanded", payload: { expanded: true } },
      ],
      summaries: [spoken === "es" ? "Mockup IA aplicado" : "AI mockup applied"],
      source: "maps_visual_assist",
    };
  } catch (error) {
    return {
      handled: true,
      answer: humanizeOpenAiImageError(error, spoken),
      actions: [],
      summaries: [],
      source: "maps_visual_assist",
    };
  }
}