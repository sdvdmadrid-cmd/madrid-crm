"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import InstantNavigation from "@/components/InstantNavigation";
import PublicPageShell from "@/components/PublicPageShell";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { performClientLogout } from "@/lib/auth-logout-client";
import {
  clearClientLoggedOut,
  isClientLoggedOut,
} from "@/lib/auth-logout-guard.js";
import { supabase } from "@/lib/supabase";
import "@/i18n";
import WorkspaceCompanyCard from "@/components/workspace/WorkspaceCompanyCard";
import { AuthSessionProvider } from "@/context/AuthSessionContext";
import { TenantWorkspaceProvider } from "@/context/TenantWorkspaceContext";
import {
  isOwnerCommandCenterPath,
  isTenantContractorAppPath,
  parseRedirectParam,
  resolvePostLoginPath,
  sanitizeRedirectPath,
  WORKER_PORTAL_HOME,
} from "@/lib/auth-redirect";
import { isPremiumWorkspacePath } from "@/lib/premium-workspace-routes";
import { useStoredUiLanguage } from "@/lib/ui-language";
import { buildPublicWebsitePath } from "@/lib/public-website-routing";
import { usePublishedWebsiteStatus } from "@/hooks/usePublishedWebsiteStatus";
import {
  performAuthHardNavigate,
  recordAuthNavAttempt,
  shouldSkipAuthRedirect,
} from "@/lib/auth-nav";
import { getRoleCapabilities, normalizeAppRole } from "@/lib/access-control";
import {
  EXPIRED_TRIAL_SUBSCRIBE_PATH,
  isSubscriptionExemptPage,
  logExpiredTrialRedirect,
  shouldRestrictForSubscription,
} from "@/lib/subscription-routes";

const LoginAccessPanel = dynamic(
  () => import("@/components/auth/LoginAccessPanel"),
  { ssr: false, loading: () => null },
);
const AppFooter = dynamic(() => import("@/components/site/AppFooter"), {
  loading: () => null,
});
const AiBubbleClient = dynamic(() => import("@/components/AiBubbleClient"), {
  ssr: false,
  loading: () => null,
});
const CrmNavBar = dynamic(() => import("@/components/crm/CrmNavBar"), {
  loading: () => null,
});
const WebsiteBuilderAiProvider = dynamic(
  () =>
    import("@/contexts/WebsiteBuilderAiContext").then((mod) => ({
      default: mod.WebsiteBuilderAiProvider,
    })),
  { loading: ({ children }) => children },
);

const AUTH_DEBUG = process.env.NEXT_PUBLIC_AUTH_DEBUG === "1";
const AUTH_BOOT_TIMEOUT_MS = 10_000;
const AUTH_BOOT_FAILSAFE_MS = 12_000;
const AUTH_BOOT_NETWORK_RETRIES = 4;
const BOOT_FAILSAFE_MESSAGE = "Application failed to load.";

function isTransientAuthBootError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    error?.name === "AbortError" ||
    error?.name === "TypeError" ||
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("load failed")
  );
}

function delay(ms) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function buildLoginRedirectUrl(path) {
  const sanitized = sanitizeRedirectPath(path || "/dashboard");
  if (!sanitized || sanitized.startsWith("/login")) {
    return "/login";
  }
  return `/login?redirect=${encodeURIComponent(sanitized)}`;
}

function maskToken(value) {
  const raw = String(value || "");
  if (!raw) return null;
  if (raw.length <= 12) return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
  return `${raw.slice(0, 6)}...${raw.slice(-6)}`;
}

const initialLogin = {
  email: "",
  password: "",
};

const initialResetPassword = {
  token: "",
  accessToken: "",
  refreshToken: "",
  newPassword: "",
  confirmPassword: "",
};

const initialRegister = {
  name: "",
  companyName: "",
  email: "",
  password: "",
  industry: "landscaping_hardscaping",
};

function tenantLabel(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (!normalized || normalized === "default") {
    return "Principal";
  }
  return String(value || "").trim();
}

function isStrongPassword(value) {
  const password = String(value || "");
  if (password.length < 12) return false;
  if (!/[a-z]/.test(password)) return false;
  if (!/[A-Z]/.test(password)) return false;
  if (!/[0-9]/.test(password)) return false;
  if (!/[^A-Za-z0-9]/.test(password)) return false;
  return true;
}

