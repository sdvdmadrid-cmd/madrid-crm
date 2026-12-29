import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatPairingCode } from "../../src/lib/tenant-ai-connect-core.js";

describe("formatPairingCode", () => {
  it("normalizes and prefixes company codes", () => {
    assert.equal(formatPairingCode("fb-8a3f2c1d"), "FB-8A3F2C1D");
    assert.equal(formatPairingCode("8a3f2c1d"), "FB-8A3F2C1D");
  });
});