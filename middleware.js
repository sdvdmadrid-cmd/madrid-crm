import { NextResponse } from "next/server";
import { verifyEdgeSessionToken, signEdgeSessionToken } from "./src/lib/auth-edge";
import { isLogoutGuardCookieSet } from "./src/lib/auth-logout-guard";
import { createSupabaseMiddlewareClient } from "./src/lib/supabase-ssr";
import {
  decideSubscriptionEntitlement,
  isSubscriptionBypassPath,
  SUBSCRIPTION_ALLOWED_API_PREFIXES,
  SUBSCRIPTION_ALLOWED_PAGE_PREFIXES,
} from "./src/lib/subscription-access-core";
import {
  fetchStripeSubscriptionStatusEdge,
  fetchTenantAccessRevocationEdge,
} from "./src/lib/subscription-access-edge.js";
import {
  csrfBlocksMutation,
  resolveRequestTrustedOrigin,
} from "./src/lib/csrf-origin.js";
import {
  SESSION_COOKIE_NAME,
  expireLegacySessionCookies,
  readRequestSessionCookie,
} from "./src/lib/session-cookie.js";

const AUTH_DEBUG = process.env.NEXT_PUBLIC_AUTH_DEBUG === "1";
const SESSION_TTL_SECONDS = Number(process.env.SESSION_TTL_SECONDS || 60 * 60 * 24 * 7);

function attachDeployHeaders(response) {
  const sha = String(
    process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.NEXT_PUBLIC_BUILD_SHA ||
      "",
  ).slice(0, 12);
  if (sha) {
    response.headers.set("X-Fieldbase-Commit", sha);
  }
  return response;
}
const AUTH_LOG_VERBOSE =
  AUTH_DEBUG && process.env.NODE_ENV !== "production";

function cookieNames(request) {
  return request.cookies.getAll().map((cookie) => cookie.name);
}

const LEGAL_COOKIE_NAME = "cf_legal";

const AUTH_FLOW_BYPASS_PREFIXES = ["/auth", "/verify-email"];

/** Legacy bill-pay network disabled — use /expenses (Bills & Expenses tracker). */
const DISABLED_BILL_PAY_PAGE_PREFIXES = ["/bill-payments", "/payment-methods"];
const DISABLED_PUBLIC_BILL_PAY_PREFIX = "/public/bill-payments";
const DISABLED_BILL_PAY_API_PREFIX = "/api/bill-payments";

function resolveDisabledBillPayTarget(pathname) {
  if (
    pathname === DISABLED_PUBLIC_BILL_PAY_PREFIX ||
    pathname.startsWith(`${DISABLED_PUBLIC_BILL_PAY_PREFIX}/`)
  ) {
    return "public";
  }
  if (
    pathname === DISABLED_BILL_PAY_API_PREFIX ||
    pathname.startsWith(`${DISABLED_BILL_PAY_API_PREFIX}/`)
  ) {
    return "api";
  }
  for (const prefix of DISABLED_BILL_PAY_PAGE_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return "page";
    }
  }
  return "";
}

// ── Distributed Rate Limiter (Edge Runtime, Upstash Redis HTTP) ──────────────
// Uses Upstash Redis when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
// are configured. Falls back to in-memory (single-instance only).
//
// To enable: signup at https://upstash.com, create a Redis DB, copy the
// REST URL and TOKEN into your environment variables.
// ─────────────────────────────────────────────────────────────────────────────

const RL_WINDOW_MS  = 60_000; // 1 minute sliding window
const RL_WRITE_LIMIT = 50;    // POST/PUT/PATCH/DELETE per user per window
const RL_STORE = new Map();   // fallback in-memory store

// Paths exempt from rate limiting (webhooks, async jobs)
const RL_EXEMPT_PATHS = [
  "/api/payments/webhooks",
  "/api/email/webhooks",
  "/api/inngest/",
];

function rateLimitKey(userId, pathname) {
  const prefix = pathname.split("/").slice(0, 4).join("/");
  return `rl:${userId}:${prefix}`;
}

