"use client";

import { useTranslation } from "react-i18next";
import styles from "@/app/invoices/invoices.module.css";
import { computeInvoicePaymentState } from "@/lib/invoice-payments";

/** Refunded and disputed money on an invoice. Shows nothing for a normal invoice. */
export default function InvoiceReturnNote({ invoice }) {
  const { t, i18n } = useTranslation();
  const { refundedAmount, disputeLostAmount, openDispute, disputeRecovery } =
    computeInvoicePaymentState(invoice);
  const money = (value) => `$${value.toFixed(2)}`;

  const lines = [];
  if (refundedAmount > 0) {
    lines.push(t("invoices.returns.refunded", { amount: money(refundedAmount) }));
  }
  if (disputeLostAmount > 0) {
    lines.push(t("invoices.returns.lost", { amount: money(disputeLostAmount) }));
  }
  for (const [result, amount] of Object.entries(disputeRecovery)) {
    if (amount > 0) {
      lines.push(t(`invoices.returns.recovery.${result}`, { amount: money(amount) }));
    }
  }
  if (openDispute) {
    const amount = money(openDispute.amount);
    lines.push(
      openDispute.dueBy
        ? t("invoices.returns.disputedUntil", {
            amount,
            date: new Intl.DateTimeFormat(i18n.language, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(openDispute.dueBy)),
          })
        : t("invoices.returns.disputed", { amount }),
    );
  }
  if (lines.length === 0) return null;

  return (
    <div className={styles.returnNote} data-testid="invoice-return-note">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
