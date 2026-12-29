import "server-only";

import { toFile } from "openai/uploads";
import { geocodeAddress } from "@/lib/cad-satellite.js";
import {
  fetchStreetViewImage,
  streetViewMetadata,
} from "@/lib/cad-site-osm.js";
import { fetchSatelliteImage } from "@/lib/cad-satellite.js";
import { resolveOpenAiClient } from "@/lib/openai-client.js";
import { runAiCompletion } from "@/lib/ai-service.js";
import {
  humanizeOpenAiImageError,
  runOpenAiImageEdit,
  runOpenAiImageGenerate,
} from "@/lib/openai-image-fallback.js";

function bufferToDataUrl(buffer, mime = "image/jpeg") {
  const b64 = Buffer.from(buffer).toString("base64");
  return `data:${mime};base64,${b64}`;
}

export async function captureSitePhotoForAddress(address, options = {}) {
  const query = String(address || "").trim();
  const width = Math.min(Math.max(Number(options.width) || 1280, 400), 1280);
  const height = Math.min(Math.max(Number(options.height) || 720, 240), 720);
  if (!query) {
    return { ok: false, error: "Service address is required." };
  }

  const geo = await geocodeAddress(query);
  if (!geo?.lat || !geo?.lng) {
    return { ok: false, error: "Could not find that address on the map." };
  }

  const meta = await streetViewMetadata(geo.lat, geo.lng);
  if (meta?.ok) {
    const shot = await fetchStreetViewImage({
      lat: geo.lat,
      lng: geo.lng,
      panoId: meta.panoId,
      heading: meta.heading,
      pitch: 5,
      width,
      height,
    });
    if (shot?.ok && shot.buffer) {
      return {
        ok: true,
        sourceLabel: "street_view",
        lat: geo.lat,
        lng: geo.lng,
        dataUrl: bufferToDataUrl(shot.buffer, shot.mime || "image/jpeg"),
        attribution: meta.copyright || "© Google",
      };
    }
  }

  const sat = await fetchSatelliteImage(geo.lat, geo.lng, { source: "google" });
  if (sat?.ok && sat.buffer) {
    return {
      ok: true,
      sourceLabel: "satellite",
      lat: geo.lat,
      lng: geo.lng,
      dataUrl: bufferToDataUrl(sat.buffer, sat.mime || "image/jpeg"),
      attribution: "© Google",
    };
  }

  return {
    ok: false,
    error:
      meta?.message ||
      "No Street View or satellite photo for this address. Upload a photo instead.",
  };
}

async function describeSiteForMockup({ request, tenantId, userId, dataUrl }) {
  const ai = await runAiCompletion({
    request,
    tenantId,
    userId,
    feature: "estimate_visual_describe",
    modelTier: "mini",
    maxTokens: 180,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "Describe this property in 2 short sentences for a renovation mockup (facade, yard, materials). English only.",
          },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
  });
  return String(ai?.text || "").trim();
}

export async function enhanceSitePhotoWithPrompt({
  request,
  tenantId,
  userId,
  sourceImageDataUrl,
  prompt,
}) {
  const userPrompt = String(prompt || "").trim();
  const source = String(sourceImageDataUrl || "").trim();
  if (!source.startsWith("data:image/")) {
    throw new Error("Site photo is required.");
  }
  if (!userPrompt) {
    throw new Error("Describe the change you want to show the customer.");
  }

  const client = await resolveOpenAiClient({ tenantId });
  const description = await describeSiteForMockup({
    request,
    tenantId,
    userId,
    dataUrl: source,
  });

  const match = source.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error("Invalid source image.");
  const buffer = Buffer.from(match[2], "base64");

  const fullPrompt = [
    "Photorealistic property renovation mockup for a contractor estimate.",
    `Customer request: ${userPrompt}`,
    description ? `Scene: ${description}` : "",
    "Keep the same camera angle and house position. No text, no watermarks, no logos.",
  ]
    .filter(Boolean)
    .join(" ");

  let resultDataUrl = "";
  let lastImageError = null;
  const file = await toFile(buffer, "site.jpg", { type: match[1] });

  try {
    const edited = await runOpenAiImageEdit(client, {
      image: file,
      prompt: fullPrompt,
      size: "1024x1024",
    });
    resultDataUrl = edited.dataUrl;
  } catch (editError) {
    lastImageError = editError;
    console.warn("[estimate-visual-ai] images.edit failed, falling back to generate", editError?.message);
  }

  if (!resultDataUrl) {
    try {
      const generated = await runOpenAiImageGenerate(client, {
        prompt: `${fullPrompt} Wide exterior photo.`,
        size: "1024x1024",
      });
      resultDataUrl = generated.dataUrl;
    } catch (generateError) {
      lastImageError = generateError;
    }
  }

  if (!resultDataUrl) {
    const msg = humanizeOpenAiImageError(
      lastImageError || new Error("AI did not return an image."),
      /\b(cambia|agrega|patio|driveway|foto)\b/i.test(userPrompt) ? "es" : "en",
    );
    throw new Error(msg);
  }

  return {
    resultImageDataUrl: resultDataUrl,
    prompt: userPrompt,
  };
}