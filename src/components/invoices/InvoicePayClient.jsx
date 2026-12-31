"use client";

import { useCallback, useEffect, useState } from "react";
import i18n, { ensureLocaleLoaded } from "@/i18n";
import { INVOICE_PAY_STATE, isPayableState } from "@/lib/invoice-pay-state";
import { resolveUiLanguage } from "@/lib/ui-language-storage";
import styles from "./InvoicePayClient.module.css";

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
  { value: "pl", label: "Polski" },
];
const MONEY_LOCALES = { en: "en-US", es: "es-US", pl: "pl-PL" };

/** Waits between checks while Stripe confirms. It stops by itself after the last. */
const CONFIRM_POLL_MS = [2_000, 4_000, 7_000, 12_000, 20_000, 30_000];

const SETTLED_STATES = new Set([
  INVOICE_PAY_STATE.PAID,
  INVOICE_PAY_STATE.REFUNDED,
  INVOICE_PAY_STATE.PARTLY_REFUNDED,
  INVOICE_PAY_STATE.RETURNED,
]);

const STATUS_TONES = {
  [INVOICE_PAY_STATE.PAID]: "success",
  [INVOICE_PAY_STATE.REFUNDED]: "success",
  [INVOICE_PAY_STATE.PARTLY_REFUNDED]: "success",
  [INVOICE_PAY_STATE.CONFIRMING]: "pending",
};

async function requestInvoice(path, init) {
  const res = await fetch(path, { cache: "no-store", ...init });
  const json = await res.json().catch(() => null);
  if (!json?.success) {
    const error = new Error("Request failed");
    error.code = json?.code || "UNAVAILABLE";
    throw error;
  }
  return json.data;
}

function StatusIcon({ tone }) {
  return (
    <span className={`${styles.icon} ${styles[tone]}`} aria-hidden="true">
      {tone === "success" ? "\u2713" : tone === "pending" ? "\u2026" : "!"}
    </span>
  );
}

