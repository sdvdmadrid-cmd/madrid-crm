export const SUPPORTED_UI_LANGUAGES = ["en", "es", "pl"];
export const UI_LANGUAGE_STORAGE_KEY = "ui-language";
export const LEGACY_UI_LANGUAGE_STORAGE_KEY = "ui_language";
export const DEFAULT_UI_LANGUAGE = "en";

/** @param {string} lang */
export function resolveUiLanguage(lang) {
  const base = String(lang || "").split("-")[0];
  return SUPPORTED_UI_LANGUAGES.includes(base) ? base : DEFAULT_UI_LANGUAGE;
}

/** Read a saved UI language. Never infers from the browser locale. */
export function readStoredUiLanguageFromStorage(storage) {
  if (!storage || typeof storage.getItem !== "function") {
    return DEFAULT_UI_LANGUAGE;
  }
  const stored = storage.getItem(UI_LANGUAGE_STORAGE_KEY);
  if (stored) return resolveUiLanguage(stored);
  const legacy = storage.getItem(LEGACY_UI_LANGUAGE_STORAGE_KEY);
  if (legacy) return resolveUiLanguage(legacy);
  return DEFAULT_UI_LANGUAGE;
}
