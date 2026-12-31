import { existsSync, readdirSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createFakeSupabase } from "./fake-supabase.mjs";

/**
 * Loads the real API route handlers with an in-memory database.
 * Import this before any app module.
 */

export const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const apiRoot = join(workspaceRoot, "src/app/api");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "route-harness-secret-that-is-long-enough-0123456789";
process.env.ENCRYPTION_KEY = "route-harness-encryption-key-0123456789abcdef";
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_URL = "http://127.0.0.1:1";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "fake";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
process.env.APP_URL = "http://localhost:3000";
process.env.EMAIL_DISABLED = "1";
process.env.E2E_FORCE_EMAIL_MOCK = "1";
for (const key of [
  "SUPER_ADMIN_EMAIL",
  "SUPER_ADMIN_EMAILS",
  "OPENAI_API_KEY",
  "STRIPE_SECRET_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "REDIS_URL",
]) {
  delete process.env[key];
}

globalThis.fetch = async () => {
  throw new Error("Network is disabled in route tests");
};

export const db = createFakeSupabase();
globalThis.__routeHarness = { client: db.client, cookies: new Map() };

const stub = (source) => ({
  url: `data:text/javascript,${encodeURIComponent(source)}`,
  shortCircuit: true,
});

const CLIENT = "globalThis.__routeHarness.client";
const STUBS = {
  "server-only": "export default {};",
  "@supabase/supabase-js": `export const createClient = () => ${CLIENT};`,
  "@supabase/ssr": `
    const anonymous = { auth: { getUser: async () => ({ data: { user: null }, error: null }) } };
    export const createServerClient = () => anonymous;
    export const createBrowserClient = () => anonymous;`,
  "next/headers": `
    export const cookies = async () => ({
      get: (name) => globalThis.__routeHarness.cookies.get(name),
      getAll: () => [...globalThis.__routeHarness.cookies.values()],
      set: () => {}, delete: () => {},
    });
    export const headers = async () => new Headers();`,
  "next/navigation": `
    export const redirect = (path) => { throw Object.assign(new Error("REDIRECT"), { redirectTo: path }); };
    export const notFound = () => { throw new Error("NOT_FOUND"); };`,
};

function firstFile(target) {
  return [
    target,
    `${target}.js`,
    `${target}.jsx`,
    `${target}.mjs`,
    `${target}.json`,
    join(target, "index.js"),
  ].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return stub(STUBS[specifier]);

    let target = "";
    if (specifier.startsWith("@/")) {
      target = resolve(workspaceRoot, "src", specifier.slice(2));
    } else if (
      specifier.startsWith(".") &&
      context.parentURL?.startsWith("file:") &&
      !context.parentURL.includes("/node_modules/")
    ) {
      target = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
    } else if (/^next\/[a-z-]+$/.test(specifier)) {
      return nextResolve(`${specifier}.js`, context);
    }

    if (target) {
      const file = firstFile(target);
      if (file) {
        if (/[\\/]supabase-admin(-core)?\.js$/.test(file)) {
          return stub(`export const supabaseAdmin = ${CLIENT};`);
        }
        const result = { url: pathToFileURL(file).href, shortCircuit: true };
        if (file.endsWith(".json")) result.importAttributes = { type: "json" };
        return result;
      }
    }
    return nextResolve(specifier, context);
  },
});

/** Every route file, as "payroll/employees/[id]" style names. */
export function listRoutes() {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.js") {
        found.push({
          file: full,
          name: relative(apiRoot, dirname(full)).replace(/\\/g, "/"),
        });
      }
    }
  };
  walk(apiRoot);
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

const SAMPLE_PARAMS = { year: "2026", route: ["x"] };

export function sampleParams(name, overrides = {}) {
  const params = {};
  for (const [, spread, key] of name.matchAll(/\[(\.\.\.)?(\w+)\]/g)) {
    const value = overrides[key] ?? SAMPLE_PARAMS[key] ?? "11111111-1111-4111-8111-111111111111";
    params[key] = spread && !Array.isArray(value) ? [value] : value;
  }
  return params;
}

export async function loadRoute(name) {
  return import(pathToFileURL(join(apiRoot, name, "route.js")).href);
}

/** Calls a real handler. `cookie` is a full session cookie string. */
export async function callRoute(name, method, { cookie = "", body, params = {}, query = "" } = {}) {
  const route = await loadRoute(name);
  const values = sampleParams(name, params);
  const path = name.replace(/\[(?:\.\.\.)?(\w+)\]/g, (_match, key) => String(values[key]));
  const { NextRequest } = await import("next/server.js");
  const headers = { origin: "http://localhost:3000", "content-type": "application/json" };
  if (cookie) headers.cookie = cookie;
  const request = new NextRequest(`http://localhost:3000/api/${path}${query}`, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body ?? {}),
  });
  const response = await route[method](request, { params: Promise.resolve(values) });
  const text = await response.clone().text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, json, text, headers: response.headers };
}

export async function sessionCookie(payload) {
  const { createSessionToken, buildSessionCookie } = await import(
    pathToFileURL(join(workspaceRoot, "src/lib/auth.js")).href
  );
  return buildSessionCookie(createSessionToken(payload)).split(";")[0];
}

export function readSetCookie(headers) {
  const all = headers.getSetCookie ? headers.getSetCookie() : [];
  return all.find((cookie) => /session=[^;]/i.test(cookie))?.split(";")[0] || "";
}

const MONEY_KEY =
  /(price|cost|amount|rate$|rates$|salary|profit|margin|gross|net_?pay|revenue|balance|deposit|total$|totals$|subtotal|tax|discount|payment|payout|overhead|markup|wage|deduction|snapshot|ssn|routing|account)/i;
const HARMLESS = /^(totalHours|rawTotals)$/;

/** Paths of money-like keys anywhere in a response, including nested ones. */
export function findMoneyKeys(value, path = "") {
  if (Array.isArray(value)) return value.flatMap((item, index) => findMoneyKeys(item, `${path}[${index}]`));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) => {
    const here = path ? `${path}.${key}` : key;
    const hit = MONEY_KEY.test(key) && !HARMLESS.test(key) ? [here] : [];
    return [...hit, ...findMoneyKeys(item, here)];
  });
}
