"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  formatDriveDistance,
  formatDriveDuration,
} from "@/lib/google-route-optimization-core";

function stopsForDate(appointments, dateKey) {
  return (appointments || [])
    .filter((row) => {
      if (String(row?.date || "") !== dateKey) return false;
      if (String(row?.status || "").toLowerCase() === "cancelled") return false;
      return Boolean(String(row?.location || "").trim());
    })
    .sort((a, b) => String(a?.time || "").localeCompare(String(b?.time || "")));
}

export default function RouteOptimizerPanel({ dateKey, appointments }) {
  const { t } = useTranslation();
  const [configured, setConfigured] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [roundTrip, setRoundTrip] = useState(true);
  const [result, setResult] = useState(null);
  const [quota, setQuota] = useState(null);

  const dayStops = useMemo(
    () => stopsForDate(appointments, dateKey),
    [appointments, dateKey],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/operations/route-optimize", {
          credentials: "include",
        });
        const payload = await res.json().catch(() => null);
        if (active) {
          setConfigured(Boolean(payload?.data?.configured));
          if (payload?.data?.quota) setQuota(payload.data.quota);
        }
      } catch {
        if (active) setConfigured(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const runOptimize = useCallback(async () => {
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/operations/route-optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          date: dateKey,
          roundTrip,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.success) {
        throw new Error(payload?.error || t("calendar.routeOptimizer.errorGeneric"));
      }
      setResult(payload.data);
      if (payload.data?.quota) setQuota(payload.data.quota);
    } catch (err) {
      setError(err?.message || t("calendar.routeOptimizer.errorGeneric"));
    } finally {
      setLoading(false);
    }
  }, [dateKey, roundTrip, t]);

  if (!dateKey) return null;

  const canOptimize =
    dayStops.length >= 1 &&
    configured !== false &&
    (quota == null || quota.remaining > 0);

  return (
    <div
      className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-4 py-3"
      data-testid="calendar-route-optimizer"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-emerald-800">
            {t("calendar.routeOptimizer.title")}
          </p>
          <p className="mt-0.5 text-xs text-emerald-900/80">
            {t("calendar.routeOptimizer.subtitle", { count: dayStops.length })}
            {quota ? (
              <span className="ml-1 text-emerald-800/70">
                {t("calendar.routeOptimizer.quotaRemaining", {
                  remaining: quota.remaining,
                  limit: quota.limit,
                })}
              </span>
            ) : null}
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-emerald-900">
          <input
            type="checkbox"
            checked={roundTrip}
            onChange={(e) => setRoundTrip(e.target.checked)}
            className="rounded border-emerald-300"
          />
          {t("calendar.routeOptimizer.roundTrip")}
        </label>
      </div>

      {configured === false ? (
        <p className="mt-2 text-xs text-amber-800">
          {t("calendar.routeOptimizer.notConfigured")}
        </p>
      ) : null}

      {dayStops.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">
          {t("calendar.routeOptimizer.noStops")}
        </p>
      ) : (
        <ul className="mt-2 max-h-28 overflow-y-auto text-xs text-slate-700">
          {dayStops.map((row) => (
            <li key={row._id || row.id} className="flex gap-2 py-0.5">
              <span className="font-mono text-slate-500">{row.time || "—"}</span>
              <span className="truncate">
                {row.title || row.clientName} — {row.location}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!canOptimize || loading}
          onClick={runOptimize}
          className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="calendar-route-optimize-btn"
        >
          {loading
            ? t("calendar.routeOptimizer.optimizing")
            : t("calendar.routeOptimizer.optimize")}
        </button>
        {result?.mapsUrl ? (
          <a
            href={result.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
          >
            {t("calendar.routeOptimizer.openMaps")}
          </a>
        ) : null}
      </div>

      {error ? (
        <p className="mt-2 text-xs text-red-700" data-testid="calendar-route-optimizer-error">
          {error}
        </p>
      ) : null}

      {result?.orderedStops?.length ? (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-white/90 p-2.5">
          <p className="text-xs font-semibold text-slate-700">
            {t("calendar.routeOptimizer.optimizedOrder")}
            {result.metrics ? (
              <span className="ml-2 font-normal text-slate-500">
                {formatDriveDistance(result.metrics.distanceMeters)} ·{" "}
                {formatDriveDuration(result.metrics.durationSeconds)}
              </span>
            ) : null}
          </p>
          <ol className="mt-1.5 list-decimal pl-4 text-xs text-slate-800">
            {result.orderedStops.map((stop, index) => (
              <li key={stop.id || `${stop.address}-${index}`} className="py-0.5">
                <span className="font-medium">{stop.label || stop.clientName}</span>
                {stop.time ? (
                  <span className="ml-1 text-slate-500">({stop.time})</span>
                ) : null}
                <div className="truncate text-slate-600">{stop.address || stop.location}</div>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}