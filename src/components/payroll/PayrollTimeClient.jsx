"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import PayrollNav from "@/components/payroll/PayrollNav";
import PayrollTimeMap from "@/components/payroll/PayrollTimeMap";
import PunchLocation from "@/components/payroll/PunchLocation";
import ShiftReviewPanel from "@/components/payroll/ShiftReviewPanel";
import { formatShiftTime, toZonedInput } from "@/lib/payroll-business-timezone";
import { readPunchMetadata } from "@/lib/payroll-client-geolocation";
import { apiFetch } from "@/lib/client-auth";
import styles from "@/app/payroll/payroll.module.css";
import "@/i18n";

export default function PayrollTimeClient() {
  const { t, i18n } = useTranslation();
  const [employees, setEmployees] = useState([]);
  const [entries, setEntries] = useState([]);
  const [workGeofence, setWorkGeofence] = useState(null);
  const [timeZone, setTimeZone] = useState("");
  const [punching, setPunching] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [jobId, setJobId] = useState("");
  const [hours, setHours] = useState("");
  const [entryType, setEntryType] = useState("pto");
  const [hourlyRate, setHourlyRate] = useState("");
  const [correction, setCorrection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [employeesRes, entriesRes, settingsRes] = await Promise.all([
        apiFetch("/api/payroll/employees?status=active"),
        apiFetch("/api/payroll/time-entries?limit=50"),
        apiFetch("/api/payroll/settings"),
      ]);
      const employeesPayload = await employeesRes.json();
      const entriesPayload = await entriesRes.json();
      const settingsPayload = await settingsRes.json();
      if (employeesPayload.success) {
        setEmployees(employeesPayload.data || []);
        if (!employeeId && employeesPayload.data?.[0]?.id) {
          setEmployeeId(employeesPayload.data[0].id);
          setHourlyRate(String(employeesPayload.data[0].hourlyRate || ""));
        }
      }
      if (entriesPayload.success) {
        setEntries(entriesPayload.data?.items || []);
      }
      if (settingsPayload.success) {
        setWorkGeofence(settingsPayload.data?.workGeofence || null);
        setTimeZone(settingsPayload.data?.businessTimeZone || "");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const postAction = async (body) => {
    setError("");
    setNotice("");
    const res = await apiFetch("/api/payroll/time-entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await res.json();
    if (!res.ok || !payload.success) {
      setError(
        t(`payroll.time.errors.${payload.code}`, {
          defaultValue: payload.error || t("payroll.time.errors.failed"),
        }),
      );
      return;
    }
    setNotice(t("payroll.time.saved"));
    await loadData();
  };

  const punchWithGps = async (action) => {
    setPunching(true);
    try {
      await postAction({
        action,
        employeeId,
        jobId: jobId || undefined,
        hourlyRate: action === "clock_in" ? Number(hourlyRate || 0) : undefined,
        metadata: await readPunchMetadata(),
      });
    } catch {
      setError(t("payroll.time.errors.network"));
    } finally {
      setPunching(false);
    }
  };

  const clockIn = () => punchWithGps("clock_in");
  const clockOut = () => punchWithGps("clock_out");

  const saveManual = () =>
    postAction({
      action: "manual",
      employeeId,
      jobId: jobId || undefined,
      entryType,
      hours: Number(hours || 0),
      hourlyRate: Number(hourlyRate || 0),
    });

  return (
    <main className={styles.page} data-testid="payroll-time-page">
      <header className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>{t("payroll.time.title")}</h1>
          <p className={styles.subtitle}>{t("payroll.time.subtitle")}</p>
        </div>
      </header>

      <PayrollNav />

      <ShiftReviewPanel onChanged={loadData} />

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.time.clockTitle")}</h2>
        <div className={styles.grid2}>
          <select
            className={styles.fieldSelect}
            value={employeeId}
            onChange={(e) => {
              const id = e.target.value;
              setEmployeeId(id);
              const employee = employees.find((row) => row.id === id);
              setHourlyRate(String(employee?.hourlyRate || ""));
            }}
          >
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.fullName}
              </option>
            ))}
          </select>
          <input
            className={styles.field}
            placeholder={t("payroll.time.jobIdOptional")}
            value={jobId}
            onChange={(e) => setJobId(e.target.value)}
          />
          <input
            className={styles.field}
            type="number"
            min="0"
            step="0.01"
            placeholder={t("payroll.fields.hourlyRate")}
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
          />
        </div>
        <div className={styles.formActions}>
          <button type="button" className={styles.btnPrimary} onClick={clockIn} disabled={punching}>
            {t("payroll.time.clockIn")}
          </button>
          <button type="button" className={styles.btnGhost} onClick={clockOut} disabled={punching}>
            {t("payroll.time.clockOut")}
          </button>
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.time.mapTitle")}</h2>
        <PayrollTimeMap entries={entries} workGeofence={workGeofence} />
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.time.manualTitle")}</h2>
        <div className={styles.grid2}>
          <select
            className={styles.fieldSelect}
            value={entryType}
            onChange={(e) => setEntryType(e.target.value)}
          >
            <option value="pto">{t("payroll.time.pto")}</option>
            <option value="sick">{t("payroll.time.sick")}</option>
          </select>
          <input
            className={styles.field}
            type="number"
            min="0"
            step="0.25"
            placeholder={t("payroll.fields.hours")}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
          />
        </div>
        <div className={styles.formActions}>
          <button type="button" className={styles.btnPrimary} onClick={saveManual}>
            {t("payroll.time.saveEntry")}
          </button>
        </div>
      </section>

      {correction ? (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>{t("payroll.time.correctTimes")}</h2>
          <div className={styles.grid2}>
            <input
              className={styles.field}
              type="datetime-local"
              value={correction.clockIn}
              onChange={(e) => setCorrection((current) => ({ ...current, clockIn: e.target.value }))}
            />
            <input
              className={styles.field}
              type="datetime-local"
              value={correction.clockOut}
              onChange={(e) => setCorrection((current) => ({ ...current, clockOut: e.target.value }))}
            />
          </div>
          <div className={styles.formActions}>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={async () => {
                setError("");
                const res = await apiFetch("/api/payroll/time-entries/review", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    entryId: correction.id,
                    clockInLocal: correction.clockIn,
                    clockOutLocal: correction.clockOut,
                  }),
                });
                const payload = await res.json();
                if (!res.ok || !payload.success) {
                  setError(payload.error || t("payroll.time.errors.failed"));
                  return;
                }
                setCorrection(null);
                setNotice(t("payroll.time.saved"));
                await loadData();
              }}
            >
              {t("payroll.time.saveCorrection")}
            </button>
          </div>
        </section>
      ) : null}

      {error ? <div className={styles.error}>{error}</div> : null}
      {notice ? <div className={styles.success}>{notice}</div> : null}

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("payroll.time.recentTitle")}</h2>
        {loading ? <p className={styles.muted}>{t("payroll.loading")}</p> : null}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t("payroll.fields.name")}</th>
                <th>{t("payroll.fields.status")}</th>
                <th>{t("payroll.time.entryType")}</th>
                <th>{t("payroll.fields.hours")}</th>
                <th>{t("payroll.time.clockIn")}</th>
                <th>{t("payroll.time.clockOut")}</th>
                <th>{t("payroll.time.correctTimes")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.employeeName || "—"}</td>
                  <td>
                    {entry.needsReview ? (
                      <span className={styles.badgeWarning}>{t("payroll.time.needsReview")}</span>
                    ) : (
                      entry.status
                    )}
                  </td>
                  <td>{entry.entryType}</td>
                  <td>{entry.hours}</td>
                  {["clockIn", "clockOut"].map((event) => (
                    <td key={event}>
                      {formatShiftTime(entry[event], { timeZone, locale: i18n.language })}
                      <PunchLocation
                        entry={entry}
                        event={event}
                        warnOutside={workGeofence?.enabled === true}
                      />
                    </td>
                  ))}
                  <td>
                    {entry.clockIn && entry.clockOut ? (
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() =>
                          setCorrection({
                            id: entry.id,
                            clockIn: toZonedInput(entry.clockIn, timeZone),
                            clockOut: toZonedInput(entry.clockOut, timeZone),
                          })
                        }
                      >
                        {t("payroll.time.correctTimes")}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}