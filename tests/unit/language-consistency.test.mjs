import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return {
        url: "data:text/javascript,export default {};",
        shortCircuit: true,
      };
    }
    if (specifier.startsWith("@/")) {
      const target = resolve(workspaceRoot, "src", specifier.slice(2));
      const candidates = [
        `${target}.js`,
        `${target}.jsx`,
        resolve(target, "index.js"),
        target,
      ];
      const match = candidates.find(
        (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
      );
      if (match) {
        return {
          url: pathToFileURL(match).href,
          shortCircuit: true,
        };
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  resolvePublicSiteLocale,
  getPublicSiteCopy,
  localizePublicIndustryLabel,
} = await import("../../src/lib/public-site-copy.js");
const {
  alignPublicWebsitePreviewForm,
  alignPublicWebsiteSurfaceCopy,
  alignPublicGalleryCaption,
} = await import("../../src/lib/public-site-locale-align.js");
const { tradeUiLabel } = await import("../../src/lib/trade-ui-i18n.js");
const {
  DEFAULT_UI_LANGUAGE,
  UI_LANGUAGE_STORAGE_KEY,
  readStoredUiLanguageFromStorage,
  resolveUiLanguage,
} = await import("../../src/lib/ui-language-storage.js");

function readSrc(relativePath) {
  return readFileSync(resolve(workspaceRoot, relativePath), "utf8");
}

function fakeStorage(entries = {}) {
  const data = { ...entries };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
  };
}

describe("language consistency", () => {
  it("defaults public and UI language to English", () => {
    assert.equal(DEFAULT_UI_LANGUAGE, "en");
    assert.equal(resolveUiLanguage(""), "en");
    assert.equal(resolveUiLanguage(undefined), "en");
    assert.equal(resolvePublicSiteLocale(undefined), "en");
    assert.equal(resolvePublicSiteLocale(""), "en");
    assert.equal(getPublicSiteCopy(undefined).hero.requestEstimate, "Request Estimate");
    assert.equal(getPublicSiteCopy("en").services.freeEstimate, "Free Estimate");
  });

  it("does not auto-switch language from the browser locale", () => {
    const landing = readSrc("src/app/page.js");
    const provider = readSrc("src/components/I18nProvider.js");
    const i18n = readSrc("src/i18n/index.js");
    assert.equal(landing.includes("navigator.language"), false);
    assert.equal(provider.includes("navigator.language"), false);
    assert.match(i18n, /lng:\s*"en"/);
    assert.equal(
      readStoredUiLanguageFromStorage(fakeStorage()),
      "en",
    );
    assert.equal(
      readStoredUiLanguageFromStorage(fakeStorage({ "ui-language": "es" })),
      "es",
    );
  });

  it("reads the canonical ui-language key and the legacy ui_language key", () => {
    assert.equal(UI_LANGUAGE_STORAGE_KEY, "ui-language");
    assert.equal(
      readStoredUiLanguageFromStorage(fakeStorage({ ui_language: "es" })),
      "es",
    );
    const builder = readSrc("src/components/website-builder/WebsiteBuilderClient.jsx");
    const inbox = readSrc("src/app/lead-inbox/page.js");
    assert.equal(builder.includes('localStorage.getItem("ui_language")'), false);
    assert.equal(inbox.includes('localStorage.getItem("ui_language")'), false);
    assert.match(builder, /useStoredUiLanguage/);
    assert.match(inbox, /getStoredUiLanguage/);
  });

  it("aligns a Spanish CTA to English when the site locale is English", () => {
    const aligned = alignPublicWebsiteSurfaceCopy(
      {
        headline: "Soluciones Profesionales en Drywall para tu Hogar y Negocio",
        ctaText: "Solicita tu Cotización Gratis",
        trustBadges: ["Licensed & Insured"],
      },
      {
        locale: "en",
        industryKey: "roofing",
        companyProfile: { companyName: "Demo Roofing Co.", documentLanguage: "en" },
      },
    );
    assert.equal(aligned.ctaText.includes("Solicita"), false);
    assert.equal(aligned.ctaText.includes("Cotización"), false);
    assert.equal(aligned.headline.includes("Soluciones"), false);
    assert.equal(getPublicSiteCopy("en").services.getQuote.includes("cotiz"), false);
  });

  it("uses the same locale alignment for builder preview and live copy", () => {
    const form = {
      headline: "Soluciones Profesionales en Drywall para tu Hogar y Negocio",
      subheadline: "Inspections, repairs, and full replacements with honest assessments and durable materials.",
      aboutText: "We protect homes.",
      ctaText: "Solicita tu Cotización Gratis",
      services: [
        { name: "Roof Inspection", description: "Photo-documented report with clear next steps." },
      ],
      trustBadges: ["Licensed & Insured"],
    };
    const opts = {
      locale: "en",
      industryKey: "roofing",
      companyProfile: { companyName: "Demo Roofing Co.", documentLanguage: "en" },
    };
    const live = alignPublicWebsiteSurfaceCopy(form, opts);
    const preview = alignPublicWebsitePreviewForm(form, opts);
    assert.equal(preview.ctaText, live.ctaText);
    assert.equal(preview.headline, live.headline);
    assert.equal(preview.ctaText.includes("Solicita"), false);
    const builder = readSrc("src/components/website-builder/WebsiteBuilderClient.jsx");
    const livePage = readSrc("src/app/site/[slug]/page.js");
    assert.match(builder, /alignPublicWebsitePreviewForm/);
    assert.match(livePage, /alignPublicWebsiteSurfaceCopy/);
  });

  it("translates the new estimate editor chrome", () => {
    const page = readSrc("src/app/estimates/new/page.js");
    const es = JSON.parse(readSrc("src/i18n/locales/es.json"));
    assert.match(page, /estimateEditor\.saveDraft/);
    assert.match(page, /estimateEditor\.clientInformation/);
    assert.equal(page.includes("Save as draft"), false);
    assert.equal(page.includes("Client information"), false);
    assert.equal(es.estimateEditor.saveDraft, "Guardar borrador");
    assert.equal(es.estimateEditor.clientInformation, "Informacion del cliente");
  });

  it("keeps contractor estimates and subscriptions screens on translation keys", () => {
    const estimates = readSrc("src/app/estimates/EstimatesPageClient.js");
    const subscriptions = readSrc("src/app/subscriptions/page.js");
    const es = JSON.parse(readSrc("src/i18n/locales/es.json"));
    assert.match(estimates, /estimatesPage\.newEstimate/);
    assert.equal(estimates.includes("+ New Estimate"), false);
    assert.equal(es.sidebar.dashboard, "Panel");
    assert.equal(es.sidebar.reports, "Reportes");
    assert.equal(subscriptions.includes("Tu Suscripción"), false);
    assert.equal(subscriptions.includes("Historial de Facturas"), false);
    assert.match(subscriptions, /subscriptionsPage\.activeTitle/);
    assert.equal(es.subscriptionsPage.activeTitle.includes("suscripción"), true);
  });

  it("keeps Spanish public chrome when the company chooses Spanish", () => {
    const copy = getPublicSiteCopy("es");
    assert.equal(copy.services.title, "Nuestros servicios");
    assert.equal(copy.services.freeEstimate, "Cotización gratis");
    assert.match(copy.hero.requestEstimate, /cotizaci/i);
    const aligned = alignPublicWebsiteSurfaceCopy(
      { ctaText: "Free Roof Inspection", headline: "Roofs built to weather anything." },
      {
        locale: "es",
        industryKey: "roofing",
        companyProfile: { companyName: "Demo Roofing Co.", documentLanguage: "es" },
      },
    );
    assert.match(aligned.ctaText, /inspecci[oó]n|cotizaci/i);
    assert.equal(aligned.headline.includes("Roofs built"), false);
  });

  it("keeps trade labels and public industry chrome on the chosen language", () => {
    assert.equal(tradeUiLabel("Drywall / Interiors", "es"), "Tablaroca / interiores");
    assert.equal(tradeUiLabel("Roof footprint (sq ft)", "es").includes("Roof"), false);
    assert.equal(tradeUiLabel("Roof footprint (sq ft)", "en"), "Roof footprint (sq ft)");
    assert.equal(localizePublicIndustryLabel("Roofing", "es"), "Techos");
    assert.equal(localizePublicIndustryLabel("Roofing", "en"), "Roofing");
    assert.equal(alignPublicGalleryCaption("Roofing project 1", "es", "Roofing"), "Proyecto de techos 1");
    assert.equal(alignPublicGalleryCaption("Roofing project photo 2", "es", "Roofing"), "Proyecto de techos 2");
    const spanishServices = alignPublicWebsitePreviewForm(
      {
        services: [
          {
            name: "Reparación de tejas",
            description: "Arreglos puntuales para filtraciones, flashing y daño por tormenta.",
          },
        ],
      },
      {
        locale: "es",
        industryKey: "roofing",
        companyProfile: { companyName: "Demo Roofing Co.", documentLanguage: "es" },
      },
    );
    assert.equal(spanishServices.services[0].description.includes("flashing"), false);
    const es = JSON.parse(readSrc("src/i18n/locales/es.json"));
    assert.equal(es.companyBranding.clientPayments.title.includes("Zelle"), true);
    assert.equal(es.sidebar.leadInbox.includes("Leads"), false);
  });
});
