import { getPublicSiteCopy, localizePublicIndustryLabel, resolvePublicSiteLocale } from "@/lib/public-site-copy";
import {
  buildIndustryWebsiteDefaults,
  getWebsiteBuilderPack,
} from "@/lib/website-builder-industry";

const ENGLISH_LOCALE = "en";
const SPANISH_LOCALE = "es";

/** Stale Spanish draft copy should not show when the company document language is English. */
const SPANISH_MARKETING_HINT =
  /\b(solicita|solicitud|cotizaci[oó]n|cotizacion|instalaci[oó]n|reparaci[oó]n|acabados|drywall|garant[ií]a|respuesta r[aá]pida|licenciado y asegurado|equipos locales|hogar y negocio|soluciones profesionales|nuestros servicios|presupuesto gratis)\b/i;

const ENGLISH_MARKETING_HINT =
  /\b(request|estimate|quote|our services|free estimate|get a quote|licensed|insured|inspection|repair|replacement|installation|maintenance)\b/i;

const SPANISH_DEFAULT_COPY = {
  "Roofs built to weather anything.": "Techos listos para cualquier clima.",
  "Inspections, repairs, and full replacements with honest assessments and durable materials.":
    "Inspecciones, reparaciones y reemplazos completos con evaluaciones honestas y materiales durables.",
  "Roof Inspection": "Inspección de techo",
  "Photo-documented report with clear next steps.":
    "Informe con fotos y siguientes pasos claros.",
  "Shingle Repair": "Reparación de tejas",
  "Targeted fixes for leaks, flashing, and storm damage.":
    "Arreglos puntuales para filtraciones, tapajuntas y daño por tormenta.",
  "Full Roof Replacement": "Reemplazo completo de techo",
  "Complete systems with premium underlayment and ventilation.":
    "Sistemas completos con membrana de alta calidad y ventilación.",
  "Emergency Leak Service": "Servicio de filtraciones de emergencia",
  "Rapid tarping and temporary dry-in when storms hit.":
    "Lonas rápidas y sellado temporal cuando llega la tormenta.",
  "Free Roof Inspection": "Inspección de techo gratis",
  "Storm Damage Help": "Ayuda por daño de tormenta",
  "Get Roofing Quote": "Pedir cotización de techo",
  "Lawn Maintenance": "Mantenimiento de césped",
  "Mulch & Rock Installation": "Instalación de mulch y piedra",
  "Hardscape Install": "Instalación de hardscape",
  "Yard Cleanup": "Limpieza de patio",
  "Request Your Estimate": "Solicita tu cotización",
  "Request Estimate": "Solicitar cotización",
  "Get your free quote": "Pide tu cotización gratis",
  "Licensed & Insured": "Con licencia y seguro",
  "Storm Response": "Respuesta a tormentas",
  "Manufacturer Warranties": "Garantías del fabricante",
  "Local Crews": "Cuadrillas locales",
  "Arreglos puntuales para filtraciones, flashing y daño por tormenta.":
    "Arreglos puntuales para filtraciones, tapajuntas y daño por tormenta.",
  "Sistemas completos con underlayment premium y ventilación.":
    "Sistemas completos con membrana de alta calidad y ventilación.",
};

const SPANISH_GALLERY_PROJECT = /^(.+?)\s+project(?:\s+photo)?\s+(\d+)$/i;

export function storedCopyMismatchesEnglishLocale(text) {
  const raw = String(text || "");
  if (SPANISH_MARKETING_HINT.test(raw)) return true;
  return /[áéíóúñ¿¡]/i.test(raw) && /\b(el|la|los|las|para|tu|su|de|del|en|y)\b/i.test(raw);
}

export function storedCopyMismatchesSpanishLocale(text) {
  const raw = String(text || "").trim();
  if (!raw) return false;
  if (storedCopyMismatchesEnglishLocale(raw)) return false;
  if (SPANISH_DEFAULT_COPY[raw]) return true;
  return ENGLISH_MARKETING_HINT.test(raw);
}

export function storedCopyMismatchesLocale(text, locale) {
  if (locale === SPANISH_LOCALE) return storedCopyMismatchesSpanishLocale(text);
  return storedCopyMismatchesEnglishLocale(text);
}

function spanishFallback(value, fallback) {
  const raw = String(value || "").trim();
  if (SPANISH_DEFAULT_COPY[raw]) return SPANISH_DEFAULT_COPY[raw];
  const fb = String(fallback || "").trim();
  if (SPANISH_DEFAULT_COPY[fb]) return SPANISH_DEFAULT_COPY[fb];
  return fb;
}

export function alignPublicStoredText(value, locale, fallback) {
  const raw = String(value || "").trim();
  const fb = String(fallback || "").trim();
  if (!raw) {
    return locale === SPANISH_LOCALE ? spanishFallback("", fb) || fb : fb;
  }
  if (locale !== SPANISH_LOCALE && storedCopyMismatchesEnglishLocale(raw)) {
    return fb || raw;
  }
  if (locale === SPANISH_LOCALE && storedCopyMismatchesSpanishLocale(raw)) {
    return spanishFallback(raw, fb) || fb || raw;
  }
  if (locale === SPANISH_LOCALE && SPANISH_DEFAULT_COPY[raw]) {
    return SPANISH_DEFAULT_COPY[raw];
  }
  if (locale === SPANISH_LOCALE) {
    return raw
      .replace(/\bDrywall\b/g, "Tablaroca")
      .replace(/\bdrywall\b/g, "tablaroca")
      .replace(/\bflashing\b/gi, "tapajuntas")
      .replace(/\bunderlayment\b/gi, "membrana")
      .replace(/\bpremium\b/gi, "de alta calidad");
  }
  return raw;
}

