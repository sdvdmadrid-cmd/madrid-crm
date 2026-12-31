"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiFetch } from "@/lib/client-auth";
import {
  formatShiftTime,
  toZonedInput,
  zonedInputToUtc,
} from "@/lib/payroll-business-timezone";
import { computeHoursFromClock } from "@/lib/payroll-time-utils";
import styles from "@/app/payroll/payroll.module.css";

const API = "/api/payroll/time-entries/review";

function ShiftRow({ shift, timeZone, onSaved }) {
  const { t, i18n } = useTranslation();
  const [value, setValue] = useState(() => toZonedInput(shift.clockIn, timeZone));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputId = `shift-review-${shift.id}`;
  const hours = computeHoursFromClock(shift.clockIn, zonedInputToUtc(value, timeZone));

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await apiFetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: shift.id, clockOutLocal: value }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        setError(
          t(`payroll.time.errors.${payload.code}`, { defaultValue: t("payroll.time.errors.failed") }),
        );
        return;
      }
      onSaved(payload.data);
    } catch {
      setError(t("payroll.time.errors.network"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className={styles.reviewRow} onSubmit={save} data-testid="payroll-shift-review-row">
      <div>
        <strong>{shift.employeeName}</strong>
        <div>
          {t("payroll.time.review.clockedInAt", {
            time: formatShiftTime(shift.clockIn, { timeZone, locale: i18n.language }),
          })}
        </div>
      </div>
      <div className={styles.formField}>
        <label className={styles.formLabel} htmlFor={inputId}>
          {t("payroll.time.review.inputLabel")}
        </label>
        <input
          id={inputId}
          type="datetime-local"
          className={styles.field}
          value={value}
          min={toZonedInput(shift.clockIn, timeZone)}
          max={toZonedInput(new Date(), timeZone)}
          onChange={(e) => setValue(e.target.value)}
          required
        />
      </div>
      <div className={styles.reviewHours}>
        {hours > 0 ? t("payroll.time.review.hours", { hours }) : ""}
      </div>
      <button type="submit" className={styles.btnPrimary} disabled={saving || hours <= 0}>
        {t(saving ? "payroll.time.saving" : "payroll.time.review.setTime")}
      </button>
      {error ? (
        <div className={styles.error} role="alert">
          {error}
        </div>
      ) : null}
    </form>
  );
}

/** Shows nothing when no shift needs a clock-out time. */
export default function ShiftReviewPanel({ onChanged }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [saved, setSaved] = useState([]);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(API);
      const payload = await res.json();
      if (res.ok && payload.success) setData(payload.data);
    } catch {
      // The rest of the page reports connection problems.
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaved = async (result) => {
    setSaved((list) => [...list, result]);
    await load();
    await onChanged?.();
  };

  const shifts = data?.items || [];
  if (!shifts.length && !saved.length) return null;

  return (
    <>
      {saved.map(({ entry, closedRun }) => (
        <div key={entry.id} className={closedRun ? styles.warning : styles.success} role="status">
          {t("payroll.time.review.saved", { name: entry.employeeName, hours: entry.hours })}
          {closedRun ? (
            <>
              {" "}
              {t("payroll.time.review.closedRun", {
                start: closedRun.periodStart,
                end: closedRun.periodEnd,
              })}
            </>
          ) : null}
        </div>
      ))}
      {shifts.length ? (
        <section className={styles.reviewCard} data-testid="payroll-shift-review">
          <h2 className={styles.cardTitle}>
            {t("payroll.time.review.title")} ({shifts.length})
          </h2>
          <p className={styles.reviewHelp}>
            {t("payroll.time.review.help")}{" "}
            {t("payroll.time.review.timeZone", { zone: data.businessTimeZone })}
          </p>
          {shifts.map((shift) => (
            <ShiftRow
              key={shift.id}
              shift={shift}
              timeZone={data.businessTimeZone}
              onSaved={handleSaved}
            />
          ))}
        </section>
      ) : null}
    </>
  );
}
