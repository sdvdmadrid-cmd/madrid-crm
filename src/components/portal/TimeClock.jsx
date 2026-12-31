"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiFetch } from "@/lib/client-auth";
import { formatShiftTime, zonedYmd } from "@/lib/payroll-business-timezone";
import { readPunchMetadata } from "@/lib/payroll-client-geolocation";
import { isShiftInReview } from "@/lib/payroll-open-shift";
import styles from "./time-clock.module.css";

/** The employee's own clock. `onChange` reloads `timeData` after a punch. */
export default function TimeClock({ timeData, onChange }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const clockIn = timeData?.openClock?.clock_in || null;
  const timeZone = timeData?.businessTimeZone;

  useEffect(() => {
    if (!clockIn) return undefined;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (isShiftInReview(clockIn, time)) onChange();
    }, 30_000);
    return () => clearInterval(timer);
  }, [clockIn, onChange]);

  const punch = async (action) => {
    setBusy(true);
    setMessage(null);
    try {
      const metadata = await readPunchMetadata();
      const res = await apiFetch("/api/portal/payroll/time", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, metadata }),
      });
      const payload = await res.json();
      if (res.ok && payload.success) {
        setMessage({
          ok: true,
          text: t(action === "clock_in" ? "payroll.time.clockedInSaved" : "payroll.time.clockedOutSaved"),
        });
      } else if (payload.code !== "SHIFT_NEEDS_REVIEW") {
        // That one is already explained by the review message below the clock.
        setMessage({
          ok: false,
          text: t(`payroll.time.errors.${payload.code}`, {
            defaultValue: t("payroll.time.errors.failed"),
          }),
        });
      }
      setNow(Date.now());
      await onChange();
    } catch {
      setMessage({ ok: false, text: t("payroll.time.errors.network") });
    } finally {
      setBusy(false);
    }
  };

  const minutes = clockIn ? Math.max(0, Math.floor((now - new Date(clockIn).getTime()) / 60_000)) : 0;
  const startedToday = clockIn && zonedYmd(clockIn, timeZone) === zonedYmd(now, timeZone);
  const action = clockIn ? "clock_out" : "clock_in";

  return (
    <>
      {timeData?.shiftNeedsReview ? (
        <p className={styles.review} data-testid="portal-shift-review">
          {t("payroll.time.shiftNeedsReview")}
        </p>
      ) : null}
      {message ? (
        <p className={message.ok ? styles.saved : styles.failed} role="status">
          {message.text}
        </p>
      ) : null}
      <section
        className={clockIn ? `${styles.clock} ${styles.clockOn}` : styles.clock}
        data-testid="portal-time-punch"
      >
        <h2 className={styles.state}>
          {t(clockIn ? "payroll.time.clockedInTitle" : "payroll.time.notClockedIn")}
        </h2>
        {clockIn ? (
          <>
            <p className={styles.since} data-testid="portal-clocked-in-since">
              {t("payroll.time.since", {
                time: formatShiftTime(clockIn, {
                  timeZone,
                  locale: i18n.language,
                  timeOnly: startedToday,
                }),
              })}
            </p>
            <p className={styles.elapsed}>
              {t("payroll.time.elapsed", { hours: Math.floor(minutes / 60), minutes: minutes % 60 })}
            </p>
          </>
        ) : null}
        <button
          type="button"
          className={styles.punch}
          disabled={busy}
          onClick={() => punch(action)}
          data-testid={clockIn ? "portal-worker-clock-out" : "portal-worker-clock-in"}
        >
          {t(busy ? "payroll.time.saving" : clockIn ? "payroll.time.clockOut" : "payroll.time.clockIn")}
        </button>
        <p className={styles.location}>{t("payroll.time.locationNotice")}</p>
        {timeData?.weekAggregation ? (
          <p className={styles.week}>
            {t("payroll.time.totalHours")}: {timeData.weekAggregation.totalHours} h
          </p>
        ) : null}
      </section>
    </>
  );
}
