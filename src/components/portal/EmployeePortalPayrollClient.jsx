"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiFetch } from "@/lib/client-auth";
import { useAuthSession } from "@/context/AuthSessionContext";
import { capturePayrollPunchGps } from "@/lib/payroll-client-geolocation";
import styles from "@/app/payroll/payroll.module.css";
import "@/i18n";

function money(v) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    Number(v || 0),
  );
}

function entryHours(entry) {
  if (!entry?.clockIn || !entry?.clockOut) return "—";
  const ms =
    new Date(entry.clockOut).getTime() - new Date(entry.clockIn).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  return (ms / 3_600_000).toFixed(2);
}

export default function EmployeePortalPayrollClient() {
  const { t } = useTranslation();
  const { capabilities } = useAuthSession() || {};
  const workerOnly = capabilities?.isWorker === true;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [routingNumber, setRoutingNumber] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [timeData, setTimeData] = useState(null);
  const taxYear = new Date().getFullYear();

  const loadTime = useCallback(async () => {
    const res = await apiFetch("/api/portal/payroll/time");
    const payload = await res.json();
    if (res.ok && payload.success) {
      setTimeData(payload.data);
    }
  }, []);

  const load = useCallback(async () => {
    setError("");
    const res = await apiFetch("/api/portal/payroll");
    const payload = await res.json();
    if (!res.ok || !payload.success) {
      setError(payload.error || "Unable to load portal");
      return;
    }
    setData(payload.data);
    await loadTime();
  }, [loadTime]);

  useEffect(() => {
    load();
  }, [load]);

  const saveAddress = async () => {
    if (!data?.profile) return;
    const res = await apiFetch("/api/portal/payroll", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        addressStreet: data.profile.addressStreet,
        addressCity: data.profile.addressCity,
        addressState: data.profile.addressState,
        addressZip: data.profile.addressZip,
      }),
    });
    const payload = await res.json();
    if (res.ok && payload.success) {
      setNotice(t("payroll.portal.saved"));
      setData((prev) => ({ ...prev, profile: payload.data }));
    } else {
      setError(payload.error || "Save failed");
    }
  };

  const punch = async (action) => {
    setError("");
    setNotice("");
    const { gps, denied } = await capturePayrollPunchGps();
    const metadata = gps ? { gps } : {};
    const res = await apiFetch("/api/portal/payroll/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, metadata }),
    });
    const payload = await res.json();
    if (!res.ok || !payload.success) {
      setError(payload.error || "Punch failed");
      return;
    }
    if (denied) {
      setNotice(t("payroll.time.gpsDenied"));
    } else if (payload.geofenceWarning) {
      setNotice(payload.geofenceWarning);
    } else {
      setNotice(t("payroll.time.saved"));
    }
    await loadTime();
  };

  const saveDirectDeposit = async () => {
    const res = await apiFetch("/api/portal/payroll", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        directDeposit: { routingNumber, accountNumber },
      }),
    });
    const payload = await res.json();
    if (res.ok && payload.success) {
      setNotice(t("payroll.portal.saved"));
      setRoutingNumber("");
      setAccountNumber("");
      setData((prev) => ({ ...prev, profile: payload.data }));
    } else {
      setError(payload.error || "Save failed");
    }
  };

  if (error && !data) {
    return (
      <main className={styles.page}>
        <div className={styles.error}>{error}</div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className={styles.page}>
        <p className={styles.muted}>{t("payroll.loading")}</p>
      </main>
    );
  }

  const { profile, payStubs, ptoBalanceHours, sickBalanceHours } = data;

  if (workerOnly) {
    return (
      <main className={styles.page} data-testid="employee-payroll-portal">
        <h1 className={styles.title}>{t("payroll.portal.workerTitle")}</h1>
        <p className={styles.subtitle}>{profile.fullName}</p>
        {notice ? <p className={styles.muted}>{notice}</p> : null}
        {error ? <div className={styles.error}>{error}</div> : null}

        <section className={styles.card} data-testid="portal-time-punch">
          <h2 className={styles.cardTitle}>{t("payroll.time.clockTitle")}</h2>
          {timeData?.openClock ? (
            <p className={styles.muted}>
              {t("payroll.time.clockIn")}:{" "}
              {new Date(timeData.openClock.clock_in).toLocaleString()}
            </p>
          ) : (
            <p className={styles.muted}>{t("payroll.time.notClockedIn")}</p>
          )}
          {timeData?.weekAggregation ? (
            <p className={styles.muted}>
              {t("payroll.time.totalHours")}: {timeData.weekAggregation.totalHours}h (
              {timeData.period?.periodStart} – {timeData.period?.periodEnd})
            </p>
          ) : null}
          <div className={styles.formActions}>
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={Boolean(timeData?.openClock)}
              onClick={() => punch("clock_in")}
              data-testid="portal-worker-clock-in"
            >
              {t("payroll.time.clockIn")}
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              disabled={!timeData?.openClock}
              onClick={() => punch("clock_out")}
              data-testid="portal-worker-clock-out"
            >
              {t("payroll.time.clockOut")}
            </button>
          </div>
        </section>

        <section className={styles.card} data-testid="portal-worker-hours">
          <h2 className={styles.cardTitle}>{t("payroll.portal.workerHoursTitle")}</h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t("payroll.time.clockIn")}</th>
                  <th>{t("payroll.time.clockOut")}</th>
                  <th>{t("payroll.portal.hoursColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {(timeData?.recentEntries || []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className={styles.muted}>
                      {t("payroll.portal.workerHoursEmpty")}
                    </td>
                  </tr>
                ) : (
                  (timeData?.recentEntries || []).map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        {entry.clockIn
                          ? new Date(entry.clockIn).toLocaleString()
                          : "—"}
                      </td>
                      <td>
                        {entry.clockOut
                          ? new Date(entry.clockOut).toLocaleString()
                          : "—"}
                      </td>
                      <td>{entryHours(entry)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page} data-testid="employee-payroll-portal">
      <h1 className={styles.title}>{t("payroll.portal.title")}</h1>
      <p className={styles.subtitle}>{profile.fullName}</p>

      {notice ? <p className={styles.muted}>{notice}</p> : null}

      <section className={styles.card} data-testid="portal-time-punch">
        <h2 className={styles.cardTitle}>{t("payroll.time.clockTitle")}</h2>
        {timeData?.openClock ? (
          <p className={styles.muted}>
            {t("payroll.time.clockIn")}:{" "}
            {new Date(timeData.openClock.clock_in).toLocaleString()}
          </p>
        ) : (
          <p className={styles.muted}>{t("payroll.time.notClockedIn")}</p>
        )}
        {timeData?.weekAggregation ? (
          <p className={styles.muted}>
            {t("payroll.time.totalHours")}: {timeData.weekAggregation.totalHours}h (
            {timeData.period?.periodStart} – {timeData.period?.periodEnd}
            {timeData.businessTimeZone
              ? ` · ${timeData.businessTimeZone}`
              : timeData.period?.timeZone
                ? ` · ${timeData.period.timeZone}`
                : ""}
            )
          </p>
        ) : null}
        <div className={styles.formActions}>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={Boolean(timeData?.openClock)}
            onClick={() => punch("clock_in")}
          >
            {t("payroll.time.clockIn")}
          </button>
          <button
            type="button"
            className={styles.btnGhost}
            disabled={!timeData?.openClock}
            onClick={() => punch("clock_out")}
          >
            {t("payroll.time.clockOut")}
          </button>
        </div>
      </section>

      <div className={styles.statGrid}>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>{t("payroll.fields.ptoBalance")}</div>
          <div className={styles.statValue}>{ptoBalanceHours}h</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>{t("payroll.fields.sickBalance")}</div>
          <div className={styles.statValue}>{sickBalanceHours}h</div>
        </div>
      </div>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.portal.taxForms")}</h2>
        <a
          href={`/api/portal/payroll/w2/${taxYear}?download=1`}
          className={styles.btnGhost}
        >
          {profile.taxForm === "1099" ? "Download 1099-NEC" : t("payroll.actions.downloadW2")} ({taxYear})
        </a>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.portal.address")}</h2>
        <div className={styles.grid2}>
          <input
            className={styles.field}
            value={profile.addressStreet || ""}
            onChange={(e) =>
              setData((d) => ({
                ...d,
                profile: { ...d.profile, addressStreet: e.target.value },
              }))
            }
          />
          <input
            className={styles.field}
            value={profile.addressCity || ""}
            onChange={(e) =>
              setData((d) => ({
                ...d,
                profile: { ...d.profile, addressCity: e.target.value },
              }))
            }
          />
        </div>
        <div className={styles.formActions}>
          <button type="button" className={styles.btnPrimary} onClick={saveAddress}>
            {t("payroll.portal.saveProfile")}
          </button>
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.fields.routingNumber")}</h2>
        {profile.hasDirectDeposit ? (
          <p className={styles.muted}>Account ending •••• {profile.directDepositLast4}</p>
        ) : null}
        <div className={styles.grid2}>
          <input
            className={styles.field}
            placeholder={t("payroll.fields.routingNumber")}
            value={routingNumber}
            onChange={(e) => setRoutingNumber(e.target.value)}
          />
          <input
            className={styles.field}
            placeholder={t("payroll.fields.accountNumber")}
            type="password"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
          />
        </div>
        <div className={styles.formActions}>
          <button type="button" className={styles.btnPrimary} onClick={saveDirectDeposit}>
            {t("payroll.portal.saveProfile")}
          </button>
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.portal.payStubs")}</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t("payroll.fields.period")}</th>
                <th>{t("payroll.fields.net")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(payStubs || []).map((stub) => (
                <tr key={stub.id}>
                  <td>
                    {stub.run?.periodStart} – {stub.run?.periodEnd}
                  </td>
                  <td>{money(stub.netPay)}</td>
                  <td>
                    {stub.run?.id ? (
                      <a
                        href={`/api/payroll/runs/${stub.run.id}/items/${stub.id}/pdf?download=1`}
                        className={styles.linkBtn}
                      >
                        {t("payroll.actions.downloadStub")}
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {notice ? <div className={styles.success}>{notice}</div> : null}
      {error ? <div className={styles.error}>{error}</div> : null}
    </main>
  );
}
