import test from "node:test";
import assert from "node:assert/strict";
import {
  isPrivateDashboardApiPath,
  isPublicWebsiteApiPath,
  PLATFORM_ZONE,
} from "../../src/lib/platform-architecture.js";
import { mergeFullSiteIntoDraft } from "../../src/lib/website-builder-client-generation.js";
import {
  getPublicSiteCopy,
  resolvePublicSiteLocale,
} from "../../src/lib/public-site-copy.js";

test("website builder APIs are private dashboard only", () => {
  assert.equal(isPrivateDashboardApiPath("/api/website-builder"), true);
  assert.equal(isPrivateDashboardApiPath("/api/website-builder/generate-full"), true);
  assert.equal(isPublicWebsiteApiPath("/api/website-builder"), false);
});

test("public site lead APIs are public website zone", () => {
  assert.equal(isPublicWebsiteApiPath("/api/site/acme-roofing/contact"), true);
  assert.equal(isPrivateDashboardApiPath("/api/site/acme-roofing/contact"), false);
});

test("platform zones are distinct labels", () => {
  assert.notEqual(PLATFORM_ZONE.PUBLIC_WEBSITE, PLATFORM_ZONE.PRIVATE_DASHBOARD);
});

test("public site locale defaults to English unless explicitly set", () => {
  assert.equal(resolvePublicSiteLocale(undefined), "en");
  assert.equal(resolvePublicSiteLocale(""), "en");
  assert.equal(resolvePublicSiteLocale("es"), "es");
  assert.equal(resolvePublicSiteLocale("pl"), "pl");
  assert.equal(getPublicSiteCopy("pl").nav.services, getPublicSiteCopy("en").nav.services);
});

test("mergeFullSiteIntoDraft fullRebuild replaces stale services and copy", () => {
  const { nextForm } = mergeFullSiteIntoDraft({
    fullRebuild: true,
    form: {
      headline: "Old lawn headline",
      services: [{ name: "Weekly Lawn Service", description: "Mow" }],
      themeColor: "#0f0",
    },
    siteMeta: {},
    data: {
      headline: "Roofs built to last",
      services: [{ name: "Roof Inspection", description: "Full check" }],
      trustBadges: ["Licensed"],
    },
  });
  assert.equal(nextForm.headline, "Roofs built to last");
  assert.equal(nextForm.services.length, 1);
  assert.equal(nextForm.services[0].name, "Roof Inspection");
  assert.deepEqual(nextForm.services.map((s) => s.name), ["Roof Inspection"]);
});