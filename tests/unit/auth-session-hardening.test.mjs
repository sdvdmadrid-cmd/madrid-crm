import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  signEdgeSessionToken,
  verifyEdgeSessionToken,
} from "../../src/lib/auth-edge.js";

const root = process.cwd();

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8");
}

test("a forged session cookie is rejected and a real signature still verifies", async () => {
  const previous = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "unit-test-session-secret-32chars-min";
  try {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    );
    const body = Buffer.from(
      JSON.stringify({
        role: "owner",
        tenantDbId: "11111111-1111-4111-8111-111111111111",
        userId: "attacker",
        isSubscribed: false,
        iss: "madrid-app",
        aud: "madrid-app-users",
        sv: "2026-05-05-global-logout-1",
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url");
    const forged = `${header}.${body}.not-a-valid-signature`;
    assert.equal(await verifyEdgeSessionToken(forged), null);

    const token = await signEdgeSessionToken({
      role: "owner",
      tenantDbId: "tenant-a",
      userId: "user-a",
    });
    const verified = await verifyEdgeSessionToken(token);
    assert.equal(verified.role, "owner");
    assert.equal(verified.tenantDbId, "tenant-a");
    assert.equal(verified.userId, "user-a");
  } finally {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  }
});

test("middleware does not decode or re-sign an unverified session", () => {
  const src = read("middleware.js");
  assert.doesNotMatch(src, /decodeSessionPayloadUnsafe/);
  assert.match(src, /sessionVerified = Boolean\(edgeSession\)/);
  assert.match(
    src,
    /if \(!sessionVerified \|\| !subscriptionAccess\.cookieWritable\) return response/,
  );
  assert.match(src, /sessionVerified && subscriptionAccess\.cookieWritable/);
});

test("public signup cannot create a platform operator or skip verification", () => {
  const register = read("src/app/api/auth/register/route.js");
  const operators = read("src/lib/platform-operator.js");
  assert.doesNotMatch(register, /isPlatformOperatorEmail/);
  assert.doesNotMatch(register, /activatedWithoutEmailVerification/);
  assert.doesNotMatch(register, /email_confirm:\s*true/);
  assert.match(register, /email_confirm:\s*false/);
  assert.match(register, /EMAIL_DELIVERY_FAILED/);
  assert.match(register, /escapeHtml\(name\)/);
  assert.doesNotMatch(operators, /owner@fieldbaseapp\.com/);
  assert.doesNotMatch(operators, /owner@fieldbaseapp\.net/);
  assert.match(operators, /isPlatformOperatorListConfigured/);
});

test("login only reconciles super_admin when an operator list is configured", () => {
  const src = read("src/lib/supabase-auth.js");
  assert.match(src, /isPlatformOperatorListConfigured\(\)/);
  assert.match(
    src,
    /operatorListConfigured &&\s*!shouldBeSuperAdmin &&\s*currentRole === "super_admin"/,
  );
});
