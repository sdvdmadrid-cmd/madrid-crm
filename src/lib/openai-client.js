import "server-only";

import OpenAI from "openai";
import { resolveTenantOpenAiConfig } from "@/lib/tenant-ai-connect.js";

let cachedPlatformClient = null;
/** @type {Map<string, import("openai").default>} */
const tenantClientCache = new Map();

export function getOpenAiClient() {
  if (cachedPlatformClient) return cachedPlatformClient;

  const apiKey = String(process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  cachedPlatformClient = new OpenAI({
    apiKey,
    maxRetries: 0,
  });

  return cachedPlatformClient;
}

/**
 * Platform key fallback when the tenant has not connected their own AI.
 */
export async function resolveOpenAiClient({ tenantId } = {}) {
  const tenantKey = String(tenantId || "").trim();
  if (tenantKey) {
    const cached = tenantClientCache.get(tenantKey);
    if (cached) return cached;
    const config = await resolveTenantOpenAiConfig(tenantKey);
    if (config?.apiKey) {
      const client = new OpenAI({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        maxRetries: 0,
      });
      tenantClientCache.set(tenantKey, client);
      return client;
    }
  }
  return getOpenAiClient();
}

export function invalidateTenantOpenAiClient(tenantId) {
  tenantClientCache.delete(String(tenantId || "").trim());
}
