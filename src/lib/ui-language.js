import { useCallback } from "react";
import { useTranslation } from "react-i18next";
// Ensure i18next is initialized (safe to import multiple times)
import "@/i18n";
import i18n, { ensureLocaleLoaded } from "@/i18n";
import {
  DEFAULT_UI_LANGUAGE,
  LEGACY_UI_LANGUAGE_STORAGE_KEY,
  SUPPORTED_UI_LANGUAGES,
  UI_LANGUAGE_STORAGE_KEY,
  readStoredUiLanguageFromStorage,
  resolveUiLanguage,
} from "@/lib/ui-language-storage";

export {
  DEFAULT_UI_LANGUAGE,
  LEGACY_UI_LANGUAGE_STORAGE_KEY,
  SUPPORTED_UI_LANGUAGES,
  UI_LANGUAGE_STORAGE_KEY,
  readStoredUiLanguageFromStorage,
  resolveUiLanguage,
};

/** @param {string} lang */
export async function applyUiLanguage(lang) {
  const resolved = resolveUiLanguage(lang);
  await ensureLocaleLoaded(resolved);
  i18n.changeLanguage(resolved);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, resolved);
    document.documentElement.lang = resolved;
  }
  return resolved;
}

/**
 * Kept for backward compatibility.
 * Returns the current language from the global i18next instance so all
 * components that call this hook react instantly when any other component
 * calls i18n.changeLanguage().
 */
export function useStoredUiLanguage() {
  const { i18n: i18nInstance } = useTranslation();
  const lang = resolveUiLanguage(i18nInstance.language);
  const setLanguage = useCallback((newLang) => {
    void applyUiLanguage(newLang);
  }, []);
  return [lang, setLanguage];
}

/** @deprecated — direct localStorage access; use useStoredUiLanguage instead */
export function getStoredUiLanguage() {
  if (typeof window === "undefined") return DEFAULT_UI_LANGUAGE;
  const resolved = readStoredUiLanguageFromStorage(window.localStorage);
  const canonical = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
  if (canonical !== resolved) {
    window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, resolved);
  }
  return resolved;
}
