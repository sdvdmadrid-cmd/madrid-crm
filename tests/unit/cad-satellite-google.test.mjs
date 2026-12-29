import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fetchSatelliteImage, googleConfigured } from "../../src/lib/cad-satellite.js";

let server;
let mode = "403";
let lastUrl = "";

before(async () => {
  server = http.createServer((req, res) => {
    lastUrl = req.url;
    if (mode === "403") {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("The Google Maps Platform server rejected your request. API key invalid");
    } else if (mode === "quota") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("OVER_QUERY_LIMIT");
    } else if (mode === "hang") {
      return; // never answers -> timeout
    } else {
      res.writeHead(200, { "Content-Type": "image/jpeg" });
      res.end(Buffer.alloc(6000, 1));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.CAD_GOOGLE_STATIC_URL = `http://127.0.0.1:${server.address().port}/staticmap`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
  delete process.env.CAD_GOOGLE_STATIC_URL;
  delete process.env.GOOGLE_MAPS_API_KEY;
});

describe("google static imagery (mocked)", () => {
  it("reports not configured without a key", async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    assert.equal(googleConfigured(), false);
    const result = await fetchSatelliteImage(42, -88, { source: "google" });
    assert.equal(result.ok, false);
    assert.equal(result.code, "not_configured");
  });

  it("invalid key -> key_invalid, quota -> quota, hang -> timeout", async () => {
    process.env.GOOGLE_MAPS_API_KEY = "test-key";
    mode = "403";
    assert.equal((await fetchSatelliteImage(42, -88, { source: "google" })).code, "key_invalid");
    mode = "quota";
    assert.equal((await fetchSatelliteImage(42, -88, { source: "google" })).code, "quota");
    mode = "hang";
    assert.equal((await fetchSatelliteImage(42, -88, { source: "google", timeoutMs: 300 })).code, "timeout");
  });

  it("success requests zoom 20, 640x426, scale=2 and reports logical size", async () => {
    process.env.GOOGLE_MAPS_API_KEY = "test-key";
    mode = "ok";
    const result = await fetchSatelliteImage(42.0138, -88.1747, { source: "google", maptype: "hybrid" });
    assert.equal(result.ok, true);
    assert.equal(result.zoom, 20);
    assert.equal(result.widthPx, 640);
    assert.equal(result.heightPx, 426);
    const url = new URL(lastUrl, "http://x");
    assert.equal(url.searchParams.get("scale"), "2");
    assert.equal(url.searchParams.get("size"), "640x426");
    assert.equal(url.searchParams.get("maptype"), "hybrid");
  });
});
