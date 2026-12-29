import "server-only";

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { pickLocalModel } from "@/lib/local-ai-model";
import { isLoopbackAiUrl } from "@/lib/ollama-policy";

const DEFAULT_BASE_URL = "http://127.0.0.1:11434/v1";
const DEFAULT_MODEL = "qwen2.5:3b";

let cachedClient = null;
let cachedKey = "";
let inflight = null;

export function localAiBaseUrl() {
  return String(process.env.LOCAL_AI_BASE_URL || DEFAULT_BASE_URL)
    .trim()
    .replace(/\/$/, "");
}

export function localAiRoot(baseUrl = localAiBaseUrl()) {
  return baseUrl.replace(/\/v1$/, "");
}

export function localAiModelName() {
  return String(process.env.LOCAL_AI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

function localAiDisabled() {
  return String(process.env.LOCAL_AI_ENABLED || "").trim().toLowerCase() === "false";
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

export function ollamaExecutablePath() {
  const fromEnv = String(process.env.OLLAMA_EXE || "").trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const localAppData = process.env.LOCALAPPDATA || "";
  const installed = path.join(localAppData, "Programs", "Ollama", "ollama.exe");
  if (localAppData && existsSync(installed)) return installed;
  return "";
}

async function readJson(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) return null;
  return response.json();
}

export async function readOllamaHealth(baseUrl = localAiBaseUrl()) {
  if (!isLoopbackAiUrl(baseUrl)) return { ok: false, reason: "not-loopback" };
  try {
    const payload = await readJson(`${localAiRoot(baseUrl)}/api/tags`, 1500);
    if (!payload) return { ok: false, reason: "unhealthy" };
    const names = (payload.models || []).map((model) => model?.name).filter(Boolean);
    return { ok: true, models: names };
  } catch {
    return { ok: false, reason: "down" };
  }
}

function startOllamaServe() {
  const exe = ollamaExecutablePath();
  if (!exe) return false;
  const child = spawn(exe, ["serve"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return true;
}

async function waitUntilHealthy(baseUrl) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const health = await readOllamaHealth(baseUrl);
    if (health.ok) return health;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { ok: false, reason: "timeout" };
}

async function modelIsResident(baseUrl, model) {
  try {
    const payload = await readJson(`${localAiRoot(baseUrl)}/api/ps`, 1500);
    return (payload?.models || []).some(
      (row) => row?.name === model || row?.model === model,
    );
  } catch {
    return false;
  }
}

/** Load weights with a prompt that contains no business data. */
async function loadModel(baseUrl, model) {
  if (await modelIsResident(baseUrl, model)) return true;
  const response = await fetch(`${localAiRoot(baseUrl)}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      prompt: "ok",
      stream: false,
      keep_alive: "30m",
      options: { num_predict: 1 },
    }),
    signal: AbortSignal.timeout(90000),
  });
  return response.ok;
}

async function ensureOllamaReadyOnce() {
  if (localAiDisabled()) return null;
  const baseUrl = localAiBaseUrl();
  if (!isLoopbackAiUrl(baseUrl)) return null;

  let health = await readOllamaHealth(baseUrl);
  if (!health.ok) {
    if (!startOllamaServe()) return null;
    health = await waitUntilHealthy(baseUrl);
  }
  if (!health.ok) return null;

  const model = pickLocalModel(health.models, localAiModelName());
  if (!model) return null;

  try {
    await loadModel(baseUrl, model);
  } catch {
    /* The next chat can still load it. A failed warm-up is not a reason to call out. */
  }

  return {
    client: getCachedLocalClient(baseUrl),
    model,
    brain: "local",
  };
}

export function ensureOllamaReady() {
  if (!inflight) {
    inflight = ensureOllamaReadyOnce().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
