import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { geocodeAddress } from "../../src/lib/cad-satellite.js";
import { metersPerPixel } from "../../src/lib/cad-geo.js";
import {
  buildSourceChain,
  calibrateReference,
  classifyImageryError,
  googleEarthUrl,
  googleStaticGround,
} from "../../src/lib/cad-site-import.js";

describe("cad-site-import", () => {
  it("scale=2 doubles pixels but keeps the ground footprint", () => {
    const one = googleStaticGround({ lat: 42.01, scale: 1 });
    const two = googleStaticGround({ lat: 42.01, scale: 2 });
    assert.equal(two.imageWidthPx, one.imageWidthPx * 2);
    assert.equal(two.widthIn, one.widthIn);
    assert.ok(Math.abs(two.metersPerImagePixel * 2 - one.metersPerImagePixel) < 1e-9);
  });

  it("matches web mercator math at zoom 20, lat 42", () => {
    const g = googleStaticGround({ lat: 42, zoom: 20, widthPx: 640, heightPx: 426 });
    const mpp = metersPerPixel(42, 20);
    assert.ok(Math.abs(g.widthIn - mpp * 640 * 39.3700787402) < 1e-6);
    assert.ok(g.widthIn / 12 > 225 && g.widthIn / 12 < 240); // ~233 ft wide view (0.111 m/px * 640)
    assert.ok(Math.abs(g.widthIn / g.heightIn - 640 / 426) < 1e-9); // no skew
  });

  it("falls back google -> esri -> generated", () => {
    assert.deepEqual(buildSourceChain({ googleConfigured: true }), ["google", "esri", "generated"]);
    assert.deepEqual(buildSourceChain({ googleConfigured: false }), ["esri", "generated"]);
    assert.deepEqual(buildSourceChain({ googleConfigured: false, preferred: "google" }), ["esri", "generated"]);
    assert.deepEqual(buildSourceChain({ googleConfigured: true, preferred: "esri" }), ["esri", "google", "generated"]);
    assert.equal(buildSourceChain({ googleConfigured: true, preferred: "generated" }).at(-1) !== undefined, true);
  });

  it("classifies imagery errors", () => {
    assert.equal(classifyImageryError({ status: 403 }).code, "key_invalid");
    assert.equal(classifyImageryError({ status: 200, text: "OVER_QUERY_LIMIT" }).code, "quota");
    assert.equal(classifyImageryError({ status: 429 }).code, "quota");
    assert.equal(classifyImageryError({ timedOut: true }).code, "timeout");
    assert.equal(classifyImageryError({ status: 500 }).code, "unavailable");
  });

  it("calibrates a reference from two known points", () => {
    const r = calibrateReference({ p1: { x: 0, y: 0 }, p2: { x: 300, y: 400 }, knownFt: 25, imgW: 1000, imgH: 500 });
    assert.equal(r.inchesPerPx, 300 / 500); // 500 px = 25 ft = 300 in
    assert.equal(r.widthIn, 600);
    assert.equal(r.heightIn, 300);
    assert.equal(calibrateReference({ p1: { x: 1, y: 1 }, p2: { x: 1, y: 1 }, knownFt: 5, imgW: 10, imgH: 10 }), null);
    assert.equal(calibrateReference({ p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 }, knownFt: 0, imgW: 10, imgH: 10 }), null);
  });

  it("builds a Google Earth link", () => {
    assert.equal(googleEarthUrl("1007 S Park Blvd, IL"), "https://earth.google.com/web/search/1007%20S%20Park%20Blvd%2C%20IL");
  });

  it("does not rewrite a non-Illinois address to Illinois", async () => {
    const calls = [];
    const original = globalThis.fetch;
    const google = process.env.GOOGLE_MAPS_API_KEY;
    const publicGoogle = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      await geocodeAddress("123 Main St, Austin, TX");
      await geocodeAddress("1007 S Park Blvd, Streamwood IL");
    } finally {
      globalThis.fetch = original;
      if (google == null) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = google;
      if (publicGoogle == null) delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
      else process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = publicGoogle;
    }
    const decoded = calls.map((href) => {
      try {
        return decodeURIComponent(href).replaceAll("+", " ");
      } catch {
        return href.replaceAll("+", " ");
      }
    });
    assert.ok(decoded.some((href) => href.includes("123 Main St, Austin, TX")));
    assert.ok(decoded.some((href) => href.includes("123 Main St, Austin, TX, USA")));
    assert.ok(decoded.some((href) => href.includes("1007 S Park Blvd, Streamwood IL")));
    assert.equal(decoded.some((href) => /illinois/i.test(href)), false);
  });
});
