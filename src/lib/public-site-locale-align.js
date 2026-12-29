import { getPublicSiteCopy } from "@/lib/public-site-copy";
import {
  buildIndustryWebsiteDefaults,
  getWebsiteBuilderPack,
} from "@/lib/website-builder-industry";

/** Stale Spanish draft copy should not show when the company document language is English. */
const ENGLISH_LOCALE = "en";
const SPANISH_MARKETING_HINT =
  /\b(solicita|cotización|instalación|reparación|acabados|drywall|garantía|respuesta rápida|licenciado y asegurado|equipos locales|hogar y negocio)\b/i;

export function storedCopyMismatchesEnglishLocale(text) {
  return SPANISH_MARKETING_HINT.test(String(text || ""));
}

export function alignPublicStoredText(value, locale, fallback) {
  const raw = String(value || "").trim();
  const fb = String(fallback || "").trim();
  if (!raw) return fb;
  if (locale === ENGLISH_LOCALE && storedCopyMismatchesEnglishLocale(raw)) {
    return fb || raw;
  }
  return raw;
}

function packDefaultsFor(industryKey, companyProfile) {
  const pack = getWebsiteBuilderPack(industryKey);
  return buildIndustryWebsiteDefaults(pack, companyProfile);
}

/**
 * Align published website strings with the public locale (English by default).
 */
export function alignPublicWebsiteSurfaceCopy(data, { locale, industryKey, companyProfile }) {
  const copy = getPublicSiteCopy(locale);
  const defaults =
    locale === ENGLISH_LOCALE ? packDefaultsFor(industryKey, companyProfile) : null;

  const headline = alignPublicStoredText(
    data?.headline,
    locale,
    defaults?.headline || copy.hero.requestEstimate,
  );
  const subheadline = alignPublicStoredText(
    data?.subheadline,
    locale,
    defaults?.subheadline || "",
  );
  const ctaText = alignPublicStoredText(
    data?.ctaText,
    locale,
    copy.hero.requestEstimate,
  );

  const rawBadges = Array.isArray(data?.trustBadges) ? data.trustBadges : [];
  let trustBadges = rawBadges
    .map((badge) => {
      if (badge && typeof badge === "object") {
        const label = alignPublicStoredText(badge.label, locale, "");
        return label ? { ...badge, label } : null;
      }
      const label = alignPublicStoredText(badge, locale, "");
      return label ? { label } : null;
    })
    .filter(Boolean);

  if (
    locale === ENGLISH_LOCALE &&
    trustBadges.length === 0 &&
    defaults?.trustBadges?.length
  ) {
    trustBadges = defaults.trustBadges.map((label) => ({ label }));
  } else if (locale === ENGLISH_LOCALE && defaults?.trustBadges?.length) {
    trustBadges = trustBadges.map((badge, index) => {
      const label = String(badge.label || "").trim();
      if (label && storedCopyMismatchesEnglishLocale(label)) {
        return { ...badge, label: defaults.trustBadges[index] || defaults.trustBadges[0] };
      }
      return badge;
    });
  }

  const companyName =
    companyProfile?.publicDisplayName || companyProfile?.companyName || "Local Business";
  const pack = getWebsiteBuilderPack(industryKey);
  const seoTitle = alignPublicStoredText(
    data?.seoTitle,
    locale,
    `${companyName} — ${pack.label || "Home Services"}`,
  );

  return { headline, subheadline, ctaText, trustBadges, seoTitle };
}