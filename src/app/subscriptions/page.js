"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import "@/i18n";
import PremiumPageShell from "@/components/workspace/PremiumPageShell";
import { EXPIRED_TRIAL_SUBSCRIBE_PATH } from "@/lib/subscription-routes";
import styles from "./subscriptions.module.css";

const ACTIVATION_POLL_MS = 2500;
const ACTIVATION_MAX_ATTEMPTS = 12;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error("REQUEST_TIMEOUT")), ms);
    }),
  ]);
}

function SubscriptionsPageInner() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [subscription, setSubscription] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [creatingSubscription, setCreatingSubscription] = useState(false);
  const [startingCheckout, setStartingCheckout] = useState(false);
  const [cancellingSubscription, setCancellingSubscription] = useState(false);
  const [openingBillingPortal, setOpeningBillingPortal] = useState(false);
  const [activatingAccess, setActivatingAccess] = useState(false);
  const checkoutActivationStartedRef = useRef(false);
  const planDisplay = {
    title: t("subscriptionsPage.title"),
    price: t("subscriptionsPage.price"),
    cta: t("subscriptionsPage.subscribeNow"),
    creating: t("subscriptionsPage.startingCheckout"),
  };
  const dateLocale = i18n.language === "es" ? "es-US" : i18n.language === "pl" ? "pl-PL" : "en-US";

  const fetchSubscriptionData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [subRes, invRes] = await Promise.all([
        apiFetch("/api/subscriptions/current"),
        apiFetch("/api/subscriptions/invoices"),
      ]);

      const subData = await getJsonOrThrow(subRes, "Failed to fetch subscription");
      const invData = await getJsonOrThrow(invRes, "Failed to fetch billing history");

      setSubscription(subData.subscription);
      setInvoices(invData.invoices || []);
    } catch (err) {
      console.error("Error fetching subscription data:", err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (searchParams.get("trial_expired") === "1") {
      router.replace(EXPIRED_TRIAL_SUBSCRIBE_PATH);
    }
  }, [router, searchParams]);

  useEffect(() => {
    fetchSubscriptionData();
  }, [fetchSubscriptionData]);

  useEffect(() => {
    const checkout = searchParams.get("checkout");
    if (checkout === "success") {
      setNotice(t("subscriptionsPage.paymentReceived"));
    } else if (checkout === "cancelled") {
      setError(t("subscriptionsPage.checkoutCancelled"));
    }
  }, [searchParams, t]);

  const activateAfterCheckout = useCallback(async () => {
    setActivatingAccess(true);
    setNotice(t("subscriptionsPage.paymentReceived"));
    setError(null);

    for (let attempt = 0; attempt < ACTIVATION_MAX_ATTEMPTS; attempt += 1) {
      try {
        if (attempt === 0 || attempt % 2 === 0) {
          const reconcileRes = await withTimeout(
            apiFetch("/api/subscriptions/reconcile", {
              method: "POST",
              cache: "no-store",
            }),
            15000,
          );
          if (reconcileRes.ok) {
            const reconcilePayload = await reconcileRes.json();
            if (reconcilePayload?.data?.hasBusinessAccess) {
              setNotice(t("subscriptionsPage.subscriptionActive"));
              router.replace("/dashboard");
              return;
            }
          }
        }

        const meRes = await withTimeout(
          apiFetch("/api/auth/me", { cache: "no-store" }),
          15000,
        );
        if (meRes.ok) {
          const mePayload = await meRes.json();
          if (mePayload?.data?.hasBusinessAccess) {
            setNotice(t("subscriptionsPage.subscriptionActive"));
            router.replace("/dashboard");
            return;
          }
        }

        await fetchSubscriptionData();
      } catch (err) {
        console.warn("[subscriptions] activation poll failed:", err?.message || err);
      }
      await new Promise((resolve) => setTimeout(resolve, ACTIVATION_POLL_MS));
    }

    setActivatingAccess(false);
    setNotice("");
    setError(t("subscriptionsPage.accessSyncing"));
  }, [fetchSubscriptionData, router, t]);

  useEffect(() => {
    if (searchParams.get("checkout") !== "success") return;
    if (checkoutActivationStartedRef.current) return;
    checkoutActivationStartedRef.current = true;
    void activateAfterCheckout();
  }, [searchParams, activateAfterCheckout]);

  const handleStartCheckout = useCallback(async () => {
    try {
      setStartingCheckout(true);
      setError(null);
      setNotice(null);

      const res = await apiFetch("/api/subscriptions/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: "app" }),
      });
      const data = await getJsonOrThrow(res, "Failed to start checkout");
      const redirectUrl = String(data.url || "").trim();
      if (!redirectUrl) {
        throw new Error("Stripe did not return a checkout URL");
      }
      window.location.assign(redirectUrl);
    } catch (err) {
      console.error("Error starting checkout:", err);
      setError(err.message || "Unable to start checkout");
    } finally {
      setStartingCheckout(false);
    }
  }, []);

  useEffect(() => {
    if (loading) return;
    if (searchParams.get("subscribe") !== "1") return;
    if (subscription) return;
    handleStartCheckout();
  }, [loading, searchParams, subscription, handleStartCheckout]);

  async function handleCancelSubscription() {
    if (!confirm(t("subscriptionsPage.confirmCancel"))) {
      return;
    }

    try {
      setCancellingSubscription(true);
      setError(null);

      const res = await apiFetch("/api/subscriptions/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      await getJsonOrThrow(res, "Failed to cancel subscription");

      await fetchSubscriptionData();
    } catch (err) {
      console.error("Error cancelling subscription:", err);
      setError(err.message);
    } finally {
      setCancellingSubscription(false);
    }
  }

  async function handleManageBilling() {
    try {
      setOpeningBillingPortal(true);
      setError(null);

      const res = await apiFetch("/api/subscriptions/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: "app" }),
      });
      const data = await getJsonOrThrow(res, "Failed to open billing setup");

      const redirectUrl = String(data.url || "").trim();
      if (!redirectUrl) {
        throw new Error("Missing billing portal URL");
      }

      window.location.assign(redirectUrl);
    } catch (err) {
      console.error("Error opening billing portal:", err);
      setError(err.message);
    } finally {
      setOpeningBillingPortal(false);
    }
  }

  function formatDate(dateStr) {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleDateString(dateLocale, {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }

  function formatCurrency(amount) {
    if (amount === null || amount === undefined) return "-";
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(amount);
  }

  function getStatusBadge(status) {
    const statusMap = {
      trialing: { label: t("subscriptionsPage.statusTrial"), color: "info" },
      active: { label: t("subscriptionsPage.statusActive"), color: "success" },
      paused: { label: t("subscriptionsPage.statusPaused"), color: "warning" },
      past_due: { label: t("subscriptionsPage.statusPastDue"), color: "danger" },
      cancelled: { label: t("subscriptionsPage.statusCancelled"), color: "secondary" },
    };
    const info = statusMap[status] || { label: status, color: "secondary" };
    return info;
  }

  if (loading) {
    return (
      <PremiumPageShell title={planDisplay.title} subtitle={t("subscriptionsPage.loading")}>
        <div className={`fb-shimmer ${styles.loadingCard}`} data-testid="subscriptions-loading">
          {t("subscriptionsPage.loading")}
        </div>
      </PremiumPageShell>
    );
  }

  const isComplimentary = subscription?.complimentary === true;
  const statusInfo = subscription
    ? getStatusBadge(isComplimentary ? "active" : subscription.status)
    : null;
  const trialEndsAt = subscription?.trialEndsAt
    ? new Date(subscription.trialEndsAt)
    : null;
  const daysUntilTrialEnds =
    trialEndsAt && subscription?.status === "trialing"
      ? Math.ceil((trialEndsAt - new Date()) / (1000 * 60 * 60 * 24))
      : null;

  return (
    <PremiumPageShell
      title={planDisplay.title}
      subtitle={t("subscriptionsPage.subtitle")}
      actions={
        <Link href="/settings" className={styles.backButton} data-testid="subscriptions-back-settings">
          {t("subscriptionsPage.backToSettings")}
        </Link>
      }
    >
        <div data-testid="subscriptions-page">
        {error && <div className={styles.errorBanner}>{error}</div>}
        {notice && <div className={styles.successBanner}>{notice}</div>}
        {activatingAccess && (
          <div className={styles.successBanner} data-testid="subscriptions-activating">
            {t("subscriptionsPage.activating")}
          </div>
        )}

        {isComplimentary && (
          <div className={styles.card} style={{ marginBottom: "1rem" }}>
            <p>
              <strong>{t("subscriptionsPage.complimentaryTitle")}</strong> {t("subscriptionsPage.complimentaryBody")}
            </p>
          </div>
        )}

        {!subscription ? (
          <div className={styles.card}>
            <div className={styles.noSubscriptionContent}>
              <h2>{t("subscriptionsPage.noActive")}</h2>
              <p>
                {t("subscriptionsPage.subscribeFor", { price: planDisplay.price })}
              </p>

              <div className={styles.features}>
                <h3>{t("subscriptionsPage.includes")}</h3>
                <ul>
                  <li>{t("subscriptionsPage.includeClients")}</li>
                  <li>{t("subscriptionsPage.includeInvoices")}</li>
                  <li>{t("subscriptionsPage.includePayroll")}</li>
                  <li>{t("subscriptionsPage.includeSupport")}</li>
                </ul>
              </div>

              <button
                className={styles.buttonPrimary}
                onClick={handleStartCheckout}
                disabled={startingCheckout || creatingSubscription}
                data-testid="subscriptions-start-checkout"
              >
                {startingCheckout || creatingSubscription
                  ? planDisplay.creating
                  : planDisplay.cta}
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.subscriptionGrid}>
            {/* Current Subscription Card */}
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h2>{t("subscriptionsPage.activeTitle")}</h2>
                <span
                  className={`${styles.badge} ${styles[`badge-${statusInfo.color}`]}`}
                >
                  {statusInfo.label}
                </span>
              </div>

              <div className={styles.subscriptionDetails}>
                <div className={styles.detailRow}>
                  <span className={styles.label}>{t("subscriptionsPage.plan")}:</span>
                  <span className={styles.value}>{subscription.planName}</span>
                </div>

                <div className={styles.detailRow}>
                  <span className={styles.label}>{t("subscriptionsPage.priceLabel")}:</span>
                  <span className={styles.value}>
                    {formatCurrency(subscription.priceMonthly)}{t("subscriptionsPage.perMonth")}
                  </span>
                </div>

                {daysUntilTrialEnds && daysUntilTrialEnds > 0 && (
                  <div className={styles.detailRow}>
                    <span className={styles.label}>{t("subscriptionsPage.trial")}:</span>
                    <span className={styles.value}>
                      {t("subscriptionsPage.daysLeft", { count: daysUntilTrialEnds })}
                    </span>
                  </div>
                )}

                {subscription.status === "trialing" ? (
                  <div className={styles.detailRow}>
                    <span className={styles.label}>{t("subscriptionsPage.billingStatus")}:</span>
                    <span className={styles.value}>
                      {t("subscriptionsPage.pendingPaymentMethod")}
                    </span>
                  </div>
                ) : null}

                {subscription.status !== "trialing" ? (
                  <div className={styles.detailRow}>
                    <span className={styles.label}>{t("subscriptionsPage.billingStatus")}:</span>
                    <span className={styles.value}>{t("subscriptionsPage.paymentMethodSet")}</span>
                  </div>
                ) : null}

                {subscription.currentPeriodStart && (
                  <div className={styles.detailRow}>
                    <span className={styles.label}>{t("subscriptionsPage.currentPeriod")}:</span>
                    <span className={styles.value}>
                      {t("subscriptionsPage.periodRange", {
                        start: formatDate(subscription.currentPeriodStart),
                        end: formatDate(subscription.currentPeriodEnd),
                      })}
                    </span>
                  </div>
                )}

                <div className={styles.detailRow}>
                  <span className={styles.label}>{t("subscriptionsPage.subscribedSince")}:</span>
                  <span className={styles.value}>
                    {formatDate(subscription.createdAt)}
                  </span>
                </div>
              </div>

              {subscription.status !== "cancelled" && !isComplimentary && (
                <>
                  <button
                    className={styles.buttonPrimary}
                    onClick={handleManageBilling}
                    disabled={openingBillingPortal}
                  >
                    {openingBillingPortal
                      ? t("subscriptionsPage.openingBilling")
                      : subscription.status === "trialing"
                        ? t("subscriptionsPage.activate")
                        : t("subscriptionsPage.managePayment")}
                  </button>

                  <button
                    className={styles.buttonDanger}
                    onClick={handleCancelSubscription}
                    disabled={cancellingSubscription}
                  >
                    {cancellingSubscription
                      ? t("subscriptionsPage.cancelling")
                      : t("subscriptionsPage.cancel")}
                  </button>
                </>
              )}
            </div>

            {/* Invoices Card */}
            <div className={styles.card}>
              <h2>{t("subscriptionsPage.invoiceHistory")}</h2>

              {invoices.length === 0 ? (
                <p className={styles.emptyState}>
                  {t("subscriptionsPage.noInvoices")}
                </p>
              ) : (
                <div className={styles.invoicesList}>
                  {invoices.map((invoice) => (
                    <div key={invoice.id} className={styles.invoiceRow}>
                      <div className={styles.invoiceInfo}>
                        <div className={styles.invoiceDate}>
                          {formatDate(invoice.createdAt)}
                        </div>
                        <div className={styles.invoicePeriod}>
                          {t("subscriptionsPage.period", {
                            start: formatDate(invoice.periodStart),
                            end: formatDate(invoice.periodEnd),
                          })}
                        </div>
                      </div>
                      <div className={styles.invoiceAmount}>
                        {formatCurrency(invoice.amount)}
                      </div>
                      <span
                        className={`${styles.badge} ${styles[`badge-${invoice.status === "paid" ? "success" : "warning"}`]}`}
                      >
                        {invoice.status === "paid"
                          ? t("subscriptionsPage.paid")
                          : t("subscriptionsPage.pending")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        </div>
    </PremiumPageShell>
  );
}

function SubscriptionsPageFallback() {
  const { t } = useTranslation();
  return (
    <PremiumPageShell title={t("subscriptionsPage.title")} subtitle={t("subscriptionsPage.loading")}>
      <div className={`fb-shimmer ${styles.loadingCard}`}>{t("subscriptionsPage.loading")}</div>
    </PremiumPageShell>
  );
}

export default function SubscriptionsPage() {
  return (
    <Suspense fallback={<SubscriptionsPageFallback />}>
      <SubscriptionsPageInner />
    </Suspense>
  );
}
