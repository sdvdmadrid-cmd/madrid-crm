import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

describe("api-zone-guard read authorization", () => {
  it("rejects non-read roles before allowing private dashboard APIs", () => {
    const src = readFileSync(
      path.join(root, "src/lib/api-zone-guard.js"),
      "utf8",
    );
    assert.match(src, /canReadTenantData/);
    assert.match(
      src,
      /if \(!canReadTenantData\(ctx\.role\)\)[\s\S]*status:\s*403/,
    );
    assert.match(src, /canWriteOperationalData/);
  });
});
