import test from "node:test";
import assert from "node:assert/strict";
import {
  resolvePostLoginPath,
  sanitizeRedirectPath,
  WORKER_PORTAL_HOME,
} from "../../src/lib/auth-redirect.js";

test("worker post-login defaults to portal payroll", () => {
  assert.equal(resolvePostLoginPath({ role: "worker" }), WORKER_PORTAL_HOME);
});

test("worker redirects cannot target dashboard", () => {
  assert.equal(
    sanitizeRedirectPath("/dashboard", { role: "worker" }),
    "",
  );
  assert.equal(
    sanitizeRedirectPath("/portal/payroll", { role: "worker" }),
    "/portal/payroll",
  );
});