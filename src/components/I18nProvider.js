"use client";

import { useEffect } from "react";
import "@/i18n";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n";
import { applyUiLanguage, getStoredUiLanguage } from "@/lib/ui-language";

export default function I18nProvider({ children }) {
  useEffect(() => {
    if (typeof window === "undefined") return;

    // English by default; only Spanish or Polish when the user picks them in settings.
    // Browser language is never used to auto-switch the product locale.
    void applyUiLanguage(getStoredUiLanguage());
  }, []);

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}