export function alignPublicGalleryCaption(caption, locale, industryLabel) {
  const raw = String(caption || "").trim();
  const resolved = resolvePublicSiteLocale(locale);
  const localizedIndustry = localizePublicIndustryLabel(industryLabel, resolved);
  if (!raw) return localizedIndustry || industryLabel || "";
  const projectMatch = raw.match(SPANISH_GALLERY_PROJECT);
  if (projectMatch && resolved === "es") {
    const trade = localizePublicIndustryLabel(projectMatch[1], "es") || projectMatch[1];
    return `Proyecto de ${String(trade).toLowerCase()} ${projectMatch[2]}`;
  }
  if (projectMatch && resolved === "pl") {
    const trade = localizePublicIndustryLabel(projectMatch[1], "pl") || projectMatch[1];
    return `Projekt ${String(trade).toLowerCase()} ${projectMatch[2]}`;
  }
  if (resolved === "en" && /proyecto|projekt/i.test(raw)) {
    return `${industryLabel || "Project"} photo`;
  }
  return alignPublicStoredText(raw, resolved, localizedIndustry || raw);
}

function packDefaultsFor(industryKey, companyProfile) {
  const pack = getWebsiteBuilderPack(industryKey);
  return buildIndustryWebsiteDefaults(pack, companyProfile);
}

function localizeDefaults(defaults, locale, copy) {
  if (locale !== SPANISH_LOCALE || !defaults) return defaults;
  return {
    ...defaults,
    headline: spanishFallback(defaults.headline, copy.hero.requestEstimate),
    subheadline: spanishFallback(defaults.subheadline, defaults.subheadline),
    aboutText: spanishFallback(defaults.aboutText, defaults.aboutText),
    ctaText: spanishFallback(defaults.ctaText, copy.hero.requestEstimate),
    trustBadges: (defaults.trustBadges || []).map(
      (label) => spanishFallback(label, label),
    ),
    services: (defaults.services || []).map((service) => ({
      ...service,
      name: spanishFallback(service.name, service.name),
      description: spanishFallback(service.description, service.description),
    })),
  };
}

export function alignPublicWebsiteServices(services, { locale, industryKey, companyProfile }) {
  const copy = getPublicSiteCopy(locale);
  const defaults = localizeDefaults(
    packDefaultsFor(industryKey, companyProfile),
    locale,
    copy,
  );
  const fallbackServices = Array.isArray(defaults?.services) ? defaults.services : [];
  return (Array.isArray(services) ? services : []).map((service, index) => {
    const fallback = fallbackServices[index] || fallbackServices[0] || {};
    return {
      ...service,
      name: alignPublicStoredText(service?.name, locale, fallback.name || service?.name),
      description: alignPublicStoredText(
        service?.description,
        locale,
        fallback.description || service?.description,
      ),
    };
  });
}

/**
 * Align published website strings with the public locale (English by default).
 */
export function alignPublicWebsiteSurfaceCopy(data, { locale, industryKey, companyProfile }) {
  const copy = getPublicSiteCopy(locale);
  const defaults = localizeDefaults(
    packDefaultsFor(industryKey, companyProfile),
    locale,
    copy,
  );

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
  const aboutText = alignPublicStoredText(
    data?.aboutText,
    locale,
    defaults?.aboutText || "",
  );
  const ctaText = alignPublicStoredText(
    data?.ctaText,
    locale,
    defaults?.ctaText || copy.hero.requestEstimate,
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

  if (trustBadges.length === 0 && defaults?.trustBadges?.length) {
    trustBadges = defaults.trustBadges.map((label) => ({ label }));
  } else if (defaults?.trustBadges?.length) {
    trustBadges = trustBadges.map((badge, index) => {
      const label = String(badge.label || "").trim();
      if (label && storedCopyMismatchesLocale(label, locale)) {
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

  return { headline, subheadline, aboutText, ctaText, trustBadges, seoTitle };
}

/** Same alignment the live public site uses, applied to a builder preview form. */
export function alignPublicWebsitePreviewForm(form, { locale, industryKey, companyProfile }) {
  const aligned = alignPublicWebsiteSurfaceCopy(form, {
    locale,
    industryKey,
    companyProfile,
  });
  const trustBadges = aligned.trustBadges.map((badge) =>
    badge && typeof badge === "object" ? badge.label || "" : String(badge || ""),
  );
  return {
    ...form,
    headline: aligned.headline,
    subheadline: aligned.subheadline,
    aboutText: aligned.aboutText,
    ctaText: aligned.ctaText,
    trustBadges: trustBadges.filter(Boolean),
    services: alignPublicWebsiteServices(form?.services, {
      locale,
      industryKey,
      companyProfile,
    }),
  };
}
