/** Loopback only. Workspace data must not leave this machine unless fallback is authorized. */
export function isLoopbackAiUrl(baseUrl) {
  try {
    const url = new URL(String(baseUrl || ""));
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1";
  } catch {
    return false;
  }
}

/**
 * OpenAI may receive workspace prompts only when this is explicitly turned on.
 * A configured API key is not enough: that key is also used by other features.
 */
export function externalAiFallbackAllowed(env = process.env) {
  return String(env.AI_EXTERNAL_FALLBACK || "").trim().toLowerCase() === "true";
}
