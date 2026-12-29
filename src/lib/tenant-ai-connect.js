import "server-only";

import crypto from "crypto";
import { encryptSensitive, decryptSensitive, isValidEncryptedFormat } from "@/lib/encryption.js";
import {
  getCompanyProfileByTenant,
  upsertCompanyProfileForTenant,
} from "@/lib/company-profile-store.js";
import { supabaseAdmin } from "@/lib/supabase-admin.js";
import {
  formatPairingCode,
  normalizePairingCode,
} from "@/lib/tenant-ai-connect-core.js";

export { formatPairingCode } from "@/lib/tenant-ai-connect-core.js";

export const AI_CONNECT_PREF_KEY = "aiConnect";

export const TENANT_AI_PROVIDERS = [
  {
    id: "openai",
    label: "OpenAI",
    hint: "ChatGPT API (sk-...)",
  },
  {
    id: "openai_compatible",
    label: "OpenAI-compatible",
    hint: "Groq, Together, Mistral, Ollama gateway, etc.",
    needsBaseUrl: true,
  },
];

function generatePairingCodeValue() {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

function readAiConnectFromPreferences(prefs = {}) {
  const block =
    prefs?.[AI_CONNECT_PREF_KEY] && typeof prefs[AI_CONNECT_PREF_KEY] === "object"
      ? prefs[AI_CONNECT_PREF_KEY]
      : {};
  return block;
}

export function serializeAiConnectStatus(prefs = {}, companyName = "") {
  const block = readAiConnectFromPreferences(prefs);
  const pairingCode = normalizePairingCode(block.pairingCode);
  const connected = Boolean(block.apiKeyEncrypted);
  return {
    companyName: String(companyName || "").trim(),
    pairingCode: pairingCode ? formatPairingCode(pairingCode) : "",
    provider: block.provider || null,
    baseUrl: block.baseUrl || null,
    connected,
    keyLast4: block.keyLast4 || null,
    connectedAt: block.connectedAt || null,
    modelHint: block.model || null,
  };
}

async function loadProfileRow(tenantId) {
  const profile = await getCompanyProfileByTenant({ tenantId });
  return profile || { serviceCatalogPreferences: {}, companyName: "" };
}

export async function ensureTenantAiPairingCode(tenantId) {
  const profile = await loadProfileRow(tenantId);
  const prefs = { ...(profile.serviceCatalogPreferences || {}) };
  const block = { ...readAiConnectFromPreferences(prefs) };
  if (!normalizePairingCode(block.pairingCode)) {
    block.pairingCode = generatePairingCodeValue();
    block.pairingCreatedAt = new Date().toISOString();
  }
  prefs[AI_CONNECT_PREF_KEY] = block;
  await upsertCompanyProfileForTenant({
    tenantId,
    profile: { ...profile, serviceCatalogPreferences: prefs },
    userId: "system",
  });
  return formatPairingCode(block.pairingCode);
}

export async function rotateTenantAiPairingCode(tenantId, userId) {
  const profile = await loadProfileRow(tenantId);
  const prefs = { ...(profile.serviceCatalogPreferences || {}) };
  const block = { ...readAiConnectFromPreferences(prefs) };
  block.pairingCode = generatePairingCodeValue();
  block.pairingCreatedAt = new Date().toISOString();
  prefs[AI_CONNECT_PREF_KEY] = block;
  await upsertCompanyProfileForTenant({
    tenantId,
    profile: { ...profile, serviceCatalogPreferences: prefs },
    userId,
  });
  return formatPairingCode(block.pairingCode);
}

export async function findTenantIdByPairingCode(rawCode) {
  const code = normalizePairingCode(rawCode);
  if (code.length < 6) return null;

  const { data, error } = await supabaseAdmin
    .from("company_profiles")
    .select("tenant_id, service_catalog_preferences, company_name")
    .filter("service_catalog_preferences->aiConnect->>pairingCode", "eq", code)
    .limit(3);

  if (error) {
    console.error("[tenant-ai-connect] pairing lookup failed", error.message);
    return null;
  }

  const row = (data || [])[0];
  if (!row?.tenant_id) return null;
  return {
    tenantId: row.tenant_id,
    companyName: row.company_name || "",
  };
}

function maskLast4(apiKey) {
  const key = String(apiKey || "").trim();
  if (key.length < 4) return "";
  return key.slice(-4);
}

export async function saveTenantAiCredential({
  tenantId,
  userId,
  provider,
  apiKey,
  baseUrl = "",
  model = "",
}) {
  const normalizedProvider = String(provider || "openai").trim().toLowerCase();
  const key = String(apiKey || "").trim();
  if (!key || key.length < 8) {
    throw new Error("API key is too short.");
  }
  if (!TENANT_AI_PROVIDERS.some((p) => p.id === normalizedProvider)) {
    throw new Error("Unsupported AI provider.");
  }
  const needsBase =
    TENANT_AI_PROVIDERS.find((p) => p.id === normalizedProvider)?.needsBaseUrl ===
    true;
  const normalizedBase = String(baseUrl || "").trim().replace(/\/$/, "");
  if (needsBase && !normalizedBase) {
    throw new Error("Base URL is required for this provider.");
  }

  const profile = await loadProfileRow(tenantId);
  const prefs = { ...(profile.serviceCatalogPreferences || {}) };
  const block = { ...readAiConnectFromPreferences(prefs) };
  if (!normalizePairingCode(block.pairingCode)) {
    block.pairingCode = generatePairingCodeValue();
  }
  block.provider = normalizedProvider;
  block.baseUrl = needsBase ? normalizedBase : "";
  block.apiKeyEncrypted = encryptSensitive(key);
  block.keyLast4 = maskLast4(key);
  block.connectedAt = new Date().toISOString();
  block.connectedBy = userId || "connect";
  if (model) block.model = String(model).trim().slice(0, 80);
  prefs[AI_CONNECT_PREF_KEY] = block;

  await upsertCompanyProfileForTenant({
    tenantId,
    profile: { ...profile, serviceCatalogPreferences: prefs },
    userId: userId || "connect",
  });
  return serializeAiConnectStatus(prefs, profile.companyName);
}

export async function disconnectTenantAi(tenantId, userId) {
  const profile = await loadProfileRow(tenantId);
  const prefs = { ...(profile.serviceCatalogPreferences || {}) };
  const block = { ...readAiConnectFromPreferences(prefs) };
  delete block.apiKeyEncrypted;
  delete block.keyLast4;
  delete block.connectedAt;
  delete block.connectedBy;
  delete block.provider;
  delete block.baseUrl;
  prefs[AI_CONNECT_PREF_KEY] = block;
  await upsertCompanyProfileForTenant({
    tenantId,
    profile: { ...profile, serviceCatalogPreferences: prefs },
    userId,
  });
  return serializeAiConnectStatus(prefs, profile.companyName);
}

export async function getTenantAiConnectStatus(tenantId) {
  const profile = await loadProfileRow(tenantId);
  const code = readAiConnectFromPreferences(profile.serviceCatalogPreferences || {})
    .pairingCode;
  if (!normalizePairingCode(code)) {
    await ensureTenantAiPairingCode(tenantId);
    const refreshed = await loadProfileRow(tenantId);
    return serializeAiConnectStatus(
      refreshed.serviceCatalogPreferences,
      refreshed.companyName,
    );
  }
  return serializeAiConnectStatus(
    profile.serviceCatalogPreferences,
    profile.companyName,
  );
}

export async function tenantUsesOwnAiKey(tenantId) {
  const profile = await loadProfileRow(tenantId);
  const block = readAiConnectFromPreferences(profile.serviceCatalogPreferences || {});
  return Boolean(block.apiKeyEncrypted);
}

export async function resolveTenantOpenAiConfig(tenantId) {
  const profile = await loadProfileRow(tenantId);
  const block = readAiConnectFromPreferences(profile.serviceCatalogPreferences || {});
  const encrypted = block.apiKeyEncrypted;
  if (!encrypted || !isValidEncryptedFormat(encrypted)) {
    return null;
  }
  try {
    const apiKey = decryptSensitive(encrypted);
    if (!apiKey) return null;
    const baseURL =
      block.provider === "openai_compatible" && block.baseUrl
        ? String(block.baseUrl).trim()
        : undefined;
    return {
      apiKey,
      baseURL,
      provider: block.provider || "openai",
      model: block.model || null,
    };
  } catch (error) {
    console.error("[tenant-ai-connect] decrypt failed", error?.message);
    return null;
  }
}

export async function connectAiWithPairingCode({
  pairingCode,
  provider,
  apiKey,
  baseUrl,
  model,
}) {
  const match = await findTenantIdByPairingCode(pairingCode);
  if (!match?.tenantId) {
    const err = new Error("Company code not found. Check the code in FieldBase Settings.");
    err.code = "INVALID_CODE";
    throw err;
  }
  const status = await saveTenantAiCredential({
    tenantId: match.tenantId,
    userId: "qr-connect",
    provider,
    apiKey,
    baseUrl,
    model,
  });
  return { ...status, tenantId: match.tenantId };
}