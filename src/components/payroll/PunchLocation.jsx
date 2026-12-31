"use client";

import { useTranslation } from "react-i18next";
import styles from "@/app/payroll/payroll.module.css";

/** Where one punch was made, for the company. `event` is "clockIn" or "clockOut". */
export default function PunchLocation({ entry, event, warnOutside = false }) {
  const { t } = useTranslation();
  if (!entry?.[event]) return "—";

  const correction = event === "clockOut" && entry.metadata?.clockOutCorrection;
  if (correction) return <div className={styles.muted}>{t("payroll.time.setByCompany")}</div>;

  const lat = entry[`${event}Latitude`];
  const lng = entry[`${event}Longitude`];
  const accuracy = entry[`${event}GpsAccuracy`];
  const { reason, source } = entry.metadata?.[`${event}Location`] || {};
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lng);
  const reasonText = reason ? t(`payroll.time.noLocationReasons.${reason}`, { defaultValue: "" }) : "";

  return (
    <div className={styles.punchLocation}>
      {hasLocation ? (
        <span>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.linkBtn}
          >
            {t("payroll.time.openMap")}
          </a>
          {Number.isFinite(accuracy) ? ` ±${Math.round(accuracy)} m` : ""}
        </span>
      ) : (
        <span>
          {t("payroll.time.noLocation")}
          {reasonText ? ` (${reasonText})` : ""}
        </span>
      )}
      {warnOutside && entry[`${event}GeofenceStatus`] === "outside" ? (
        <span className={styles.badgeWarning}>{t("payroll.time.outsideArea")}</span>
      ) : null}
      {hasLocation && source === "company" ? (
        <span className={styles.muted}>{t("payroll.time.fromCompanyLogin")}</span>
      ) : null}
    </div>
  );
}