function AmountRow({ label, value }) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export default function InvoicePayClient({ token, returnedFromCheckout }) {
  const apiPath = `/api/public/invoices/${encodeURIComponent(token)}`;
  const [language, setLanguage] = useState("en");
  const [view, setView] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [payError, setPayError] = useState("");
  const [paying, setPaying] = useState(false);
  const [pollCount, setPollCount] = useState(0);

  const t = i18n.getFixedT(language);
  const money = (value) =>
    new Intl.NumberFormat(MONEY_LOCALES[language], {
      style: "currency",
      currency: "USD",
    }).format(value);

  const changeLanguage = async (next) => {
    await ensureLocaleLoaded(next);
    setLanguage(next);
  };

  const fetchView = useCallback(
    () => requestInvoice(returnedFromCheckout ? `${apiPath}?returned=1` : apiPath),
    [apiPath, returnedFromCheckout],
  );

  const load = useCallback(async () => {
    setLoadError("");
    setPayError("");
    try {
      const next = await fetchView();
      const documentLanguage = resolveUiLanguage(next.language);
      await ensureLocaleLoaded(documentLanguage);
      setLanguage(documentLanguage);
      setPollCount(0);
      setView(next);
    } catch (error) {
      setLoadError(error.code || "UNAVAILABLE");
    }
  }, [fetchView]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    // Coming back with the browser's Back button restores the page mid-payment.
    const onPageShow = (event) => {
      if (!event.persisted) return;
      setPaying(false);
      load();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [load]);

  const confirming = view?.state === INVOICE_PAY_STATE.CONFIRMING;
  useEffect(() => {
    if (!confirming || pollCount >= CONFIRM_POLL_MS.length) return undefined;
    const timer = setTimeout(async () => {
      try {
        setView(await fetchView());
      } catch {
        // Keep the confirming message; the next check or a reload picks it up.
      }
      setPollCount((count) => count + 1);
    }, CONFIRM_POLL_MS[pollCount]);
    return () => clearTimeout(timer);
  }, [confirming, pollCount, fetchView]);

  const pay = async () => {
    setPaying(true);
    setPayError("");
    try {
      const result = await requestInvoice(`${apiPath}/checkout`, { method: "POST" });
      if (result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }
      setView(result.view);
    } catch (error) {
      setPayError(error.code || "UNAVAILABLE");
    }
    setPaying(false);
  };

  const errorText = (code) =>
    t(code === "RATE_LIMITED" ? "invoicePay.rateLimited" : "invoicePay.loadError");

  let body;
  if (!view && loadError) {
    body = (
      <div className={styles.status} role="alert">
        <StatusIcon tone="notice" />
        <p className={styles.message}>{errorText(loadError)}</p>
        <button type="button" className={styles.secondary} onClick={load}>
          {t("invoicePay.retry")}
        </button>
      </div>
    );
  } else if (!view) {
    body = <p className={styles.loading}>{t("invoicePay.loading")}</p>;
  } else {
    const payable = isPayableState(view.state);
    const showAmounts =
      payable ||
      view.state === INVOICE_PAY_STATE.UNAVAILABLE ||
      view.state === INVOICE_PAY_STATE.TOO_SMALL;

    body = (
      <>
        {view.companyName || view.logoUrl ? (
          <header className={styles.company}>
            {view.logoUrl ? (
              // biome-ignore lint/performance/noImgElement: contractor logos are arbitrary https or data URLs
              <img src={view.logoUrl} alt="" className={styles.logo} />
            ) : null}
            <h1 className={styles.companyName}>{view.companyName}</h1>
            {view.invoiceNumber ? (
              <p className={styles.invoiceNumber}>
                {t("invoicePay.invoiceNumber", { number: view.invoiceNumber })}
              </p>
            ) : null}
          </header>
        ) : null}

        {payable ? null : (
          <div className={styles.status} aria-live="polite">
            <StatusIcon tone={STATUS_TONES[view.state] || "notice"} />
            <h2 className={styles.statusTitle}>
              {t(`invoicePay.states.${view.state}.title`)}
            </h2>
            <p className={styles.message}>
              {t(`invoicePay.states.${view.state}.body`)}
            </p>
          </div>
        )}

        {showAmounts ? (
          <section className={styles.amounts}>
            <p className={styles.balanceLabel}>{t("invoicePay.balanceDue")}</p>
            <p className={styles.balance}>{money(view.balanceDue)}</p>
            <dl className={styles.rows}>
              <AmountRow
                label={t("invoicePay.invoiceTotal")}
                value={money(view.invoiceTotal)}
              />
              <AmountRow
                label={t("invoicePay.amountPaid")}
                value={money(view.amountPaid)}
              />
              {view.amountReturned ? (
                <AmountRow
                  label={t("invoicePay.amountReturned")}
                  value={money(view.amountReturned)}
                />
              ) : null}
            </dl>
          </section>
        ) : null}

        {SETTLED_STATES.has(view.state) ? (
          <dl className={styles.rows}>
            <AmountRow
              label={t("invoicePay.amountPaid")}
              value={money(view.amountPaid)}
            />
            {view.amountReturned ? (
              <AmountRow
                label={t("invoicePay.amountReturned")}
                value={money(view.amountReturned)}
              />
            ) : null}
            <AmountRow
              label={t("invoicePay.balanceDue")}
              value={money(view.balanceDue)}
            />
          </dl>
        ) : null}

        {payable ? (
          <>
            <button
              type="button"
              className={styles.pay}
              onClick={pay}
              disabled={paying}
            >
              {paying
                ? t("invoicePay.opening")
                : t("invoicePay.pay", { amount: money(view.balanceDue) })}
            </button>
            {payError ? (
              <p className={styles.error} role="alert">
                {payError === "RATE_LIMITED"
                  ? t("invoicePay.rateLimited")
                  : t("invoicePay.payError")}
              </p>
            ) : null}
            <p className={styles.finePrint}>{t("invoicePay.secure")}</p>
          </>
        ) : null}
      </>
    );
  }

  return (
    <main className={styles.page} lang={language}>
      <div className={styles.card}>{body}</div>
      <fieldset className={styles.languages}>
        <legend className={styles.srOnly}>{t("invoicePay.language")}</legend>
        {LANGUAGES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            lang={value}
            aria-pressed={language === value}
            className={styles.language}
            onClick={() => changeLanguage(value)}
          >
            {label}
          </button>
        ))}
      </fieldset>
      <p className={styles.powered}>{t("invoicePay.poweredBy")}</p>
    </main>
  );
}
