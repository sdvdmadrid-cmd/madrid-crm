import test from "node:test";
import assert from "node:assert/strict";
import {
  listPublicVisualThemeOptions,
  resolvePublicVisualTheme,
  suggestVisualThemeForIndustry,
  buildPublicVisualThemeStyle,
} from "../../src/lib/public-site-visual-themes.js";

test("lists multiple distinct visual themes", () => {
  const options = listPublicVisualThemeOptions();
  assert.ok(options.length >= 5);
  const keys = new Set(options.map((o) => o.key));
  assert.equal(keys.size, options.length);
});

test("resolvePublicVisualTheme falls back to slate-pro", () => {
  assert.equal(resolvePublicVisualTheme("not-real").key, "slate-pro");
});

test("suggestVisualThemeForIndustry maps roofing to cinematic", () => {
  assert.equal(suggestVisualThemeForIndustry("roofing"), "cinematic-edge");
});

test("buildPublicVisualThemeStyle sets accent and nav tokens", () => {
  const style = buildPublicVisualThemeStyle("studio-light", "#22c55e");
  assert.equal(style["--theme"], "#22c55e");
  assert.ok(String(style["--ps-nav-bg"]).includes("#fff"));
});