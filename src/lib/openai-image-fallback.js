import "server-only";

const GENERATE_DEFAULTS = ["gpt-image-1", "gpt-image-1-mini", "dall-e-3", "dall-e-2"];
const EDIT_DEFAULTS = ["gpt-image-1", "gpt-image-1-mini", "dall-e-2"];

export function isMissingImageModelError(error) {
  const code = String(error?.code || error?.error?.code || "");
  const msg = String(error?.message || "").toLowerCase();
  return (
    code === "model_not_found" ||
    msg.includes("does not exist") ||
    msg.includes("invalid model") ||
    (msg.includes("model") && msg.includes("not found"))
  );
}

function shouldTryNextImageModel(error) {
  if (isMissingImageModelError(error)) return true;
  const msg = String(error?.message || "").toLowerCase();
  return (
    msg.includes("unknown parameter") ||
    msg.includes("unsupported") ||
    msg.includes("invalid file") ||
    msg.includes("response_format")
  );
}

function uniqueModels(candidates) {
  const envModel = String(process.env.OPENAI_IMAGE_MODEL || "").trim();
  const seen = new Set();
  const out = [];
  for (const raw of [envModel, ...candidates]) {
    const model = String(raw || "").trim();
    if (!model || seen.has(model)) continue;
    seen.add(model);
    out.push(model);
  }
  return out;
}

export function imageEditModelCandidates() {
  return uniqueModels(EDIT_DEFAULTS);
}

export function imageGenerateModelCandidates() {
  return uniqueModels(GENERATE_DEFAULTS);
}

async function dataUrlFromImageResponse(first) {
  if (!first) return "";
  if (first.b64_json) {
    return `data:image/png;base64,${first.b64_json}`;
  }
  if (first.url) {
    const imgRes = await fetch(String(first.url), { signal: AbortSignal.timeout(20_000) });
    const arr = await imgRes.arrayBuffer();
    const mime = imgRes.headers.get("content-type") || "image/png";
    const b64 = Buffer.from(arr).toString("base64");
    return `data:${mime};base64,${b64}`;
  }
  return "";
}

/**
 * Try images.edit across models your API key supports (dall-e-2, gpt-image-*).
 */
export async function runOpenAiImageEdit(client, { image, prompt, size = "1024x1024" }) {
  const models = imageEditModelCandidates();
  let lastError;

  for (const model of models) {
    try {
      const edit = await client.images.edit(
        { model, image, prompt, size },
        { timeout: 90_000 },
      );
      const dataUrl = await dataUrlFromImageResponse(edit?.data?.[0]);
      if (dataUrl) return { dataUrl, model };
    } catch (error) {
      lastError = error;
      if (shouldTryNextImageModel(error)) continue;
      throw error;
    }
  }

  throw lastError || new Error("No image edit model is available on this OpenAI account.");
}

/**
 * Try images.generate across models your API key supports.
 */
export async function runOpenAiImageGenerate(client, { prompt, size = "1024x1024" }) {
  const models = imageGenerateModelCandidates();
  let lastError;

  for (const model of models) {
    const baseBody = { model, prompt, size };
    try {
      try {
        const generated = await client.images.generate(
          { ...baseBody, response_format: "b64_json" },
          { timeout: 90_000 },
        );
        const dataUrl = await dataUrlFromImageResponse(generated?.data?.[0]);
        if (dataUrl) return { dataUrl, model };
      } catch (formatError) {
        if (!shouldTryNextImageModel(formatError)) throw formatError;
        const generated = await client.images.generate(baseBody, { timeout: 90_000 });
        const dataUrl = await dataUrlFromImageResponse(generated?.data?.[0]);
        if (dataUrl) return { dataUrl, model };
      }
    } catch (error) {
      lastError = error;
      if (shouldTryNextImageModel(error)) continue;
      throw error;
    }
  }

  throw lastError || new Error("No image generation model is available on this OpenAI account.");
}

export function humanizeOpenAiImageError(error, language = "en") {
  const spoken = String(language || "en").toLowerCase() === "es" ? "es" : "en";
  if (isMissingImageModelError(error)) {
    return spoken === "es"
      ? "Para diseñar sobre la foto y mandarla al cliente necesitas modelos de imagen en tu clave OpenAI (probamos dall-e-2 y gpt-image). Revisa facturación en platform.openai.com o conecta otra clave en Ajustes → Conecta tu IA."
      : "To design on the site photo and send it on the estimate, your OpenAI key needs image models (we tried dall-e-2 and gpt-image). Check billing at platform.openai.com or connect another key under Settings → Connect your AI.";
  }
  return String(error?.message || "Image request failed.").replace(/^\d+\s+/, "");
}