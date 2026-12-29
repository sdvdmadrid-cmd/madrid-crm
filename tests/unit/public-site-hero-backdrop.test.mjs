import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveHeroBackdropMode,
  HERO_BACKDROP_SOLID_BLACK,
  HERO_BACKDROP_HERO_PHOTO,
} from "../../src/lib/public-site-hero-backdrop.js";

test("resolveHeroBackdropMode respects solid black choice", () => {
  assert.equal(
    resolveHeroBackdropMode(
      { heroBackdrop: HERO_BACKDROP_SOLID_BLACK },
      [{ src: "https://example.com/a.jpg" }],
    ),
    HERO_BACKDROP_SOLID_BLACK,
  );
});

test("resolveHeroBackdropMode uses photo when chosen and available", () => {
  assert.equal(
    resolveHeroBackdropMode({ heroBackdrop: HERO_BACKDROP_HERO_PHOTO }, [
      { src: "https://example.com/a.jpg" },
    ]),
    HERO_BACKDROP_HERO_PHOTO,
  );
});