function isRateLimitExempt(pathname) {
  return RL_EXEMPT_PATHS.some((p) => pathname.startsWith(p));
}

// Redis HTTP call via Upstash REST API (works in Edge Runtime)
async function redisIncr(key, windowSeconds) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  try {
    // Pipeline INCR + EXPIRE so rate-limit writes are one round-trip.
    const pipelineRes = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, String(windowSeconds), "NX"],
      ]),
    });
    if (!pipelineRes.ok) return null;
    const rows = await pipelineRes.json();
    const count = Number(rows?.[0]?.result);
    return Number.isFinite(count) ? count : null;
  } catch {
    return null; // Redis unavailable → fall back to in-memory
  }
}

async function checkRateLimit(key, limit) {
  // Try Redis first (distributed — works across all serverless instances)
  const count = await redisIncr(key, Math.ceil(RL_WINDOW_MS / 1000));
  if (count !== null) return count <= limit;

  // Fallback: in-memory (single instance)
  const now = Date.now();
  const entry = RL_STORE.get(key);
  if (!entry || now - entry.windowStart > RL_WINDOW_MS) {
    RL_STORE.set(key, { count: 1, windowStart: now });
    if (RL_STORE.size > 10000) {
      const cutoff = now - RL_WINDOW_MS;
      for (const [k, v] of RL_STORE) {
        if (v.windowStart < cutoff) RL_STORE.delete(k);
      }
    }
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

function rateLimitedResponse() {
  return NextResponse.json(
    { success: false, error: "Too many requests. Please try again in a minute." },
    {
      status: 429,
      headers: {
        "Retry-After": "60",
        "Cache-Control": "private, no-store",
        "X-RateLimit-Limit": "50",
        "X-RateLimit-Window": "60s",
      },
    },
  );
}
// ─────────────────────────────────────────────────────────────────────────────

// Rutas públicas que no requieren autenticación
const PUBLIC_PATHS = [
  "/login",
  "/sign-in",
  "/register",
  "/reset-password",
  "/verify-email",
  "/auth/callback",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/me",
  "/api/auth/register",
  "/api/auth/sync",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/verify-email",
  "/api/auth/resend-verification",
  "/api/health",
  "/api/payments/webhooks",
  "/api/email/webhooks",
  "/api/email/inbound",
  "/_next",
  "/favicon.ico",
  "/robots.txt",
  "/public",
  "/api/public",
  "/quote",
  "/estimate",
  "/progress",
  "/site",
  "/sites",
  "/api/site",
  "/legal",
  "/legal-required",
];

const AUTH_ENTRY_PREFIXES = [
  "/login",
  "/sign-in",
  "/register",
  "/reset-password",
  "/verify-email",
];

const PUBLIC_FAST_PATH_PREFIXES = [
  "/connect-ai",
  "/sites/",
  "/site/",
  "/quote/",
  "/estimate/",
  "/progress/",
  "/pay/",
  "/legal",
  "/public/",
  "/api/site/",
  "/api/public/",
  "/api/health",
  "/api/payments/webhooks",
  "/api/email/webhooks",
  "/api/email/inbound",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/register",
  "/api/auth/sync",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/verify-email",
  "/api/auth/resend-verification",
  "/api/auth/dev-login",
  "/api/connect-ai",
  "/_next/",
  "/favicon.ico",
  "/robots.txt",
];

// Paths that are authenticated but bypass the legal acceptance check
const LEGAL_BYPASS_PREFIXES = [
  "/legal",
  "/legal-required",
  "/login",
  "/register",
  "/reset-password",
  "/verify-email",
  "/auth/callback",
  "/sign-in",
  "/api/auth",
  "/api/legal",
  "/api/public",
  "/quote",
  "/estimate",
  "/api/health",
  "/api/payments/webhooks",
  "/api/email",
  "/_next",
  "/public",
  "/site",
  "/sites",
  "/api/site",
  "/favicon.ico",
  "/robots.txt",
];

function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function isAuthFlowBypassPath(pathname) {
  return AUTH_FLOW_BYPASS_PREFIXES.some(
    (prefix) =>
      pathname === prefix ||
      pathname.startsWith(prefix + "/") ||
      pathname.startsWith(prefix + "?"),
  );
}

function isStaticAssetPath(pathname) {
  if (!pathname || isApiPath(pathname)) return false;
  return /\.(?:ico|png|jpg|jpeg|svg|webp|avif|gif|txt|xml|json|webmanifest|css|js|map)$/i.test(pathname);
}

function isAuthHydrationApiPath(pathname) {
  return pathname === "/api/auth/me" || pathname === "/api/auth/sync";
}

function isAuthEntryPath(pathname) {
  return AUTH_ENTRY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Public routes that never need JWT / Supabase hydration in middleware. */
function isMiddlewarePublicFastPath(pathname) {
  if (isStaticAssetPath(pathname)) return true;
  if (isAuthEntryPath(pathname)) return false;
  if (pathname === "/") return true;
  return PUBLIC_FAST_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

function tryPublicFastPath(request) {
  const { pathname } = request.nextUrl;
  if (!isMiddlewarePublicFastPath(pathname)) return null;

  if (pathname === "/" || pathname === "") {
    const slug = resolveWebsiteSlugFromHost(request);
    if (slug) return null;
  }

  return attachDeployHeaders(NextResponse.next());
}

function isLegalBypassPath(pathname) {
  return LEGAL_BYPASS_PREFIXES.some(
    (prefix) =>
      pathname === prefix ||
      pathname.startsWith(prefix + "/") ||
      pathname.startsWith(prefix + "?"),
  );
}

function legalRequiredApiResponse() {
  return NextResponse.json(
    {
      success: false,
      error: "Legal acceptance required before using the platform.",
      code: "LEGAL_REQUIRED",
    },
    {
      status: 403,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Legal-Required": "true",
      },
    },
  );
}

function subscriptionRequiredApiResponse() {
  return NextResponse.json(
    {
      success: false,
      error:
        "Your subscription is inactive. Subscribe to continue using FieldBase.",
      code: "SUBSCRIPTION_REQUIRED",
    },
    {
      status: 403,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Subscription-Required": "true",
      },
    },
  );
}

function isSubscriptionBypassPathname(pathname) {
  return isSubscriptionBypassPath(
    pathname,
    SUBSCRIPTION_ALLOWED_API_PREFIXES,
    SUBSCRIPTION_ALLOWED_PAGE_PREFIXES,
  );
}

function parseLegalCookie(rawValue) {
  const raw = String(rawValue || "").trim();
  if (!raw) return { tenantId: "", version: "" };

  const separator = raw.indexOf("::");
  if (separator === -1) {
    return { tenantId: "", version: raw };
  }

  return {
    tenantId: raw.slice(0, separator).trim(),
    version: raw.slice(separator + 2).trim(),
  };
}

function unauthenticatedApiResponse() {
  return NextResponse.json(
    { success: false, error: "Unauthenticated" },
    {
      status: 401,
      headers: {
        "Cache-Control":
          "private, no-store, no-cache, must-revalidate, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
        Vary: "Cookie, Authorization",
        "X-Auth-Proxy": "enforced",
      },
    },
  );
}

async function resolveSlugByCustomHostnameEdge(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return "";

  // Skip Supabase lookup for the FieldBase app host itself (apex / www / app / api).
  // Custom contractor domains still resolve below.
  const configuredDomain = String(process.env.NEXT_PUBLIC_SITE_DOMAIN || "fieldbaseapp.net")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
  if (configuredDomain) {
    if (
      host === configuredDomain ||
      host === `www.${configuredDomain}` ||
      host === `app.${configuredDomain}` ||
      host === `api.${configuredDomain}`
    ) {
      return "";
    }
  }
  // Common production host aliases when NEXT_PUBLIC_SITE_DOMAIN is a marketing brand.
  if (
    host === "fieldbaseapp.net" ||
    host === "www.fieldbaseapp.net" ||
    host === "app.fieldbaseapp.net"
  ) {
    return "";
  }

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !key) return "";

  try {
    const res = await fetch(
      `${base}/rest/v1/contractor_website_domains?hostname=eq.${encodeURIComponent(host)}&verified_at=not.is.null&select=slug&limit=1`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
        next: { revalidate: 300 },
      },
    );
    if (!res.ok) return "";
    const rows = await res.json();
    return String(rows?.[0]?.slug || "").trim().toLowerCase();
  } catch {
    return "";
  }
}

