import "server-only";

import OpenAI from "openai";
import { resolveOpenAiClient } from "@/lib/openai-client";
import { resolveLocalAi } from "@/lib/local-ai";
import { externalAiFallbackAllowed } from "@/lib/ollama-policy";
import { resolveTenantOpenAiConfig, tenantUsesOwnAiKey } from "@/lib/tenant-ai-connect.js";
import { assistantMissingModelMessage } from "./assistant-language.js";

const MINI_MODEL = process.env.OPENAI_MODEL_DEFAULT || "gpt-4.1-mini";

/**
 * Local model first. A company-connected key is allowed because Connect your AI
 * is the product setting for the assistant. Platform OpenAI is used only when
 * AI_EXTERNAL_FALLBACK=true. Never send workspace chat off this computer otherwise.
 */
export async function resolveAssistantBrain({ tenantId } = {}) {
  const local = await resolveLocalAi();
  if (local?.client) {
    return {
      client: local.client,
      model: local.model,
      brain: "local",
    };
  }

  if (tenantId && (await tenantUsesOwnAiKey(tenantId))) {
    try {
      const config = await resolveTenantOpenAiConfig(tenantId);
      if (config?.apiKey) {
        const client = new OpenAI({
          apiKey: config.apiKey,
          baseURL: config.baseURL,
          maxRetries: 0,
        });
        return {
          client,
          model: String(config?.model || MINI_MODEL).trim() || MINI_MODEL,
          brain: "tenant",
        };
      }
    } catch {
      /* Company key is connected but not usable. Do not fall back to the platform key. */
    }
  }

  if (externalAiFallbackAllowed()) {
    try {
      const client = await resolveOpenAiClient({ tenantId });
      if (client) {
        return {
          client,
          model: MINI_MODEL,
          brain: "openai",
        };
      }
    } catch {
      /* Platform key is not configured. */
    }
  }

  return { client: null, model: null, brain: null };
}

export function missingAssistantModelResult(language = "en") {
  return {
    handled: true,
    answer: assistantMissingModelMessage(language),
    actions: [],
    summaries: [],
    source: "operations_agent_local",
  };
}
