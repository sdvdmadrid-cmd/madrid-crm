import "server-only";

import OpenAI from "openai";
import { pickLocalModel } from "@/lib/local-ai-model";

const DEFAULT_BASE_URL = "http://127.0.0.1:11434/v1";
const DEFAULT_MODEL = "qwen2.5:3b";

let cachedClient = null;
let cachedKey = "";

function localBaseUrl() {
  return String(process.env.LOCAL_AI_BASE_URL || DEFAULT_BASE_URL)
    .trim()
    .replace(/\/$/, "");
}

function localRoot(baseUrl) {
  return baseUrl.replace(/\/v1$/, "");
}

function getCachedLocalClient(baseUrl) {
  if (cachedClient && cachedKey === baseUrl) return cachedClient;
  cachedClient = new OpenAI({
    apiKey: String(process.env.LOCAL_AI_API_KEY || "ollama").trim() || "ollama",
    baseURL: baseUrl,
    maxRetries: 0,
  });
  cachedKey = baseUrl;
  return cachedClient;
}

/**
 * Local OpenAI-compatible brain (Ollama). Null when it is off or the model is not installed.
 * OpenAI stays the fallback. Image generation and the rest of FieldBase do not use this.
 */
export async function resolveLocalAi() {
  if (String(process.env.LOCAL_AI_ENABLED || "").trim().toLowerCase() === "false") {
    return null;
  }

  const baseUrl = localBaseUrl();
  const wanted = String(process.env.LOCAL_AI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;

  try {
    const response = await fetch(`${localRoot(baseUrl)}/api/tags`, {
      signal: AbortSignal.timeout(800),
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const names = (payload?.models || []).map((model) => model?.name);
    const model = pickLocalModel(names, wanted);
    if (!model) return null;
    return { client: getCachedLocalClient(baseUrl), model, brain: "local" };
  } catch {
    return null;
  }
}