function resolveWebsiteSlugFromHost(request) {
  const hostHeader = String(request.headers.get("host") || "").trim().toLowerCase();
  if (!hostHeader) return "";

  const hostname = hostHeader.split(":")[0];
  if (!hostname.includes(".")) return "";
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return "";

  const configuredDomain = String(process.env.NEXT_PUBLIC_SITE_DOMAIN || "FieldBase.com")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "");

  if (!configuredDomain || !hostname.endsWith(configuredDomain)) return "";

  const suffix = `.${configuredDomain}`;
  if (!hostname.endsWith(suffix)) return "";

  const subdomain = hostname.slice(0, -suffix.length);
  if (!subdomain || ["www", "app", "api"].includes(subdomain)) return "";
  return subdomain;
}

function notFoundResponse() {
  return new NextResponse("Not Found", {
    status: 404,
    headers: {
      "Cache-Control": "public, max-age=60",
    },
  });
}

function csrfResponseForApi(request, pathname) {
  if (!pathname.startsWith("/api/")) return null;
  const authorization = String(request.headers.get("authorization") || "");
  const decision = csrfBlocksMutation({
    method: request.method,
    hasSessionCookie: Boolean(readRequestSessionCookie(request)),
    hasBearerToken: authorization.toLowerCase().startsWith("bearer "),
    trustedOrigin: resolveRequestTrustedOrigin(
      request.url,
      process.env.APP_BASE_URL,
    ),
    originHeader: request.headers.get("origin"),
    refererHeader: request.headers.get("referer"),
  });
  if (!decision) return null;
  return NextResponse.json(
    { success: false, error: decision.error },
    {
      status: decision.status,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;

  const csrfResponse = csrfResponseForApi(request, pathname);
  if (csrfResponse) return csrfResponse;

  if (pathname === "/estimate-builder" || pathname.startsWith("/estimate-builder/")) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/estimates/new";
    const clientId = request.nextUrl.searchParams.get("clientId");
    const legacyId = request.nextUrl.searchParams.get("id");
    if (clientId) redirectUrl.searchParams.set("clientId", clientId);
    if (legacyId) redirectUrl.searchParams.set("legacyBuilderId", legacyId);
    return NextResponse.redirect(redirectUrl, 308);
  }

  if (pathname === "/api/estimate-builder" || pathname.startsWith("/api/estimate-builder/")) {
    return NextResponse.json(
      {
        success: false,
        error:
          "The legacy Estimate Builder API was retired. Use /api/estimates and /estimates/new instead.",
        code: "ESTIMATE_BUILDER_RETIRED",
      },
      { status: 410, headers: { "Content-Type": "application/json" } },
    );
  }

  // Legacy public quote links may use /quotes/<token>. Redirect those to /quote/<token>
  // so clients never land on authenticated dashboard routes.
  const disabledBillPayTarget = resolveDisabledBillPayTarget(pathname);
  if (disabledBillPayTarget === "public") {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/";
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }
  // Disable legacy bill-pay pages for everyone (including anonymous). Authenticated
  // contractors previously only hit this after session hydrate, so the shell leaked.
  if (disabledBillPayTarget === "page") {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/expenses";
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }
  if (disabledBillPayTarget === "api") {
    return NextResponse.json(
      {
        success: false,
        error:
          "Bill pay to external billers is not available. Use Expenses to track bills, or Invoices to collect from clients.",
        code: "BILL_PAY_DISABLED",
      },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  if (pathname.startsWith("/quotes/")) {
    const maybeToken = String(pathname.split("/")[2] || "").trim();
    const isTokenLike = /^[a-zA-Z0-9_]{24,}$/.test(maybeToken);
    if (isTokenLike) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = `/quote/${maybeToken}`;
      return NextResponse.redirect(redirectUrl);
    }
  }

  if (AUTH_DEBUG) {
    console.info("[middleware] entry", {
      pathname,
      method: request.method,
      cookieNames: cookieNames(request),
    });
  }

  if (isAuthFlowBypassPath(pathname)) {
    if (AUTH_LOG_VERBOSE) {
      console.info("[middleware] bypassing auth for auth-flow route", {
        pathname,
        note: "callback is never blocked by middleware before exchange",
      });
    }
    return attachDeployHeaders(NextResponse.next());
  }

  const publicFastResponse = tryPublicFastPath(request);
  if (publicFastResponse) {
    return publicFastResponse;
  }

  const response = attachDeployHeaders(NextResponse.next());

  const sessionCookie =
    readRequestSessionCookie(request);

  let edgeSession = null;
  let sessionVerified = false;
  if (sessionCookie) {
    try {
      edgeSession = await verifyEdgeSessionToken(sessionCookie);
      sessionVerified = Boolean(edgeSession);
    } catch (edgeVerifyError) {
      edgeSession = null;
      sessionVerified = false;
      console.warn("[middleware] edge session verify threw", {
        pathname,
        error: edgeVerifyError?.message || String(edgeVerifyError),
      });
    }
  }

  let supabaseUser = null;
  if (!edgeSession) {
    try {
      const supabase = createSupabaseMiddlewareClient(request, response);
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();
      supabaseUser = user || null;

      if (AUTH_LOG_VERBOSE) {
        console.info("[middleware] supabase hydration", {
          pathname,
          hasEdgeSession: Boolean(edgeSession),
          hasCookie: Boolean(sessionCookie),
          hasSupabaseUser: Boolean(supabaseUser),
          supabaseError: error?.message || null,
        });
      }
    } catch (supabaseError) {
      console.warn("[middleware] supabase hydration threw", {
        pathname,
        error: supabaseError?.message || String(supabaseError),
      });
    }
  }

  const hasConfirmedSupabaseUser =
    Boolean(supabaseUser?.id) && Boolean(supabaseUser?.email_confirmed_at);

  if (["/verify-email", "/sign-in", "/login"].includes(pathname)) {
    if (AUTH_LOG_VERBOSE) {
      console.info("[middleware] login-page check", {
        pathname,
        hasCookie: Boolean(sessionCookie),
        hasEdgeSession: Boolean(edgeSession),
        hasConfirmedSupabaseUser,
      });
    }
    // Only redirect when the authoritative app session cookie is valid.
    // A leftover Supabase browser session after logout must not skip the login page.
    // The logout guard blocks redirect when the user explicitly signed out but cookies linger.
    if (edgeSession && !isLogoutGuardCookieSet(request)) {
      const url = request.nextUrl.clone();
      const sessionRole = String(edgeSession?.role || "").toLowerCase();
      url.pathname =
        sessionRole === "super_admin" ? "/owner/overview" : "/dashboard";
      if (AUTH_LOG_VERBOSE) {
        console.info("[middleware] redirect public auth page -> dashboard", {
          pathname,
          redirectDestination: url.pathname,
          hasEdgeSession: Boolean(edgeSession),
        });
      }
      return NextResponse.redirect(url);
    }
  }

  if (pathname === "/website-builder") {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/website";
    if (AUTH_DEBUG) {
      console.info("[middleware] redirect website-builder -> website", {
        pathname,
        redirectDestination: redirectUrl.pathname,
      });
    }
    return NextResponse.redirect(redirectUrl);
  }

  const hostHeader = String(request.headers.get("host") || "").trim().toLowerCase();
  const hostname = hostHeader.split(":")[0];
  const customDomainSlug = await resolveSlugByCustomHostnameEdge(hostname);
  const subdomainSlug = customDomainSlug || resolveWebsiteSlugFromHost(request);
  if (subdomainSlug) {
    // Public tenant subdomains must only serve the published website.
    // This prevents app/dashboard/API mixing on the public share URL.
    if (isApiPath(pathname)) {
      if (pathname.startsWith("/api/site/")) {
        return response;
      }
      return notFoundResponse();
    }

    if (!isStaticAssetPath(pathname) && !pathname.startsWith("/_next")) {
      const rewriteUrl = request.nextUrl.clone();
      if (pathname === "/request" || pathname.startsWith("/request/")) {
        rewriteUrl.pathname = `/sites/${subdomainSlug}/request`;
      } else if (pathname === "/" || pathname === "") {
        rewriteUrl.pathname = `/sites/${subdomainSlug}`;
      } else {
        return notFoundResponse();
      }
      return NextResponse.rewrite(rewriteUrl);
    }
  }

  // Permitir la raíz (landing page pública) y rutas públicas
  if (
    pathname === "/" ||
    PUBLIC_PATHS.some((p) => pathname.startsWith(p)) ||
    isStaticAssetPath(pathname)
  ) {
    return response;
  }

  if (!edgeSession && hasConfirmedSupabaseUser) {
    // Allow page navigation and auth hydration endpoints while app cookie sync completes.
    if (!isApiPath(pathname) || isAuthHydrationApiPath(pathname)) {
      if (AUTH_LOG_VERBOSE) {
        console.info("[middleware] allowing request while auth loading", {
          pathname,
          userId: supabaseUser.id,
        });
      }
      return response;
    }
  }

  if (!sessionCookie) {
    if (isApiPath(pathname)) {
      if (AUTH_LOG_VERBOSE) {
        console.info("[middleware] missing app session cookie on API route", {
          pathname,
          action: "defer_to_route_handler_auth",
        });
      }
      return response;
    }
    if (AUTH_LOG_VERBOSE) {
      console.info("[middleware] missing app session cookie on page route", {
        pathname,
        action: "allow_client_hydration",
      });
    }
    return response;
  }

  // Validar token
  const session = edgeSession;
  if (!session) {
    if (isApiPath(pathname)) {
      if (AUTH_LOG_VERBOSE) {
        console.info("[middleware] invalid app session token on API route", {
          pathname,
          action: "defer_to_route_handler_auth",
        });
      }
      return response;
    }
    if (AUTH_LOG_VERBOSE) {
      console.info("[middleware] invalid app session token on page route", {
        pathname,
        action: "allow_client_hydration",
      });
    }
    return response;
  }

  const sessionRole = String(session?.role || "").toLowerCase();

  const isPlatformOperatorPath =
    pathname.startsWith("/owner") ||
    pathname.startsWith("/api/admin") ||
    pathname.startsWith("/api/platform") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/");

  if (isPlatformOperatorPath && sessionRole !== "super_admin") {
    if (isApiPath(pathname)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: platform access required" },
        { status: 403 },
      );
    }
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  // Sesión válida, continuar
  // ── Rate limiting on mutations only (GETs defer to route handlers + DB) ──
  if (isApiPath(pathname) && !isRateLimitExempt(pathname)) {
    const method = request.method || "GET";
    const isWrite = ["POST", "PUT", "PATCH", "DELETE"].includes(
      method.toUpperCase(),
    );
    if (isWrite) {
      const userId = String(session?.userId || session?.sub || "anon");
      const key = rateLimitKey(userId, pathname);
      const allowed = await checkRateLimit(key, RL_WRITE_LIMIT);
      if (!allowed) {
        return rateLimitedResponse();
      }
    }
  }

  // ── Legal acceptance enforcement ──
  if (!isLegalBypassPath(pathname)) {
    const legalCookie = request.cookies.get(LEGAL_COOKIE_NAME)?.value || "";
    const parsed = parseLegalCookie(decodeURIComponent(legalCookie));
    const sessionTenantId = String(
      session?.tenantDbId || session?.tenantId || session?.userId || "",
    ).trim();

    // Backward-safe behavior:
    // - Preferred cookie format: tenantId::version
    // - Legacy cookie format (version only) is temporarily allowed by middleware,
    //   while API routes enforce tenant+version in DB.
    const legalAccepted = Boolean(
      parsed.version &&
        ((parsed.tenantId && parsed.tenantId === sessionTenantId) ||
          (!parsed.tenantId && sessionTenantId)),
    );

    if (!legalAccepted) {
      if (isApiPath(pathname)) {
        return legalRequiredApiResponse();
      }
      const url = request.nextUrl.clone();
      url.pathname = "/legal-required";
      url.searchParams.set("next", pathname);
      if (AUTH_DEBUG) {
        console.info("[middleware] redirect legal required", {
          pathname,
          redirectDestination: `${url.pathname}${url.search}`,
        });
      }
      return NextResponse.redirect(url);
    }
  }

  // Workers cannot subscribe, and a trial lives on the owner's login, not theirs.
  // Their clock screen stays reachable; requireBusinessAccess exempts them the same way.
  const isWorkerPortalPage =
    sessionRole === "worker" && pathname.startsWith("/portal/");

  // ── Subscription / trial enforcement ──
  if (
    sessionRole !== "super_admin" &&
    !isWorkerPortalPage &&
    !isSubscriptionBypassPathname(pathname)
  ) {
    const tenantDbId = String(session?.tenantDbId || session?.userId || "").trim();
    const revocationLookup = await fetchTenantAccessRevocationEdge(tenantDbId);
    const subscriptionLookup =
      revocationLookup.outcome === "revoke"
        ? { outcome: "none", status: null, granting: false, rowId: null }
        : await fetchStripeSubscriptionStatusEdge(tenantDbId);
    const subscriptionAccess = decideSubscriptionEntitlement({
      role: sessionRole,
      isSubscribed: session?.isSubscribed === true,
      trialEndDate: session?.trialEndDate || null,
      complimentaryAccess: session?.complimentaryAccess === true,
      revocationOutcome: revocationLookup.outcome,
      subscriptionOutcome: subscriptionLookup.outcome,
      stripeSubscriptionStatus: subscriptionLookup.status || "",
      sessionStripeStatus: session?.stripeSubscriptionStatus || "",
    });

    const applySubscriptionCookie = async (response) => {
      if (!sessionVerified || !subscriptionAccess.cookieWritable) return response;
      try {
        const refreshedToken = await signEdgeSessionToken({
          ...session,
          isSubscribed: subscriptionAccess.isSubscribed === true,
          stripeSubscriptionStatus: subscriptionAccess.stripeSubscriptionStatus || "",
          hasBusinessAccess: subscriptionAccess.hasBusinessAccess === true,
          subscriptionState: subscriptionAccess.state,
        });
        response.cookies.set(SESSION_COOKIE_NAME, refreshedToken, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          maxAge: SESSION_TTL_SECONDS,
        });
        expireLegacySessionCookies(response);
      } catch (cookieError) {
        console.warn("[middleware] subscription cookie refresh failed", cookieError);
      }
      return response;
    };

    if (!subscriptionAccess.hasBusinessAccess) {
      if (isApiPath(pathname)) {
        return applySubscriptionCookie(subscriptionRequiredApiResponse());
      }
      const url = request.nextUrl.clone();
      url.pathname = "/subscribe";
      url.search = "";
      if (AUTH_DEBUG) {
        console.info("[middleware] redirect subscription required", {
          pathname,
          state: subscriptionAccess.state,
          redirectDestination: url.pathname,
        });
      }
      console.log("Trial expired:", session?.userId || session?.sub || "unknown");
      console.log("Subscription active:", subscriptionAccess.hasBusinessAccess);
      console.log("Redirecting to /subscribe");
      return applySubscriptionCookie(NextResponse.redirect(url));
    }

    if (sessionVerified && subscriptionAccess.cookieWritable) {
      return applySubscriptionCookie(attachDeployHeaders(NextResponse.next()));
    }
  }

  if (
    sessionVerified &&
    sessionCookie &&
    !request.cookies.get(SESSION_COOKIE_NAME)?.value
  ) {
    response.cookies.set(SESSION_COOKIE_NAME, sessionCookie, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: SESSION_TTL_SECONDS,
    });
    expireLegacySessionCookies(response);
  }
  return response;
}

export const config = {
  // Do not exclude app routes under /public/* (e.g. legacy bill-pay) — only skip
  // static assets and public APIs that intentionally bypass middleware.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|api/public).*)",
  ],
};
