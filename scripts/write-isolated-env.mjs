import { writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { assertIsolated, loadIsolatedEnv, parseEnvFile } from "./isolated-env.mjs";

const root = process.cwd();
const statusText = execSync("npx supabase status -o env", {
  cwd: root,
  encoding: "utf8",
  shell: true,
  stdio: ["ignore", "pipe", "pipe"],
});
const status = new Map();
for (const line of statusText.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq === -1) continue;
  let value = trimmed.slice(eq + 1).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  status.set(trimmed.slice(0, eq).trim(), value);
}

// Prefer classic JWTs (ANON_KEY / SERVICE_ROLE_KEY). The newer sb_* keys
// break PostgREST ("Expected 3 parts in JWT; got 1") with current supabase-js.
const publishable =
  status.get("ANON_KEY") ||
  status.get("SUPABASE_ANON_KEY") ||
  status.get("SUPABASE_PUBLISHABLE_KEY") ||
  "";
const service =
  status.get("SERVICE_ROLE_KEY") ||
  status.get("SUPABASE_SERVICE_ROLE_KEY") ||
  status.get("SUPABASE_SECRET_KEY") ||
  "";
const apiUrl = status.get("API_URL") || "http://127.0.0.1:54321";
const dbUrl =
  status.get("DB_URL") || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

if (!publishable || !service || !apiUrl.includes("127.0.0.1")) {
  console.error("Local Supabase status did not return loopback credentials. Refusing to write .env.isolated.");
  process.exit(1);
}
if (!String(publishable).includes(".") || !String(service).includes(".")) {
  console.error("Local Supabase keys are not JWTs. Refusing to write .env.isolated.");
  process.exit(1);
}

const { sources } = loadIsolatedEnv(root);
const isolated = new Map();
// Blank hosted/production secrets, but keep local DEV_* login fixtures so
// Playwright can authenticate against the isolated Supabase.
const preserveKey =
  /^(DEV_|SUPER_ADMIN_|NEXT_PUBLIC_APP_|APP_NAME|NODE_ENV|OPENAI_|GOOGLE_|NEXT_PUBLIC_GOOGLE_)/i;
for (const source of sources) {
  for (const [key, value] of source.env.entries()) {
    if (!String(value || "").trim()) continue;
    if (preserveKey.test(key)) {
      isolated.set(key, value);
      continue;
    }
    isolated.set(key, `isolated-blank-${key.length}`);
  }
}

// CAD Static Maps / Street View / CadEarth look for GOOGLE_MAPS_* — reuse Places key when present.
const placesKey = String(isolated.get("GOOGLE_PLACES_API_KEY") || "").trim();
const mapsKey = String(isolated.get("GOOGLE_MAPS_API_KEY") || "").trim();
const publicMapsKey = String(isolated.get("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY") || "").trim();
if (placesKey && !/^isolated-blank/i.test(placesKey)) {
  if (!mapsKey || /^isolated-blank/i.test(mapsKey)) {
    isolated.set("GOOGLE_MAPS_API_KEY", placesKey);
  }
  if (!publicMapsKey || /^isolated-blank/i.test(publicMapsKey)) {
    isolated.set("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", placesKey);
  }
}

const overrides = {
  NEXT_PUBLIC_SUPABASE_URL: apiUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable,
  SUPABASE_SERVICE_ROLE_KEY: service,
  SUPABASE_URL: apiUrl,
  DATABASE_URL: dbUrl,
  DIRECT_URL: dbUrl,
  APP_URL: "http://localhost:3000",
  APP_BASE_URL: "http://localhost:3000",
  SESSION_SECRET: "isolated-local-session-secret-not-production-32",
  ENCRYPTION_KEY: "isolated-local-encryption-key-not-production-32b",
  STRIPE_SECRET_KEY: "sk_test_isolated_local_only",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_isolated_local_only",
  STRIPE_WEBHOOK_SECRET: "whsec_isolated_local_only",
  EMAIL_PROVIDER: "mock",
  EMAIL_DISABLED: "1",
  // Required for Playwright / local isolated verification (never production).
  DEV_LOGIN_ENABLED: "true",
  NEXT_PUBLIC_DEV_LOGIN_ENABLED: "true",
  RESEND_API_KEY: "",
  // OPENAI_* preserved from .env.local when present (CAD assist / local AI).
  JOBBER_CLIENT_ID: "",
  JOBBER_CLIENT_SECRET: "",
  // Isolated Jobber migration tests — never enable in production.
  JOBBER_GRAPHQL_MOCK: "1",
};
for (const [key, value] of Object.entries(overrides)) {
  isolated.set(key, value);
}

const lines = [];
for (const [key, value] of isolated.entries()) {
  lines.push(`${key}=${value}`);
}
const target = resolve(root, ".env.isolated");
writeFileSync(target, `${lines.join("\n")}\n`, "utf8");

const check = assertIsolated(root);
if (!check.ok) process.exit(1);

const written = parseEnvFile(target);
if (String(written.get("NEXT_PUBLIC_SUPABASE_URL") || "").includes("supabase.co")) {
  console.error("Refusing isolated file that still contains a hosted Supabase host.");
  process.exit(1);
}
console.log("wrote .env.isolated");