/** Static shell for SSR + client boot — never blocks forever. */
function AuthBootShell({
  dark = false,
  error = "",
  onRetry,
  onLogout,
  loadingLabel = "Loading your account…",
}) {
  const showError = Boolean(error);
  return (
    <div
      style={{
        minHeight: "100vh",
        background: dark ? "#13161c" : "#f4f5f7",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        padding: 24,
      }}
      aria-busy={showError ? "false" : "true"}
      aria-label={showError ? "Application load error" : "Loading"}
      data-testid="auth-boot-shell"
      suppressHydrationWarning
    >
      {showError ? (
        <>
          <p
            style={{
              margin: 0,
              maxWidth: 420,
              textAlign: "center",
              color: dark ? "#e2e8f0" : "#334155",
              lineHeight: 1.5,
              fontWeight: 600,
            }}
            suppressHydrationWarning
          >
            {error}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                style={{
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  borderRadius: 8,
                  padding: "10px 16px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Retry
              </button>
            ) : null}
            {onLogout ? (
              <button
                type="button"
                onClick={onLogout}
                style={{
                  border: `1px solid ${dark ? "#475569" : "#cbd5e1"}`,
                  background: "transparent",
                  color: dark ? "#e2e8f0" : "#0f172a",
                  borderRadius: 8,
                  padding: "10px 16px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Log out
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p style={{ margin: 0, color: dark ? "#94a3b8" : "#64748b" }} suppressHydrationWarning>
          {loadingLabel}
        </p>
      )}
    </div>
  );
}

export default function AuthShell({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const isDedicatedLoginPage = pathname === "/login";
  const isRegisterPage = pathname === "/register";
  const isResetPasswordPage = pathname === "/reset-password";
  const isAuthEntryPage =
    isDedicatedLoginPage || isRegisterPage || isResetPasswordPage;
  const isSubscribePage =
    pathname === EXPIRED_TRIAL_SUBSCRIBE_PATH ||
    pathname?.startsWith(`${EXPIRED_TRIAL_SUBSCRIBE_PATH}/`);
  const isVerifyEmailPage = pathname === "/verify-email";
  const [trialExpiredParam, setTrialExpiredParam] = useState(false);
  const [loginFailedAttempts, setLoginFailedAttempts] = useState(0);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      setTrialExpiredParam(params.get("trial_expired") === "1");
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isDedicatedLoginPage) return;

    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const queryMode = searchParams.get("mode") || "";
    const queryToken =
      searchParams.get("token") ||
      searchParams.get("reset_token") ||
      searchParams.get("token_hash") ||
      "";
    const hashToken = hashParams.get("token") || hashParams.get("token_hash") || "";
    const hashType = hashParams.get("type") || "";
    const hasRecoveryHashSession =
      hashType === "recovery" && Boolean(hashParams.get("access_token") || hashToken);
    const hasRecoveryQueryToken =
      queryMode === "reset-password" && Boolean(queryToken);

    if (!hasRecoveryHashSession && !hasRecoveryQueryToken) {
      return;
    }

    const target = `/reset-password${window.location.search}${window.location.hash}`;
    window.location.replace(target);
  }, [isDedicatedLoginPage]);

  const { t, i18n } = useTranslation();
  const [uiLanguage, setUiLanguage] = useStoredUiLanguage();
  const UI_LANGUAGE_OPTIONS = [
    { value: "en", label: "🇺🇸 English" },
    { value: "es", label: "🇲🇽 Español" },
    { value: "pl", label: "🇵🇱 Polski" },
  ];
  const isPublicQuotePage = pathname?.startsWith("/quote/");
  const isPublicEstimatePage = pathname?.startsWith("/estimate/");
  // Public job progress timeline shared with clients (tokenized URL).
  const isPublicProgressPage = pathname?.startsWith("/progress/");
  const isPublicSitePage =
    pathname?.startsWith("/site/") || pathname?.startsWith("/sites/");
  const isPublicBillPaymentsPage = pathname?.startsWith("/public/bill-payments");
  const isPublicLegalPage = pathname === "/legal" || pathname?.startsWith("/legal#") || pathname === "/legal-required";
  const isConnectAiPage =
    pathname === "/connect-ai" || pathname?.startsWith("/connect-ai/");
  const isMarketingHomePage = pathname === "/";
  const isPremiumWorkspace = isPremiumWorkspacePath(pathname);
  const isPublicPage =
    isPublicQuotePage ||
    isPublicEstimatePage ||
    isPublicProgressPage ||
    isPublicSitePage ||
    isPublicBillPaymentsPage ||
    isPublicLegalPage ||
    isConnectAiPage ||
    isMarketingHomePage ||
    isVerifyEmailPage;
  const [hasMounted, setHasMounted] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [authBootError, setAuthBootError] = useState("");
  const [authHydrating, setAuthHydrating] = useState(!isPublicPage);
  const authBootstrappedRef = useRef(false);
  const authUserRef = useRef(null);
  const pathnameRef = useRef(pathname);
  const lastAuthNavRef = useRef({ target: "", at: 0 });
  const loginTransitionRef = useRef(0);
  const bootstrapInFlightRef = useRef(null);
  const postLoginNavRef = useRef(false);
  const [authUser, setAuthUser] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState("login");
  const [pendingEmail, setPendingEmail] = useState("");
  const [forgotPasswordEmail, setForgotPasswordEmail] = useState("");
  const [loginForm, setLoginForm] = useState(initialLogin);
  const [registerForm, setRegisterForm] = useState(initialRegister);
  const [resetPasswordForm, setResetPasswordForm] =
    useState(initialResetPassword);
  const [submitting, setSubmitting] = useState(false);
  const websiteStatus = usePublishedWebsiteStatus(
    Boolean(authUser) &&
      String(authUser?.role || "").toLowerCase() !== "super_admin",
  );

  const safeAuthReplace = useCallback(
    (target) => {
      const destination = String(target || "").trim();
      if (!destination || !destination.startsWith("/")) return;

      const now = Date.now();
      if (
        lastAuthNavRef.current.target === destination &&
        now - lastAuthNavRef.current.at < 400
      ) {
        return;
      }
      lastAuthNavRef.current = { target: destination, at: now };
      router.replace(destination);
    },
    [router],
  );

  const normalizeSessionUser = useCallback((user) => {
    if (!user || typeof user !== "object") return null;
    const role = normalizeAppRole(user.role);
    return {
      ...user,
      capabilities: user.capabilities || getRoleCapabilities(role),
    };
  }, []);

  const completeAuthTransition = useCallback(
    (user, destination) => {
      const normalized = normalizeSessionUser(user);
      if (!normalized?.userId) return false;

      clearClientLoggedOut();
      loginTransitionRef.current = Date.now();
      postLoginNavRef.current = true;
      authBootstrappedRef.current = true;
      authUserRef.current = normalized;
      setAuthUser(normalized);
      setAuthChecked(true);
      setAuthBootError("");
      setError("");
      setNotice("");

      const dest = String(destination || "/dashboard").trim();
      console.log("LOGIN TRANSITION", { userId: normalized.userId, dest });
      if (dest.startsWith("/") && dest !== pathnameRef.current) {
        safeAuthReplace(dest);
      }
      return true;
    },
    [normalizeSessionUser, safeAuthReplace],
  );

  const resolveAuthRedirect = useCallback(
    (user) => {
      if (typeof window === "undefined") {
        return resolvePostLoginPath(user);
      }
      const params = new URLSearchParams(window.location.search);
      const redirectParam = parseRedirectParam(params);
      return resolvePostLoginPath(user, redirectParam, {
        currentPath: pathname || "",
      });
    },
    [pathname],
  );

  const isOwnerCommandCenter = isOwnerCommandCenterPath(pathname);

  useLayoutEffect(() => {
    setHasMounted(true);
    if (typeof console !== "undefined") {
      console.log("APP STARTED", pathnameRef.current);
    }
  }, []);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  useEffect(() => {
    if (!hasMounted || !isDedicatedLoginPage) return;
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const raw = parseRedirectParam(params);
    if (!raw) return;

    const sanitized = sanitizeRedirectPath(raw);
    if (raw === sanitized) return;

    const nextUrl = sanitized
      ? `/login?redirect=${encodeURIComponent(sanitized)}`
      : "/login";
    window.history.replaceState({}, "", nextUrl);
  }, [hasMounted, isDedicatedLoginPage]);

  useEffect(() => {
    if (!hasMounted) return;
    if (isAuthEntryPage) {
      setAuthChecked(true);
    }
  }, [hasMounted, isAuthEntryPage]);

  useEffect(() => {
    if (!hasMounted || typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) reg.unregister();
      });
    }
  }, [hasMounted]);

  useEffect(() => {
    if (!hasMounted || !authChecked || !authUser) return;
    if (!isDedicatedLoginPage && !isRegisterPage) return;
    if (postLoginNavRef.current) return;

    const destination = resolveAuthRedirect(authUser);
    if (!destination || destination === pathname) return;
    console.log("AUTH ENTRY REDIRECT", destination);
    safeAuthReplace(destination);
  }, [
    hasMounted,
    authChecked,
    authUser,
    isDedicatedLoginPage,
    isRegisterPage,
    pathname,
    resolveAuthRedirect,
    safeAuthReplace,
  ]);

  useEffect(() => {
    if (!hasMounted || !authChecked || !authUser) return;
    if (String(authUser.role || "").toLowerCase() !== "super_admin") return;
    if (!isTenantContractorAppPath(pathname)) return;
    safeAuthReplace("/owner/overview");
  }, [hasMounted, authChecked, authUser, pathname, safeAuthReplace]);

  // Do NOT hard-redirect to /login when authUser is null on protected routes.
  // Middleware already guards routes; hard-navigating to /login while the session
  // cookie is valid causes an infinite /dashboard ↔ /login reload loop (white/black blink).

  useEffect(() => {
    if (!hasMounted || !authChecked || authUser) return;
    if (!isRegisterPage) return;
    router.replace("/login?mode=register");
  }, [hasMounted, authChecked, authUser, isRegisterPage, router]);

  useEffect(() => {
    if (isPublicPage) {
      setAuthHydrating(false);
      return;
    }

    setAuthHydrating(true);

    // Resolve hydration immediately when there is no browser session (avoids stuck Loading).
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        setAuthHydrating(false);
      }
    });

    // Listen for Supabase browser-side SIGNED_IN events (password login, token refresh).
    // Only sync when Supabase has an ACTIVE session — never call sync with null to
    // avoid any chance of wiping the app cookie set by the server callback.
    const syncServerSession = async (trigger, event, session) => {
      if (isClientLoggedOut()) {
        setAuthHydrating(false);
        return;
      }

      if (
        loginTransitionRef.current &&
        Date.now() - loginTransitionRef.current < 5000
      ) {
        setAuthHydrating(false);
        return;
      }

      if (AUTH_DEBUG) {
        console.info("[auth:onAuthStateChange] event", {
          pathname,
          trigger,
          event,
          hasSession: Boolean(session),
          userId: session?.user?.id || null,
          accessToken: maskToken(session?.access_token),
          refreshToken: maskToken(session?.refresh_token),
        });
      }

      if (!session) {
        // No Supabase browser session — this is normal after email-verification
        // callback (session is server-side only). Signal hydration done.
        setAuthHydrating(false);
        return;
      }
      try {
        const syncRes = await fetch("/api/auth/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ trigger, event, hasSession: true }),
        });
        if (AUTH_DEBUG) {
          console.info("[auth:onAuthStateChange] sync response", {
            pathname,
            status: syncRes.status,
            ok: syncRes.ok,
          });
        }
      } catch (syncError) {
        console.error("[auth:onAuthStateChange] sync failed", {
          trigger,
          event,
          error: syncError?.message || "unknown_error",
        });
      } finally {
        setAuthHydrating(false);
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      syncServerSession("listener", event, session);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [isPublicPage]);

  useEffect(() => {
    if (!AUTH_DEBUG) return;
    if (typeof window === "undefined") return;
    if (isPublicPage) return;

    const run = async () => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();
        console.info("[authshell] supabase.getSession", {
          pathname,
          hasSession: Boolean(session),
          userId: session?.user?.id || null,
          accessToken: maskToken(session?.access_token),
          refreshToken: maskToken(session?.refresh_token),
          error: sessionError?.message || null,
        });

        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();
        console.info("[authshell] supabase.getUser", {
          pathname,
          hasUser: Boolean(user),
          userId: user?.id || null,
          emailConfirmedAt: user?.email_confirmed_at || null,
          error: userError?.message || null,
        });
      } catch (error) {
        console.warn("[authshell] supabase session debug failed", {
          pathname,
          error: error?.message || "unknown_error",
        });
      }
    };

    run();
  }, [isPublicPage, pathname]);

  const detectMobileViewport = useCallback(() => {
    if (typeof window === "undefined") return false;

    const candidateWidths = [
      window.innerWidth,
      window.visualViewport?.width,
      document?.documentElement?.clientWidth,
    ].filter((value) => Number.isFinite(value) && value > 0);

    const viewportWidth =
      candidateWidths.length > 0 ? Math.min(...candidateWidths) : 1440;
    const coarsePointer =
      window.matchMedia?.("(pointer: coarse)")?.matches || false;
    const touchCapable =
      coarsePointer ||
      (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0);

    // Treat phones and touch-first small tablets as mobile navigation mode.
    return viewportWidth <= 1200 || (touchCapable && viewportWidth <= 1366);
  }, []);

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    detectMobileViewport(),
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const updateViewport = () => {
      setIsMobileViewport(detectMobileViewport());
    };

    updateViewport();
    window.addEventListener("resize", updateViewport);
    window.addEventListener("orientationchange", updateViewport);

    const mediaQuery = window.matchMedia?.("(max-width: 1200px)");
    const onMediaChange = () => updateViewport();
    if (mediaQuery?.addEventListener) {
      mediaQuery.addEventListener("change", onMediaChange);
    } else if (mediaQuery?.addListener) {
      mediaQuery.addListener(onMediaChange);
    }

    const visualViewport = window.visualViewport;
    if (visualViewport) {
      visualViewport.addEventListener("resize", updateViewport);
    }

    return () => {
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("orientationchange", updateViewport);
      if (mediaQuery?.removeEventListener) {
        mediaQuery.removeEventListener("change", onMediaChange);
      } else if (mediaQuery?.removeListener) {
        mediaQuery.removeListener(onMediaChange);
      }
      if (visualViewport) {
        visualViewport.removeEventListener("resize", updateViewport);
      }
    };
  }, [detectMobileViewport]);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const storedAttempts = Number(
      window.sessionStorage.getItem("cf-login-failed-attempts") || 0,
    );
    setLoginFailedAttempts(
      Number.isFinite(storedAttempts) ? storedAttempts : 0,
    );
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(
      "cf-login-failed-attempts",
      String(loginFailedAttempts),
    );
  }, [loginFailedAttempts]);

  // Handle ?auth_error= set by verify-email redirect
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const authError = params.get("auth_error");
    const modeParam = params.get("mode");
    const resetToken =
      params.get("token") ||
      params.get("reset_token") ||
      params.get("token_hash") ||
      hashParams.get("token") ||
      hashParams.get("token_hash");
    const accessToken = hashParams.get("access_token") || "";
    const refreshToken = hashParams.get("refresh_token") || "";
    const hashType = hashParams.get("type") || "";
    const hasRecoverySession = hashType === "recovery" && Boolean(accessToken);

    if (
      (modeParam === "reset-password" || isResetPasswordPage || hasRecoverySession) &&
      (resetToken || hasRecoverySession)
    ) {
      setMode("reset-password");
      setResetPasswordForm((current) => ({
        ...current,
        token: resetToken,
        accessToken,
        refreshToken,
      }));
      setNotice("");
      setError("");
      return;
    }

    if (isResetPasswordPage) {
      setMode("reset-password");
      setNotice("");
      setError(resetToken ? "" : t("auth.noResetToken"));
      return;
    }

    if (!authError) return;
    // ?verified=1: session creation failed but email IS confirmed — no loop
    const verifiedParam = params.get("verified");
    if (verifiedParam === "1") {
      setMode("login");
      setNotice(t("auth.emailVerifiedPleaseLogin") || "✓ Email verified! Please sign in.");
      setError("");
      const prefilledEmail = params.get("email") || "";
      if (prefilledEmail) {
        setLoginForm((prev) => ({ ...prev, email: prefilledEmail }));
      }
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }

    if (!authError) return;

    const messages = {
      expired_token: t("auth.verificationExpired"),
      invalid_token: t("auth.verificationInvalid"),
      missing_token: t("auth.verificationMissing"),
    };
    setMode("verify-email");
    setError(messages[authError] || t("auth.verificationFailed"));
    setNotice("");
    window.history.replaceState({}, "", window.location.pathname);
  }, [isResetPasswordPage, t]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const emailParam = params.get("email") || "";
    if (!emailParam) return;
    setLoginForm((current) => ({ ...current, email: emailParam }));
    setRegisterForm((current) => ({ ...current, email: emailParam }));
  }, [pathname]);

  useEffect(() => {
    if (isDedicatedLoginPage) {
      const params =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search)
          : null;
      const modeParam = params?.get("mode") || "";
      setMode(modeParam === "register" ? "register" : "login");
      return;
    }

    if (isResetPasswordPage) {
      return;
    }

    setMode((current) => (
      current === "verify-email" ||
      current === "forgot-password" ||
      current === "reset-password"
    )
      ? current
      : "login");
  }, [isDedicatedLoginPage, isResetPasswordPage]);

  const fetchMe = useCallback(async () => {
    console.log("AUTH CHECK START");
    setAuthBootError("");

    if (isClientLoggedOut()) {
      console.log("SESSION FOUND", false, "(client logout guard)");
      setAuthUser(null);
      if (!isAuthEntryPage && !isPublicPage) {
        performAuthHardNavigate("/login");
      }
      return;
    }

    const syncSessionFromSupabase = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
          console.warn("SESSION SYNC SKIPPED", "no supabase browser session");
          return false;
        }
        const syncRes = await fetch("/api/auth/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ trigger: "auth_boot", event: "SIGNED_IN", hasSession: true }),
        });
        console.log("SESSION SYNC", syncRes.ok ? "SUCCESS" : "FAILED", syncRes.status);
        return syncRes.ok;
      } catch (syncError) {
        console.warn("SESSION SYNC FAILED", syncError?.message || syncError);
        return false;
      }
    };

    const loadProfile = async (attemptLabel = "primary") => {
      console.log("PROFILE FETCH START", attemptLabel, pathnameRef.current);
      let lastError = null;
      for (let attempt = 0; attempt < AUTH_BOOT_NETWORK_RETRIES; attempt += 1) {
        try {
          const res = await apiFetch("/api/auth/me", {
            cache: "no-store",
            suppressUnauthorizedEvent: true,
            timeoutMs: AUTH_BOOT_TIMEOUT_MS,
          });

          if (AUTH_DEBUG) {
            console.info("[dashboard-load] /api/auth/me response", {
              pathname: pathnameRef.current,
              status: res.status,
              ok: res.ok,
              attempt: attemptLabel,
              networkTry: attempt,
            });
          }

          return res;
        } catch (error) {
          lastError = error;
          const canRetry =
            isTransientAuthBootError(error) &&
            attempt < AUTH_BOOT_NETWORK_RETRIES - 1;
          if (!canRetry) {
            throw error;
          }
          console.warn("PROFILE FETCH RETRY", attemptLabel, error?.message || error);
          await delay(350 * (attempt + 1));
        }
      }
      throw lastError || new Error("profile_fetch_failed");
    };

    try {
      console.log("SUBSCRIPTION CHECK START");
      let res = await loadProfile("primary");

      if (!res.ok && res.status === 401) {
        const synced = await syncSessionFromSupabase();
        if (synced) {
          res = await loadProfile("after-sync");
        }
      }

      if (!res.ok) {
        console.warn("PROFILE FETCH FAILED", res.status);
        if (!authUserRef.current?.userId) {
          setAuthUser(null);
          if (res.status === 401) {
            const {
              data: { session },
            } = await supabase.auth.getSession();
            if (!session && !isAuthEntryPage && !isPublicPage) {
              performAuthHardNavigate(
                buildLoginRedirectUrl(pathnameRef.current),
              );
              return;
            }
            setAuthBootError(BOOT_FAILSAFE_MESSAGE);
          }
        }
        return;
      }

      const payload = await res.json();
      const data = normalizeSessionUser(payload?.data || null);
      clearClientLoggedOut();
      console.log("PROFILE FETCH SUCCESS", data?.userId || null);
      console.log("SUBSCRIPTION CHECK SUCCESS", data?.hasBusinessAccess);
      console.log("SESSION FOUND", Boolean(data?.userId));

      if (AUTH_DEBUG) {
        console.info("[dashboard-load] /api/auth/me payload", {
          pathname: pathnameRef.current,
          hasUser: Boolean(data?.userId),
          userId: data?.userId || null,
          role: data?.role || null,
        });
      }

      setAuthUser(data);
    } catch (error) {
      console.error("AUTH BOOT FAILED", error?.message || error);
      if (!authUserRef.current?.userId) {
        setAuthUser(null);
        if (isTransientAuthBootError(error)) {
          setAuthBootError(
            "Connection interrupted while loading. Wait a moment, then retry.",
          );
        } else {
          setAuthBootError(BOOT_FAILSAFE_MESSAGE);
        }
      }
    }
  }, [normalizeSessionUser, isAuthEntryPage, isPublicPage]);

  const runAuthBootstrap = useCallback(async ({ force = false } = {}) => {
    if (!force && authUserRef.current?.userId) {
      authBootstrappedRef.current = true;
      setAuthChecked(true);
      console.log("AUTH CHECK COMPLETE", "(existing session)");
      return;
    }

    if (bootstrapInFlightRef.current && !force) {
      await bootstrapInFlightRef.current;
      if (!authBootstrappedRef.current) {
        authBootstrappedRef.current = true;
        setAuthChecked(true);
      }
      return;
    }

    const task = (async () => {
      try {
        await fetchMe();
      } finally {
        authBootstrappedRef.current = true;
        setAuthChecked(true);
        console.log("AUTH CHECK COMPLETE");
      }
    })();

    bootstrapInFlightRef.current = task;
    try {
      await task;
    } finally {
      bootstrapInFlightRef.current = null;
    }
  }, [fetchMe]);

  const handleBootRetry = useCallback(() => {
    setAuthBootError("");
    authBootstrappedRef.current = false;
    void runAuthBootstrap({ force: true });
  }, [runAuthBootstrap]);

  const handleBootLogout = useCallback(() => {
    clearClientLoggedOut();
    void performClientLogout().catch(() => {
      performAuthHardNavigate("/login");
    });
  }, []);

  // Persist industry to localStorage so catalog pages can read it without an extra fetch
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (authUser?.industry !== undefined) {
      window.localStorage.setItem("user-industry", authUser.industry || "");
    }
  }, [authUser]);

  useEffect(() => {
    if (!isAuthEntryPage) {
      postLoginNavRef.current = false;
    }
  }, [isAuthEntryPage]);

  useEffect(() => {
    if (!hasMounted) return;

    if (isPublicPage) {
      setAuthChecked(true);
      return;
    }

    if (authUserRef.current?.userId) {
      authBootstrappedRef.current = true;
      setAuthChecked(true);
      return;
    }

    if (isAuthEntryPage || isSubscribePage) {
      setAuthChecked(true);
      void runAuthBootstrap();
      return;
    }

    if (isOwnerCommandCenter) {
      setAuthChecked(true);
      if (!authUserRef.current?.userId) {
        void runAuthBootstrap();
      }
      return;
    }

    void runAuthBootstrap();
  }, [
    hasMounted,
    isPublicPage,
    isAuthEntryPage,
    isSubscribePage,
    isOwnerCommandCenter,
    runAuthBootstrap,
  ]);

  useEffect(() => {
    if (!hasMounted || !isAuthEntryPage) return;
    clearClientLoggedOut();
  }, [hasMounted, isAuthEntryPage]);

  useEffect(() => {
    if (!hasMounted || !isOwnerCommandCenter) return;
    if (isClientLoggedOut()) {
      performAuthHardNavigate("/login");
    }
  }, [hasMounted, isOwnerCommandCenter]);

  useEffect(() => {
    if (!hasMounted || !authChecked || authUser || isPublicPage || isAuthEntryPage) return;
    if (authBootError) return;
    if (bootstrapInFlightRef.current) return;
    if (isClientLoggedOut()) {
      performAuthHardNavigate("/login");
      return;
    }
    const timeoutId = window.setTimeout(() => {
      if (authUserRef.current?.userId || bootstrapInFlightRef.current) return;
      if (authBootError) return;
      performAuthHardNavigate(buildLoginRedirectUrl(pathnameRef.current));
    }, 1500);
    return () => window.clearTimeout(timeoutId);
  }, [
    hasMounted,
    authChecked,
    authUser,
    isPublicPage,
    isAuthEntryPage,
    authBootError,
    pathname,
  ]);

  // Hard-stop browsing when the session is subscription-restricted.
  // APIs already return SUBSCRIPTION_REQUIRED; pages must not remain usable.
  useEffect(() => {
    if (!hasMounted || !authChecked || !authUser) return;
    if (
      isSubscribePage ||
      isAuthEntryPage ||
      isPublicPage ||
      isVerifyEmailPage ||
      isSubscriptionExemptPage(pathname)
    ) {
      return;
    }
    if (!shouldRestrictForSubscription(authUser)) return;
    // Never skip this redirect: ping-pong guards must not leave a restricted
    // session parked on CRM pages (e.g. /clients) with only a soft banner.
    logExpiredTrialRedirect(authUser, authUser?.isSubscribed === true);
    recordAuthNavAttempt(EXPIRED_TRIAL_SUBSCRIBE_PATH);
    performAuthHardNavigate(EXPIRED_TRIAL_SUBSCRIBE_PATH);
  }, [
    hasMounted,
    authChecked,
    authUser,
    pathname,
    isSubscribePage,
    isAuthEntryPage,
    isPublicPage,
    isVerifyEmailPage,
  ]);

  useEffect(() => {
    if (!hasMounted || !authChecked || !authUser) return;
    if (String(authUser.role || "").toLowerCase() !== "worker") return;
    if (isAuthEntryPage || isPublicPage || isVerifyEmailPage) return;
    if (String(pathname || "").startsWith("/portal/")) return;
    safeAuthReplace(WORKER_PORTAL_HOME);
  }, [
    hasMounted,
    authChecked,
    authUser,
    pathname,
    isAuthEntryPage,
    isPublicPage,
    isVerifyEmailPage,
    safeAuthReplace,
  ]);

  useEffect(() => {
    if (!authChecked || authUser || isPublicPage || isAuthEntryPage) return;
    if (isClientLoggedOut()) return;
    const timeoutId = window.setTimeout(() => {
      if (authUserRef.current?.userId) return;
      console.warn("AUTH BOOT FAILSAFE", AUTH_BOOT_FAILSAFE_MS, "ms elapsed");
      if (bootstrapInFlightRef.current) return;
      void runAuthBootstrap({ force: true }).then(() => {
        if (authUserRef.current?.userId) return;
        if (!isPublicPage && !isAuthEntryPage) {
          setAuthBootError((current) => current || BOOT_FAILSAFE_MESSAGE);
        }
      });
    }, AUTH_BOOT_FAILSAFE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [authChecked, authUser, isPublicPage, isAuthEntryPage, runAuthBootstrap]);

  useEffect(() => {
    if (isPublicPage) {
      return;
    }

    const onUnauthorized = () => {
      if (!authUser) {
        return;
      }
      setAuthUser(null);
      setError(t("auth.sessionExpired"));
      setSubmitting(false);
    };

    window.addEventListener("auth:unauthorized", onUnauthorized);
    return () =>
      window.removeEventListener("auth:unauthorized", onUnauthorized);
  }, [isPublicPage, authUser, t]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onLogout = () => {
      authBootstrappedRef.current = false;
      setAuthUser(null);
      setSubmitting(false);
      setError("");
      setNotice("");
      if (typeof window !== "undefined") {
        window.localStorage.removeItem("user-industry");
      }
    };

    window.addEventListener("auth:logout", onLogout);
    return () => window.removeEventListener("auth:logout", onLogout);
  }, []);

  if (isPublicPage) {
    return <PublicPageShell>{children}</PublicPageShell>;
  }

  const submitLogin = async () => {
    setSubmitting(true);
    setError("");
    setNotice("");
    clearClientLoggedOut();
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        suppressUnauthorizedEvent: true,
        body: JSON.stringify({
          email: loginForm.email,
          password: loginForm.password,
        }),
      });
      if (res.status === 403) {
        const body = await res.json().catch(() => ({}));
        if (body.code === "EMAIL_NOT_VERIFIED") {
          try {
            const resendRes = await apiFetch("/api/auth/resend-verification", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              suppressUnauthorizedEvent: true,
              body: JSON.stringify({ email: loginForm.email }),
            });
            await getJsonOrThrow(resendRes, t("auth.resendFailed"));
            setNotice(t("auth.verificationSentNew"));
          } catch {
            setError(t("auth.verificationDeliveryIssue"));
            setNotice("");
          }
          setPendingEmail(loginForm.email);
          setLoginFailedAttempts(0);
          setMode("verify-email");
          return;
        }
      }
      if (res.status === 401) {
        setLoginFailedAttempts((current) => current + 1);
        setError(t("auth.invalidCredentials"));
        return;
      }
      if (res.status === 429) {
        const payload = await res.json().catch(() => ({}));
        setLoginFailedAttempts((current) => Math.max(current, 3));
        setError(payload?.error || t("auth.loginRateLimited"));
        return;
      }
      const payload = await getJsonOrThrow(res, t("auth.loginError"));
      if (!payload.data) {
        setError(t("auth.loginError"));
        return;
      }
      setLoginFailedAttempts(0);
      const destination =
        sanitizeRedirectPath(
          payload.redirectTo || resolveAuthRedirect(payload.data),
          {
            role: payload.data?.role,
            currentPath: pathname || "",
          },
        ) || resolveAuthRedirect(payload.data);
      if (completeAuthTransition(payload.data, destination)) {
        return;
      }
      setError(t("auth.loginError"));
      return;
    } catch (err) {
      setError(err.message || t("auth.authError"));
    } finally {
      setSubmitting(false);
    }
  };

  const submitRegister = async () => {
    setSubmitting(true);
    setError("");
    setNotice("");
    clearClientLoggedOut();

    const password = String(registerForm.password || "");
    if (password.length < 8) {
      setError(t("auth.passwordRuleLengthRegister"));
      setSubmitting(false);
      return;
    }
    if (!/[A-Z]/.test(password)) {
      setError(t("auth.passwordRuleUpper"));
      setSubmitting(false);
      return;
    }
    if (!/[a-z]/.test(password)) {
      setError(t("auth.passwordRuleLower"));
      setSubmitting(false);
      return;
    }
    if (!/[0-9]/.test(password)) {
      setError(t("auth.passwordRuleNumber"));
      setSubmitting(false);
      return;
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      setError(t("auth.passwordRuleSpecial"));
      setSubmitting(false);
      return;
    }

    try {
      const res = await apiFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        suppressUnauthorizedEvent: true,
        body: JSON.stringify({
          name: registerForm.name,
          companyName: registerForm.companyName || "",
          email: registerForm.email,
          password: registerForm.password,
          industry: registerForm.industry || "",
        }),
      });
      const payload = await getJsonOrThrow(res, t("auth.registerError"));
      if (payload.data?.requiresVerification) {
        setPendingEmail(payload.data.email || registerForm.email);
        setMode("verify-email");
        if (payload.data?.emailDeliveryFailed) {
          setError(t("auth.verificationDeliveryIssue"));
          setNotice("");
        } else {
          setError("");
          setNotice(t("auth.checkInboxLink"));
        }
      } else {
        setAuthUser(payload.data);
      }
    } catch (err) {
      setError(err.message || t("auth.registerError"));
    } finally {
      setSubmitting(false);
    }
  };

  const submitResendVerification = async () => {
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const res = await apiFetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        suppressUnauthorizedEvent: true,
        body: JSON.stringify({ email: pendingEmail }),
      });
      await getJsonOrThrow(res, t("auth.resendFailed"));
      setNotice(t("auth.verificationSentNew"));
    } catch (err) {
      setError(err.message || t("auth.resendFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const submitForgotPassword = async () => {
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const res = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        suppressUnauthorizedEvent: true,
        body: JSON.stringify({ email: forgotPasswordEmail }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        const retryAfter = Number(payload?.retryAfterSeconds || 0);
        if (res.status === 429 && retryAfter > 0) {
          setError(`${payload?.error || t("auth.loginRateLimited")} (${retryAfter}s)`);
        } else {
          setError(payload?.error || t("auth.resetPasswordError"));
        }
        return;
      }

      if (payload?.resetUrl) {
        if (typeof window !== "undefined") {
          window.location.href = payload.resetUrl;
        }
        return;
      }

      setNotice(
        payload?.message ||
          t("auth.resetLinkSent") ||
          "If an account exists for this email, a password reset link has been sent.",
      );
    } catch (err) {
      setError(err.message || t("auth.resetPasswordError"));
    } finally {
      setSubmitting(false);
    }
  };

  const submitResetPassword = async () => {
    setSubmitting(true);
    setError("");
    setNotice("");

    if (!resetPasswordForm.token && !resetPasswordForm.accessToken) {
      setError(t("auth.noResetToken"));
      setSubmitting(false);
      return;
    }

    if (resetPasswordForm.newPassword !== resetPasswordForm.confirmPassword) {
      setError(t("auth.passwordMismatch"));
      setSubmitting(false);
      return;
    }

    if (!isStrongPassword(resetPasswordForm.newPassword)) {
      setError(t("auth.passwordStrengthError"));
      setSubmitting(false);
      return;
    }

    try {
      const res = await apiFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        suppressUnauthorizedEvent: true,
        body: JSON.stringify({
          token: resetPasswordForm.token,
          accessToken: resetPasswordForm.accessToken,
          refreshToken: resetPasswordForm.refreshToken,
          newPassword: resetPasswordForm.newPassword,
        }),
      });
      await getJsonOrThrow(res, t("auth.resetPasswordError"));
      setNotice(t("auth.passwordUpdated"));
      setMode("login");
      setResetPasswordForm(initialResetPassword);
      setLoginForm((current) => ({
        ...current,
        password: "",
      }));
      if (typeof window !== "undefined") {
        window.history.replaceState({}, "", "/login");
      }
    } catch (err) {
      setError(err.message || t("auth.resetPasswordError"));
    } finally {
      setSubmitting(false);
    }
  };

  const logout = async () => {
    setSubmitting(true);
    setError("");
    setNotice("");
    authBootstrappedRef.current = false;
    setAuthBootError("");
    setAuthUser(null);
    setLoginForm(initialLogin);
    await performClientLogout();
  };

  if (!authUser && isAuthEntryPage) {
    return (
      <LoginAccessPanel
        error={error}
        notice={notice}
        mode={mode}
        submitting={submitting}
        pendingEmail={pendingEmail}
        forgotPasswordEmail={forgotPasswordEmail}
        loginForm={loginForm}
        registerForm={registerForm}
        loginFailedAttempts={loginFailedAttempts}
        resetPasswordForm={resetPasswordForm}
        onLoginFormChange={setLoginForm}
        onRegisterFormChange={setRegisterForm}
        onForgotPasswordEmailChange={setForgotPasswordEmail}
        onResetPasswordFormChange={setResetPasswordForm}
        onSubmitLogin={submitLogin}
        onSubmitRegister={submitRegister}
        onSubmitForgotPassword={submitForgotPassword}
        onSubmitResetPassword={submitResetPassword}
        onResendVerification={submitResendVerification}
        onShowForgotPassword={() => {
          setForgotPasswordEmail(loginForm.email || "");
          setMode("forgot-password");
          setError("");
          setNotice("");
        }}
        onShowRegister={() => {
          setMode("register");
          setError("");
          setNotice("");
          router.replace("/login?mode=register");
        }}
        onBackToLogin={() => {
          setMode("login");
          setError("");
          setNotice("");
          setResetPasswordForm(initialResetPassword);
          if (typeof window !== "undefined") {
            const targetPath = "/login?mode=login";
            window.history.replaceState({}, "", targetPath);
          }
        }}
      />
    );
  }

  if (isSubscribePage) {
    return children;
  }

  if (isOwnerCommandCenter) {
    return (
      <div className="auth-shell-owner-root" style={{ minHeight: "100vh" }}>
        {children}
      </div>
    );
  }

  if (!hasMounted || !authChecked) {
    return (
      <AuthBootShell
        dark={isPremiumWorkspace}
        error={authBootError}
        onRetry={authBootError ? handleBootRetry : undefined}
        onLogout={authBootError ? handleBootLogout : undefined}
      />
    );
  }

  if (!authUser && !isAuthEntryPage && !isSubscribePage && !isOwnerCommandCenter) {
    if (isClientLoggedOut() || !authBootError) {
      return (
        <AuthBootShell
          dark={isPremiumWorkspace}
          loadingLabel="Redirecting to sign in…"
        />
      );
    }
    return (
      <AuthBootShell
        dark={isPremiumWorkspace}
        error={authBootError}
        onRetry={handleBootRetry}
        onLogout={handleBootLogout}
      />
    );
  }

  if (isAuthEntryPage && authUser) {
    return <AuthBootShell dark={false} loadingLabel="Redirecting…" />;
  }

  if (!authUser) {
    return (
      <AuthBootShell
        dark={isPremiumWorkspace}
        error={authBootError || BOOT_FAILSAFE_MESSAGE}
        onRetry={handleBootRetry}
        onLogout={handleBootLogout}
      />
    );
  }

  console.log("DASHBOARD SHELL READY", pathname, authUser?.userId || null);

  // ─── SVG icon helpers ────────────────────────────────────────────────────
  const Icon = ({ d, size = 16 }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      {Array.isArray(d)
        ? d.map((pathValue) => <path key={pathValue} d={pathValue} />)
        : <path d={d} />}
    </svg>
  );

  const icons = {
    dashboard: [
      "M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z",
      "M9 22V12h6v10",
    ],
    clients: [
      "M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2",
      "M9 11a4 4 0 100-8 4 4 0 000 8",
      "M23 21v-2a4 4 0 00-3-3.87",
      "M16 3.13a4 4 0 010 7.75",
    ],
    jobs: [
      "M20 7H4a2 2 0 00-2 2v10a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2z",
      "M16 3H8a2 2 0 00-2 2v2h12V5a2 2 0 00-2-2z",
    ],
    invoices: [
      "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z",
      "M14 2v6h6",
      "M16 13H8",
      "M16 17H8",
      "M10 9H8",
    ],
    payroll: [
      "M12 3v18",
      "M7 8h10",
      "M7 12h10",
      "M7 16h6",
    ],
    billPayments: [
      "M4 6h16a2 2 0 012 2v8a6 6 0 01-6 6H8a6 6 0 01-6-6V8a2 2 0 012-2z",
      "M16 11a4 4 0 10-8 0 4 4 0 008 0z",
      "M18 6V4",
      "M6 6V4",
    ],
    estimates: [
      "M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7",
      "M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z",
    ],
    cad: [
      "M3 3h7v7H3z",
      "M14 3h7v7h-7z",
      "M3 14h7v7H3z",
      "M17 14v7",
      "M14 17h7",
    ],
    calendar: [
      "M8 2v4",
      "M16 2v4",
      "M3 8h18",
      "M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z",
    ],
    maps: [
      "M12 2a10 10 0 110 20 10 10 0 010-20z",
      "M2 12h20",
      "M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z",
    ],
    websiteBuilder: [
      "M4 4h16a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2z",
      "M8 20h8",
      "M12 15v5",
    ],
    subscriptions: [
      "M4 6h16a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2z",
      "M8 10h8",
      "M8 14h5",
    ],
    smart: ["M13 2L3 14h9l-1 8 10-12h-9l1-8z"],
    services: [
      "M8 6h13",
      "M8 12h13",
      "M8 18h13",
      "M3 6h.01",
      "M3 12h.01",
      "M3 18h.01",
    ],
    settings: [
      "M12 15a3 3 0 100-6 3 3 0 000 6z",
      "M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z",
    ],
    platform: [
      "M12 2l9 4.9V17L12 22 3 17V6.9z",
      "M12 22V12",
      "M21 6.9L12 12",
      "M3 6.9L12 12",
    ],
    insights: [
      "M3 3v18h18",
      "M7 16l4-4 4 4",
      "M7 12h10",
    ],
    logout: [
      "M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4",
      "M16 17l5-5-5-5",
      "M21 12H9",
    ],
  };

  const isSuperAdminRole =
    String(authUser?.role || "").toLowerCase() === "super_admin";
  const normalizedRole = String(authUser?.role || "").toLowerCase();
  const isWorkerOnlyRole = normalizedRole === "worker";
  const isContractorRole = normalizedRole === "contractor";
  const subscriptionRestricted =
    authUser?.hasBusinessAccess === false &&
    authUser?.complimentaryAccess !== true &&
    !isSuperAdminRole;

  // ─── Nav groups ──────────────────────────────────────────────────────────
  const mainNavItems = isSuperAdminRole
    ? [
        {
          href: "/owner/overview",
          label: t("sidebar.platform"),
          iconKey: "platform",
        },
      ]
    : isWorkerOnlyRole
      ? [
          {
            href: WORKER_PORTAL_HOME,
            label: t("payroll.time.clockTitle"),
            iconKey: "payroll",
            exact: true,
          },
        ]
    : isContractorRole
      ? [
          {
            href: "/dashboard",
            label: t("sidebar.dashboard"),
            iconKey: "dashboard",
          },
          { href: "/clients", label: t("sidebar.clients"), iconKey: "clients" },
          {
            href: "/estimates",
            label: t("sidebar.estimates"),
            iconKey: "estimates",
            exact: true,
          },
          {
            href: "/contracts",
            label: t("sidebar.contracts"),
            iconKey: "estimates",
          },
          { href: "/jobs", label: t("sidebar.jobs"), iconKey: "jobs" },
          {
            href: "/maps",
            label: t("sidebar.mapsEarth"),
            iconKey: "maps",
          },
          {
            href: "/invoices",
            label: t("sidebar.invoices"),
            iconKey: "invoices",
          },
          {
            href: "/invoices/summary",
            label: t("sidebar.invoiceTotals"),
            iconKey: "invoices",
          },
          {
            href: "/payroll",
            label: t("sidebar.payroll"),
            iconKey: "payroll",
          },
          {
            href: "/reports",
            label: t("sidebar.reports"),
            iconKey: "insights",
          },
          {
            href: "/equipment",
            label: t("sidebar.equipment"),
            iconKey: "jobs",
          },
          {
            href: "/expenses",
            label: t("sidebar.expenses"),
            iconKey: "insights",
          },
        ]
    : [
        {
          href: "/dashboard",
          label: t("sidebar.dashboard"),
          iconKey: "dashboard",
        },
        { href: "/clients", label: t("sidebar.clients"), iconKey: "clients" },
        {
          href: "/estimates",
          label: t("sidebar.estimates"),
          iconKey: "estimates",
          exact: true,
        },
        {
          href: "/contracts",
          label: t("sidebar.contracts"),
          iconKey: "estimates",
        },
        { href: "/jobs", label: t("sidebar.jobs"), iconKey: "jobs" },
        {
          href: "/maps",
          label: t("sidebar.mapsEarth"),
          iconKey: "maps",
        },
        {
          href: "/invoices",
          label: t("sidebar.invoices"),
          iconKey: "invoices",
        },
        {
          href: "/invoices/summary",
          label: t("sidebar.invoiceTotals"),
          iconKey: "invoices",
        },
        {
          href: "/payroll",
          label: t("sidebar.payroll"),
          iconKey: "payroll",
        },
        {
          href: "/reports",
          label: t("sidebar.reports"),
          iconKey: "insights",
        },
        {
          href: "/equipment",
          label: t("sidebar.equipment"),
          iconKey: "jobs",
        },
        {
          href: "/expenses",
          label: t("sidebar.expenses"),
          iconKey: "insights",
        },
        {
          href: "/subscriptions",
          label: t("sidebar.subscriptions"),
          iconKey: "subscriptions",
        },
      ];

  const publishedLiveSitePath =
    websiteStatus.published && websiteStatus.slug
      ? buildPublicWebsitePath(websiteStatus.slug)
      : null;

  const secondaryNavItems = isSuperAdminRole
    ? [
        {
          href: "/owner/overview",
          label: t("sidebar.adminOverview"),
          iconKey: "platform",
          exact: true,
        },
        {
          href: "/owner/ai-ops",
          label: t("sidebar.adminAi"),
          iconKey: "insights",
        },
        {
          href: "/owner/revenue",
          label: t("sidebar.adminStripe"),
          iconKey: "billPayments",
        },
        {
          href: "/owner/invoice-revenue",
          label: t("ownerNav.invoiceRevenue"),
          iconKey: "invoices",
        },
        {
          href: "/owner/payment-cards",
          label: t("ownerNav.paymentCards"),
          iconKey: "billPayments",
        },
        {
          href: "/owner/security",
          label: t("sidebar.adminSecurity"),
          iconKey: "services",
        },
        {
          href: "/owner/support",
          label: t("sidebar.adminSupport"),
          iconKey: "clients",
        },
        {
          href: "/owner/settings",
          label: t("sidebar.adminSettings"),
          iconKey: "settings",
        },
      ]
    : isContractorRole
      ? [
          {
            href: "/settings/payments",
            label: t("sidebar.clientPayments"),
            iconKey: "invoices",
          },
          {
            href: publishedLiveSitePath || "/website",
            label: websiteStatus.published
              ? t("sidebar.websiteLive")
              : t("sidebar.websiteBuilder"),
            iconKey: "websiteBuilder",
            openInNewTab: Boolean(publishedLiveSitePath),
          },
          {
            href: "/calendar",
            label: t("sidebar.calendar"),
            iconKey: "calendar",
          },
          {
            href: "/lead-inbox",
            label: t("sidebar.leadInbox"),
            iconKey: "insights",
          },
          {
            href: "/reputation",
            label: t("sidebar.reputation"),
            iconKey: "insights",
          },
        ]
    : [
        {
          href: "/settings/payments",
          label: t("sidebar.clientPayments"),
          iconKey: "invoices",
        },
        {
          href: publishedLiveSitePath || "/website",
          label: websiteStatus.published
            ? t("sidebar.websiteLive")
            : t("sidebar.websiteBuilder"),
          iconKey: "websiteBuilder",
          openInNewTab: Boolean(publishedLiveSitePath),
        },
        {
          href: "/calendar",
          label: t("sidebar.calendar"),
          iconKey: "calendar",
        },
        {
          href: "/services-catalog",
          label: t("sidebar.services"),
          iconKey: "services",
        },
        {
          href: "/lead-inbox",
          label: t("sidebar.leadInbox"),
          iconKey: "insights",
        },
        {
          href: "/reputation",
          label: t("sidebar.reputation"),
          iconKey: "insights",
        },
      ];

  const bottomNavItems = isWorkerOnlyRole
    ? []
    : [
        {
          href: isSuperAdminRole ? "/owner/settings" : "/settings",
          label: t("sidebar.settings"),
          iconKey: "settings",
        },
      ];

  // Defensive guard: keep Website Builder only in Secondary for contractor/admin users
  // and prevent accidental duplicate entries across nav groups.
  const effectiveMainNavItems = subscriptionRestricted
    ? [
        {
          href: EXPIRED_TRIAL_SUBSCRIBE_PATH,
          label: t("sidebar.subscriptions"),
          iconKey: "subscriptions",
        },
      ]
    : mainNavItems;
  const effectiveSecondaryNavItems =
    subscriptionRestricted || isWorkerOnlyRole ? [] : secondaryNavItems;

  const normalizedMainNavItems = isSuperAdminRole
    ? effectiveMainNavItems
    : effectiveMainNavItems.filter(
        (item) => item.href !== "/website-builder" && item.href !== "/website",
      );
  const normalizedSecondaryNavItems = effectiveSecondaryNavItems.filter(
    (item, index, arr) =>
      arr.findIndex((candidate) => candidate.href === item.href) === index,
  );

  const isActive = (href, exact = false) => {
    const routePath = String(href || "").split("#")[0].split("?")[0];
    if (exact) return pathname === href;
    if (routePath === "/") return pathname === "/";
    return pathname?.startsWith(routePath);
  };

  const linkClass = (href, exact = false) => `sb-link${isActive(href, exact) ? " sb-active" : ""}`;

  const onNavigationItemClick = () => {
    if (isMobileViewport) {
      setMobileSidebarOpen(false);
    }
  };

  const isWebsiteBuilderRoute = Boolean(pathname?.startsWith("/website"));

  const shellBrandColor = isPremiumWorkspace ? "#111827" : "#F9FAFB";
  const shellControlColor = isPremiumWorkspace ? "#374151" : "#e2e8f0";
  const shellControlBorder = isPremiumWorkspace ? "#e5e7eb" : "rgba(148,163,184,0.3)";
  const shellControlBg = isPremiumWorkspace ? "#ffffff" : "rgba(148,163,184,0.12)";
  const shellUserPillBg = isPremiumWorkspace ? "#f1f5f9" : "rgba(148,163,184,0.12)";
  const shellUserPillBorder = isPremiumWorkspace ? "#e5e7eb" : "rgba(148,163,184,0.22)";
  const shellSelectOptionBg = isPremiumWorkspace ? "#ffffff" : "#1F2937";

  const shellBody = (
    <div
      className="auth-shell"
      style={{
        display: "flex",
        minHeight: "100vh",
        fontFamily: isPremiumWorkspace
          ? "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif"
          : "'Inter', system-ui, sans-serif",
        position: "relative",
      }}
    >
      <header
        className={`auth-shell-mobile-header${isPremiumWorkspace ? " fb-mobile-header" : ""}`}
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: 64,
          background: isPremiumWorkspace
            ? undefined
            : "linear-gradient(180deg, #0f172a 0%, #111827 100%)",
          borderBottom: isPremiumWorkspace
            ? undefined
            : "1px solid rgba(148,163,184,0.2)",
          display: isMobileViewport ? "flex" : "none",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 14px",
          zIndex: 60,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
          }}
        >
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 10,
              background: "linear-gradient(145deg, #0d4fd9 0%, #091220 100%)",
              position: "relative",
              flexShrink: 0,
            }}
          >
            <span style={{ position: "absolute", left: 7, top: 8, width: 16, height: 6, borderRadius: 999, background: "linear-gradient(90deg, #fff 0%, rgba(255,255,255,0.18) 100%)" }} />
            <span style={{ position: "absolute", right: 7, bottom: 7, width: 6, height: 6, borderRadius: "50%", background: "#f59e0b" }} />
          </div>
          <span
            style={{
              color: shellBrandColor,
              fontWeight: 700,
              fontSize: 15,
              letterSpacing: "-0.3px",
            }}
          >
            FieldBase
          </span>
        </div>

        <button
          type="button"
          aria-label={mobileSidebarOpen ? "Close menu" : "Open menu"}
          onClick={() => setMobileSidebarOpen((current) => !current)}
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            border: `1px solid ${shellControlBorder}`,
            background: shellControlBg,
            color: shellControlColor,
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d={mobileSidebarOpen ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
          </svg>
        </button>
      </header>

      {mobileSidebarOpen && (
        <button
          className="auth-shell-backdrop"
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileSidebarOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(2,6,23,0.58)",
            border: 0,
            padding: 0,
            margin: 0,
            zIndex: 45,
          }}
        />
      )}

      {/* ─── Fixed left sidebar ───────────────────────────── */}
      <aside
        className={`auth-shell-aside${isPremiumWorkspace ? " fb-sidebar" : ""}${mobileSidebarOpen ? " auth-shell-aside--open" : ""}`}
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          bottom: 0,
          width: isMobileViewport ? "min(86vw, 320px)" : "var(--fb-sidebar-width, 252px)",
          display: "flex",
          flexDirection: "column",
          zIndex: 50,
          overflowY: "auto",
          overflowX: "hidden",
          borderRight: isPremiumWorkspace
            ? undefined
            : "1px solid rgba(148,163,184,0.18)",
          background: isPremiumWorkspace
            ? undefined
            : "linear-gradient(180deg, #0f172a 0%, #111827 62%, #0b1220 100%)",
          transform: isMobileViewport
            ? (mobileSidebarOpen ? "translateX(0)" : "translateX(-102%)")
            : "translateX(0)",
          transition: "transform 0.22s ease",
        }}
      >
        {/* Logo */}
        <div className={isPremiumWorkspace ? "fb-sidebar-brand" : undefined} style={isPremiumWorkspace ? undefined : { padding: "22px 16px 16px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              marginBottom: 20,
            }}
          >
            <div
              className={isPremiumWorkspace ? "fb-sidebar-logo" : undefined}
              style={
                isPremiumWorkspace
                  ? { position: "relative", flexShrink: 0 }
                  : {
                      width: 36,
                      height: 36,
                      borderRadius: 12,
                      background: "linear-gradient(145deg, #0d4fd9 0%, #091220 100%)",
                      position: "relative",
                      flexShrink: 0,
                    }
              }
            >
              <span style={{ position: "absolute", left: 8, top: 9, width: 20, height: 7, borderRadius: 999, background: "linear-gradient(90deg, #fff 0%, rgba(255,255,255,0.18) 100%)" }} />
              <span style={{ position: "absolute", right: 8, bottom: 8, width: 7, height: 7, borderRadius: "50%", background: "#f59e0b" }} />
            </div>
            <span
              style={{
                color: shellBrandColor,
                fontWeight: 700,
                fontSize: 15,
                letterSpacing: "-0.4px",
              }}
            >
              FieldBase
            </span>
          </div>

          {!isSuperAdminRole ? <WorkspaceCompanyCard compact /> : null}

          {/* User pill */}
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 12,
              background: shellUserPillBg,
              border: `1px solid ${shellUserPillBorder}`,
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
          >
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: "50%",
                background: "linear-gradient(145deg, #1d4ed8 0%, #0c2461 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#fff",
                fontWeight: 700,
                fontSize: 13,
                flexShrink: 0,
                textTransform: "uppercase",
              }}
            >
              {(authUser.name || authUser.email || "?").charAt(0).toUpperCase()}
            </div>
            <div style={{ overflow: "hidden", flex: 1 }}>
              <div
                style={{
                  color: shellBrandColor,
                  fontSize: 13,
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  letterSpacing: "-0.2px",
                }}
              >
                {authUser.name || authUser.email}
              </div>
              <div
                style={{
                  color: "#6B7280",
                  fontSize: 11,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  marginTop: 1,
                }}
              >
                {isSuperAdminRole
                  ? t("workspace.platformOwner")
                  : `${authUser.role}${authUser.companyName ? ` · ${authUser.companyName}` : ""}`}
              </div>
            </div>
          </div>
        </div>

        {/* Main nav group */}
        <nav
          style={{
            flex: 1,
            padding: "4px 10px 0",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Section label */}
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "#4B5563",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              padding: "8px 12px 6px",
            }}
          >
            {t("sidebar.main")}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {normalizedMainNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigationItemClick}
                className={linkClass(item.href, item.exact)}
              >
                <span
                  className="sb-icon"
                  style={{
                    color: isActive(item.href, item.exact) ? "#93c5fd" : "#64748b",
                    display: "flex",
                    flexShrink: 0,
                  }}
                >
                  <Icon d={icons[item.iconKey]} />
                </span>
                {item.label}
              </Link>
            ))}
          </div>

          {/* Divider */}
          <div
            style={{
              height: 1,
              background: "rgba(255,255,255,0.06)",
              margin: "12px 2px",
            }}
          />

          {/* Secondary nav group */}
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "#4B5563",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              padding: "0 12px 6px",
            }}
          >
            {t("sidebar.secondary")}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {normalizedSecondaryNavItems.map((item) => {
              const iconStyle = {
                color: isActive(item.href, item.exact) ? "#93c5fd" : "#64748b",
                display: "flex",
                flexShrink: 0,
              };
              const label = (
                <>
                  <span className="sb-icon" style={iconStyle}>
                    <Icon d={icons[item.iconKey]} />
                  </span>
                  {item.label}
                </>
              );
              if (item.openInNewTab) {
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="sidebar-live-website"
                    onClick={onNavigationItemClick}
                    className={linkClass(item.href, item.exact)}
                  >
                    {label}
                  </a>
                );
              }
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigationItemClick}
                  className={linkClass(item.href, item.exact)}
                >
                  {label}
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Bottom nav */}
        <div style={{ padding: "0 10px 8px" }}>
          <div
            style={{
              height: 1,
              background: "rgba(255,255,255,0.06)",
              margin: "8px 2px 10px",
            }}
          />
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "#4B5563",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              padding: "0 12px 6px",
            }}
          >
            {t("sidebar.account")}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {bottomNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigationItemClick}
                className={linkClass(item.href, item.exact)}
              >
                <span
                  className="sb-icon"
                  style={{
                    color: isActive(item.href, item.exact) ? "#93c5fd" : "#64748b",
                    display: "flex",
                    flexShrink: 0,
                  }}
                >
                  <Icon d={icons[item.iconKey]} />
                </span>
                {item.label}
              </Link>
            ))}
            <div
              style={{
                padding: "8px 0",
                borderTop: "1px solid rgba(255,255,255,0.06)",
                marginTop: 4,
                marginBottom: 4,
              }}
            >
              <label
                htmlFor="ui-language-select"
                style={{
                  display: "block",
                  fontSize: 11,
                  fontWeight: 600,
                  color: "#64748b",
                  marginBottom: 6,
                  paddingLeft: 2,
                }}
              >
                {t("language")}
              </label>
              <select
                id="ui-language-select"
                value={uiLanguage}
                onChange={(e) => setUiLanguage(e.target.value)}
                aria-label={t("language")}
                style={{
                  width: "100%",
                  padding: "7px 10px",
                  borderRadius: 8,
                  border: `1px solid ${shellControlBorder}`,
                  background: shellControlBg,
                  color: shellControlColor,
                  fontSize: 13,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                {UI_LANGUAGE_OPTIONS.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    style={{ background: shellSelectOptionBg }}
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
              <p
                style={{
                  margin: "6px 0 0",
                  fontSize: 10,
                  lineHeight: 1.35,
                  color: "#64748b",
                  paddingLeft: 2,
                }}
              >
                {t("languageDefaultHint")}
              </p>
            </div>
            <button
              type="button"
              onClick={logout}
              disabled={submitting}
              className="sb-link"
              data-testid="sidebar-logout-btn"
              style={{ color: "#94a3b8" }}
            >
              <span
                className="sb-icon"
                style={{ color: "#6B7280", display: "flex", flexShrink: 0 }}
              >
                <Icon d={icons.logout} />
              </span>
              {submitting ? t("sidebar.signingOut") : t("sidebar.logout")}
            </button>
          </div>
        </div>

        <div style={{ height: 12 }} />
      </aside>

      {/* ─── Main content area ────────────────────────────── */}
      <div
        className={`auth-shell-main${isPremiumWorkspace ? " fb-workspace" : " fb-workspace-light"}`}
        style={{
          marginLeft: isMobileViewport ? 0 : "var(--fb-sidebar-width, 252px)",
          flex: 1,
          minWidth: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          paddingTop: isMobileViewport ? 64 : 0,
        }}
      >
        <TrialBanner
          authUser={authUser}
          trialExpired={trialExpiredParam}
          subscriptionRestricted={subscriptionRestricted}
          t={t}
        />
        <CrmNavBar />
        {children}
        <AppFooter />
      </div>

      {authUser ? <InstantNavigation /> : null}

      {authUser && !isWorkerOnlyRole ? (
        <AiBubbleClient
          authUser={authUser}
          pathname={pathname}
          websiteBuilderMode={isWebsiteBuilderRoute}
        />
      ) : null}

      <style jsx global>{`
        @media (max-width: 1200px) {
          .auth-shell-main {
            margin-left: 0 !important;
            padding-top: 64px !important;
          }

          .auth-shell-mobile-header {
            display: flex !important;
          }

          .auth-shell-aside {
            width: min(86vw, 320px) !important;
            transform: translateX(-102%) !important;
            transition: transform 0.22s ease !important;
          }

          .auth-shell-aside.auth-shell-aside--open {
            transform: translateX(0) !important;
          }
        }
      `}</style>

    </div>
  );

  return (
    <AuthSessionProvider
      authUser={authUser}
      authChecked={authChecked}
      refreshSession={fetchMe}
    >
      <TenantWorkspaceProvider initialWorkspace={authUser?.workspace ?? null}>
        {isWebsiteBuilderRoute ? (
          <WebsiteBuilderAiProvider>{shellBody}</WebsiteBuilderAiProvider>
        ) : (
          shellBody
        )}
      </TenantWorkspaceProvider>
    </AuthSessionProvider>
  );
}

// ─── Trial banner ────────────────────────────────────────────────────────────
function TrialBanner({ authUser, trialExpired, subscriptionRestricted, t }) {
  if (
    !authUser ||
    authUser.isSubscribed ||
    authUser.complimentaryAccess ||
    authUser.role === "super_admin"
  )
    return null;

  const now = Date.now();
  const trialEnd = authUser.trialEndDate
    ? new Date(authUser.trialEndDate).getTime()
    : null;
  const isExpired =
    subscriptionRestricted ||
    trialExpired ||
    (trialEnd !== null && now > trialEnd);
  const daysLeft =
    trialEnd !== null && !isExpired
      ? Math.max(0, Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24)))
      : 0;

  if (!isExpired && (trialEnd === null || daysLeft > 7)) return null;

  const urgent = isExpired || daysLeft <= 3;
  const bg = isExpired ? "#fef2f2" : urgent ? "#fff7ed" : "#fffbeb";
  const border = isExpired ? "#fca5a5" : urgent ? "#fdba74" : "#fcd34d";
  const color = isExpired ? "#991b1b" : urgent ? "#92400e" : "#78350f";

  const message = isExpired
    ? t("trial.expired")
    : t("trial.daysLeft", { count: daysLeft });

  return (
    <div
      style={{
        background: bg,
        borderBottom: `1px solid ${border}`,
        padding: "10px 20px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
        fontSize: 13,
        color,
        fontWeight: 500,
      }}
    >
      <span>{message}</span>
      <Link
        href="/subscribe"
        data-testid="trial-subscribe-now"
        style={{
          background: isExpired ? "#ef4444" : "#f59e0b",
          color: "#fff",
          padding: "5px 14px",
          borderRadius: 6,
          textDecoration: "none",
          fontWeight: 600,
          fontSize: 12,
          whiteSpace: "nowrap",
        }}
      >
        {t("trial.subscribe")}
      </Link>
    </div>
  );
}
