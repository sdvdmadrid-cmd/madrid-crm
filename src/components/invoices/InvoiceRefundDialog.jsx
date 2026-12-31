"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import styles from "@/app/invoices/invoices.module.css";
import { apiFetch } from "@/lib/client-auth";

const dollars = (cents) => (cents / 100).toFixed(2);
const money = (cents) => `$${dollars(cents)}`;

/** Stripe may or may not have sent the refund, so the same attempt must be repeated. */
const UNKNOWN_RESULT = new Set(["unconfirmed", "in_progress"]);

/** A stalled connection must end in a message with a retry, not in endless loading. */
const LOAD_TIMEOUT_MS = 20_000;
const REFUND_TIMEOUT_MS = 60_000;

async function requestRefunds(invoiceId, init) {
  let payload = null;
  try {
    const res = await apiFetch(`/api/invoices/${invoiceId}/refunds`, {
      cache: "no-store",
      timeoutMs: init ? REFUND_TIMEOUT_MS : LOAD_TIMEOUT_MS,
      ...init,
    });
    payload = await res.json();
  } catch {
    // No readable answer: handled below as an unknown result.
  }
  if (payload?.success) return payload.data;
  throw Object.assign(new Error("Refund request failed"), {
    code: payload?.code || "unconfirmed",
  });
}

const isRefundable = (payment) => payment.remainingCents > 0 && !payment.openDispute;

export default function InvoiceRefundDialog({ invoice, onClose, onRefunded }) {
  const { t, i18n } = useTranslation();
  const [payments, setPayments] = useState(null);
  const [paymentId, setPaymentId] = useState("");
  const [amount, setAmount] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [unknownResult, setUnknownResult] = useState(false);
  const requestIdRef = useRef("");
  const titleRef = useRef(null);

  const choose = useCallback((payment) => {
    requestIdRef.current = crypto.randomUUID();
    setPaymentId(payment?.paymentId || "");
    setAmount(payment ? dollars(payment.remainingCents) : "");
  }, []);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const data = await requestRefunds(invoice._id);
      setPayments(data.payments);
      choose(data.payments.find(isRefundable) || data.payments[0]);
    } catch {
      setLoadFailed(true);
    }
  }, [invoice._id, choose]);

  useEffect(() => {
    titleRef.current?.focus();
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !sending) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const payment = payments?.find((item) => item.paymentId === paymentId);
  const amountText = amount.trim();
  const amountCents = /^\d+(\.\d{1,2})?$/.test(amountText)
    ? Math.round(Number(amountText) * 100)
    : 0;
  const tooMuch = Boolean(payment) && amountCents > payment.remainingCents;
  const canRefund = payment && isRefundable(payment) && amountCents > 0 && !tooMuch;

  const submit = async (event) => {
    event.preventDefault();
    if (!canRefund || sending) return;
    setSending(true);
    setErrorCode("");
    try {
      const data = await requestRefunds(invoice._id, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentId,
          amount: amountText,
          requestId: requestIdRef.current,
          expectedRemainingCents: payment.remainingCents,
        }),
      });
      onRefunded(data.invoice, money(data.refundedCents));
      return;
    } catch (error) {
      const unknown = UNKNOWN_RESULT.has(error.code);
      setErrorCode(error.code);
      setUnknownResult(unknown);
      if (!unknown) await load();
    }
    setSending(false);
  };

  const paidOn = (value) =>
    value
      ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(
          new Date(value),
        )
      : "";

  let body;
  if (loadFailed) {
    body = (
      <>
        <p className={styles.refundError} role="alert">
          {t("invoices.refund.loadError")}
        </p>
        <button type="button" className={styles.btnGhost} onClick={load}>
          {t("invoices.refund.retry")}
        </button>
      </>
    );
  } else if (!payments) {
    body = <p className={styles.refundText}>{t("invoices.refund.loading")}</p>;
  } else if (!payment) {
    body = <p className={styles.refundText}>{t("invoices.refund.none")}</p>;
  } else {
    body = (
      <>
        {payments.length > 1 ? (
          <label className={styles.refundField}>
            {t("invoices.refund.payment")}
            <select
              className={styles.fieldCompact}
              value={paymentId}
              disabled={sending || unknownResult}
              onChange={(event) =>
                choose(payments.find((item) => item.paymentId === event.target.value))
              }
            >
              {payments.map((item) => (
                <option key={item.paymentId} value={item.paymentId}>
                  {money(item.amountCents)} · {paidOn(item.paidAt)}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <dl className={styles.refundRows}>
          <div>
            <dt>{t("invoices.refund.paid")}</dt>
            <dd>{money(payment.amountCents)}</dd>
          </div>
          {payment.refundedCents + payment.disputeLostCents > 0 ? (
            <div>
              <dt>{t("invoices.refund.alreadyReturned")}</dt>
              <dd>{money(payment.refundedCents + payment.disputeLostCents)}</dd>
            </div>
          ) : null}
          <div>
            <dt>{t("invoices.refund.available")}</dt>
            <dd>{money(payment.remainingCents)}</dd>
          </div>
        </dl>

        {payment.openDispute ? (
          <p className={styles.refundText}>{t("invoices.refund.errors.disputed")}</p>
        ) : payment.remainingCents > 0 ? (
          <>
            <label className={styles.refundField}>
              {t("invoices.refund.amount")}
              <input
                className={styles.fieldCompact}
                inputMode="decimal"
                value={amount}
                disabled={sending || unknownResult}
                aria-invalid={tooMuch}
                onChange={(event) => setAmount(event.target.value)}
              />
            </label>
            {tooMuch ? (
              <p className={styles.refundError} role="alert">
                {t("invoices.refund.errors.exceeds_remaining")}
              </p>
            ) : null}
            <p className={styles.refundText}>
              {t("invoices.refund.toClient")}
              {payment.fromContractorBalance
                ? ` ${t("invoices.refund.fromBalance")}`
                : ""}
              {payment.cardFeeCents > 0
                ? ` ${t("invoices.refund.feeKept", { fee: money(payment.cardFeeCents) })}`
                : ""}
            </p>
            <p className={styles.refundText}>{t("invoices.refund.final")}</p>
          </>
        ) : null}
      </>
    );
  }

  return (
    <div className={styles.paymentModalBackdrop} data-testid="invoice-refund-dialog">
      <form
        className={styles.paymentModal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-refund-title"
        onSubmit={submit}
      >
        <h3
          id="invoice-refund-title"
          ref={titleRef}
          tabIndex={-1}
          className={styles.paymentModalTitle}
        >
          {t("invoices.refund.title")}
        </h3>
        <p className={styles.paymentModalMeta}>
          {[invoice.invoiceNumber, invoice.clientName].filter(Boolean).join(" · ")}
        </p>
        {body}
        {errorCode ? (
          <p className={styles.refundError} role="alert">
            {t(`invoices.refund.errors.${errorCode}`, {
              defaultValue: t("invoices.refund.errors.refund_failed"),
            })}
          </p>
        ) : null}
        <div className={styles.formActions}>
          {payment && isRefundable(payment) ? (
            <button
              type="submit"
              className={styles.btnRefund}
              disabled={!canRefund || sending}
            >
              {sending
                ? t("invoices.refund.sending")
                : t("invoices.refund.confirm", { amount: money(amountCents) })}
            </button>
          ) : null}
          <button
            type="button"
            className={styles.btnGhost}
            onClick={onClose}
            disabled={sending}
          >
            {t("invoices.refund.close")}
          </button>
        </div>
      </form>
    </div>
  );
}
