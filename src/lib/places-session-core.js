/** @typedef {import('crypto').randomUUID} _ */

export function createPlacesSessionToken() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ps_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function sanitizePlacesSessionToken(raw) {
  const token = String(raw || "").trim();
  if (!token || token.length > 80) return "";
  if (!/^[a-zA-Z0-9_-]+$/.test(token)) return "";
  return token;
}