import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const HOSTED_PROJECT_REF = "fhcbnupmdpphzdafmmgd";

export function parseEnvFile(filePath) {
  if (!existsSync(filePath)) return new Map();
  let raw = readFileSync(filePath, "utf8");
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
  const map = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map.set(key, value);
  }
  return map;
}

function hostOf(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return new URL(raw).host;
  } catch {
    return "";
  }
}

export function connectionRisk(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (lower.startsWith("sk_live") || lower.startsWith("pk_live") || lower.startsWith("rk_live")) {
    return "live-stripe";
  }
  if (lower.includes(HOSTED_PROJECT_REF) || lower.includes(".supabase.co")) {
    return "hosted-supabase";
  }
  const host = hostOf(raw);
  if (host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
    if (/postgres(ql)?:\/\//i.test(raw) || /^https?:\/\//i.test(raw)) {
      return `remote-host:${host}`;
    }
  }
  return "";
}

const CONNECTION_KEY = /SUPABASE|DATABASE_URL|POSTGRES|STRIPE|DIRECT_URL|POOLER|RESEND|SMTP|PLAID|OPENAI|JOBBER|WEBHOOK|SESSION_SECRET|ENCRYPTION_KEY/i;

function isExternalCredential(key, value) {
  const raw = String(value || "").trim();
  if (!raw || raw === "mock") return false;
  // OPENAI_API_KEY is allowed in isolated local for CAD/AI assist (not a hosted DB/billing secret).
  return /RESEND|SMTP_PASS|PLAID_SECRET|JOBBER_CLIENT_SECRET|EMAIL_WEBHOOK/i.test(
    key,
  );
}

export function isolationProblems(isolatedEnv) {
  const problems = [];
  for (const [key, value] of isolatedEnv.entries()) {
    if (!CONNECTION_KEY.test(key)) continue;
    const risk = connectionRisk(value) || (isExternalCredential(key, value) ? "external-credential" : "");
    if (risk) problems.push({ key, risk });
  }
  const supabase = isolatedEnv.get("NEXT_PUBLIC_SUPABASE_URL") || "";
  const supabaseHost = hostOf(supabase);
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(supabaseHost)) {
    problems.push({ key: "NEXT_PUBLIC_SUPABASE_URL", risk: "not-loopback" });
  }
  const stripe = isolatedEnv.get("STRIPE_SECRET_KEY") || "";
  if (stripe && !stripe.startsWith("sk_test_")) {
    problems.push({ key: "STRIPE_SECRET_KEY", risk: "not-test-mode" });
  }
  return problems;
}

const SENSITIVE_KEY = /SECRET|KEY|TOKEN|PASSWORD|DATABASE|SUPABASE|STRIPE|WEBHOOK/i;

export function requiredOverrides(sourceEnv, isolatedEnv) {
  const missing = [];
  for (const [key, value] of sourceEnv.entries()) {
    // Local Playwright fixtures — not production hosted credentials.
    if (/^DEV_/i.test(key) || /^SUPER_ADMIN_/i.test(key)) continue;
    // OpenAI is intentional for local CAD assist / AI features.
    if (/^OPENAI_/i.test(key)) continue;
    // Google Maps/Places keys are intentional for CAD Earth / Static Maps / Street View / geocode.
    if (/^GOOGLE_/i.test(key) || /^NEXT_PUBLIC_GOOGLE_/i.test(key)) continue;
    const risk = connectionRisk(value);
    const sensitive = SENSITIVE_KEY.test(key) && String(value || "").trim().length > 0;
    if (!risk && !sensitive) continue;
    if (!isolatedEnv.has(key)) {
      missing.push({ key, risk, reason: "not-overridden" });
      continue;
    }
    const override = isolatedEnv.get(key);
    if (override && override === value) {
      missing.push({ key, risk, reason: "copied-from-source" });
      continue;
    }
    const overrideRisk =
      connectionRisk(override) ||
      (isExternalCredential(key, override) ? "external-credential" : "");
    if (overrideRisk) {
      missing.push({ key, risk: overrideRisk, reason: "override-still-unsafe" });
    }
  }
  return missing;
}

export function loadIsolatedEnv(root = process.cwd()) {
  const isolatedPath = resolve(root, ".env.isolated");
  const isolated = parseEnvFile(isolatedPath);
  const sources = [".env.local", ".env.production"].map((name) => ({
    name,
    env: parseEnvFile(resolve(root, name)),
  }));
  return { isolatedPath, isolated, sources };
}

function printProblems(title, rows) {
  console.error(title);
  for (const row of rows) {
    console.error(`- ${row.key}: ${row.risk}${row.reason ? ` (${row.reason})` : ""}`);
  }
}

export function assertIsolated(root = process.cwd()) {
  const { isolatedPath, isolated, sources } = loadIsolatedEnv(root);
  if (!existsSync(isolatedPath)) {
    console.error("Missing .env.isolated. Refusing to start.");
    return { ok: false, isolated };
  }
  const own = isolationProblems(isolated);
  const overrides = sources.flatMap((source) =>
    requiredOverrides(source.env, isolated).map((row) => ({
      ...row,
      key: `${source.name} ${row.key}`,
    })),
  );
  if (own.length || overrides.length) {
    if (own.length) printProblems("Isolated env is not local-only:", own);
    if (overrides.length) {
      printProblems("Hosted settings are not safely overridden:", overrides);
    }
    return { ok: false, isolated };
  }
  const supabaseHost = hostOf(isolated.get("NEXT_PUBLIC_SUPABASE_URL"));
  console.log(
    JSON.stringify({
      ok: true,
      supabaseHost,
      stripeMode: (isolated.get("STRIPE_SECRET_KEY") || "").startsWith("sk_test_")
        ? "test"
        : "unset",
      emailDisabled: isolated.get("EMAIL_DISABLED") === "1",
    }),
  );
  return { ok: true, isolated };
}

const invokedPath = process.argv[1] || "";
if (invokedPath.endsWith("isolated-env.mjs")) {
  const result = assertIsolated();
  if (!result.ok) process.exit(1);
}
