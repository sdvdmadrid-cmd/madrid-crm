import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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
      const candidates = [target, `${target}.js`, `${target}.jsx`];
      const match = candidates.find((candidate) => existsSync(candidate));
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

test("sendEmail uses controlled mock when E2E_FORCE_EMAIL_MOCK=1", async () => {
  const prevForce = process.env.E2E_FORCE_EMAIL_MOCK;
  const prevProvider = process.env.EMAIL_PROVIDER;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.E2E_FORCE_EMAIL_MOCK = "1";
  process.env.EMAIL_PROVIDER = "resend";
  process.env.NODE_ENV = "development";
  try {
    const { sendEmail } = await import("../../src/lib/email.js");
    const result = await sendEmail({
      to: "phase-d-mock@example.com",
      subject: "Phase D mock",
      html: "<p>ok</p>",
      text: "ok",
    });
    assert.equal(result.success, true);
    assert.equal(result.provider, "mock");
    assert.match(String(result.providerMessageId || ""), /^mock_/);
  } finally {
    if (prevForce === undefined) delete process.env.E2E_FORCE_EMAIL_MOCK;
    else process.env.E2E_FORCE_EMAIL_MOCK = prevForce;
    if (prevProvider === undefined) delete process.env.EMAIL_PROVIDER;
    else process.env.EMAIL_PROVIDER = prevProvider;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});
