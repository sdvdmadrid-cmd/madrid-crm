import "server-only";

import { ensureOllamaReady } from "@/lib/ollama-supervisor";

/**
 * Local loopback brain. Starts Ollama when it is down and loads the selected model.
 * Returns null when local AI is disabled, not on this machine, or the model is not installed.
 * This function never calls OpenAI.
 */
export async function resolveLocalAi() {
  return ensureOllamaReady();
}
