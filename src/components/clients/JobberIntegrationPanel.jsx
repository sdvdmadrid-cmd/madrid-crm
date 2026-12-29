"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import ws from "@/styles/workspace-dark.module.css";
import pageStyles from "@/components/clients/clients-page.module.css";

function formatSummary(summary = {}) {
  return {
    clients: summary.clients || 0,
    jobs: summary.jobs || 0,
    quotes: summary.quotes || 0,
    invoices: summary.invoices || 0,
    properties: summary.properties || 0,
    notes: summary.notes || 0,
    visits: summary.visits || 0,
    requests: summary.requests || 0,
    products: summary.products || 0,
    errors: Array.isArray(summary.errors) ? summary.errors.length : 0,
  };
}

export default function JobberIntegrationPanel({ onSyncComplete }) {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const autoImportStarted = useRef(false);
  const pollRef = useRef(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await apiFetch("/api/integrations/jobber/status");
      const payload = await getJsonOrThrow(
        res,
        t("clients.jobber.errors.status"),
      );
      setStatus(payload.data || null);
      return payload.data || null;
    } catch (err) {
      setError(err.message || t("clients.jobber.errors.statusFallback"));
      return null;
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadStatus();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [loadStatus]);

  useEffect(() => {
    const flag = searchParams?.get("jobber");
    if (flag === "denied") {
      setError(t("clients.jobber.denied"));
    } else if (flag === "error") {
      setError(
        searchParams.get("message") || t("clients.jobber.errors.connectFallback"),
      );
    } else if (flag === "connected") {
      setMessage(t("clients.jobber.connectedToast"));
    }
  }, [searchParams, t]);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const startPolling = () => {
    stopPolling();
    pollRef.current = setInterval(() => {
      loadStatus();
    }, 1500);
  };

  const handleSync = useCallback(
    async ({ resume = false } = {}) => {
      setSyncing(true);
      setError("");
      setMessage(t("clients.jobber.importStarted"));
      startPolling();
      try {
        const res = await apiFetch("/api/integrations/jobber/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resume }),
        });
        const payload = await getJsonOrThrow(
          res,
          t("clients.jobber.errors.sync"),
        );
        const counts = formatSummary(payload.data || {});
        setMessage(
          t("clients.jobber.syncComplete", counts),
        );
        await loadStatus();
        onSyncComplete?.();
      } catch (err) {
        setError(err.message || t("clients.jobber.errors.syncFallback"));
      } finally {
        stopPolling();
        setSyncing(false);
      }
    },
    [loadStatus, onSyncComplete, t],
  );

  useEffect(() => {
    if (autoImportStarted.current) return;
    if (searchParams?.get("import") !== "1") return;
    if (!status?.connected) return;
    autoImportStarted.current = true;
    handleSync({ resume: false });
  }, [handleSync, searchParams, status?.connected]);

  const handleConnect = () => {
    window.location.href = "/api/integrations/jobber/connect";
  };

  const handleDisconnect = async () => {
    if (!window.confirm(t("clients.jobber.confirmDisconnect"))) return;
    setError("");
    try {
      const res = await apiFetch("/api/integrations/jobber/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      await getJsonOrThrow(res, t("clients.jobber.errors.disconnect"));
      setMessage(t("clients.jobber.disconnected"));
      await loadStatus();
    } catch (err) {
      setError(err.message || t("clients.jobber.errors.disconnectFallback"));
    }
  };

  const progress = status?.syncProgress;
  const progressLabel = progress?.stage
    ? t("clients.jobber.stage", {
        stage: progress.stage,
        defaultValue: `Importing ${progress.stage}…`,
      })
    : "";

  return (
    <section
      className={pageStyles.jobberPanel}
      data-testid="jobber-integration-panel"
      style={{
        marginTop: 16,
        marginBottom: 8,
        padding: "16px 18px",
        border: "1px solid var(--ws-border, #d8dde6)",
        borderRadius: 12,
        background: "var(--ws-surface, #fff)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          alignItems: "flex-start",
          justifyContent: "space-between",
        }}
      >
        <div style={{ flex: "1 1 240px" }}>
          <h2
            style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800 }}
            data-testid="jobber-panel-title"
          >
            {t("clients.jobber.title")}
          </h2>
          <p className="cf-muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
            {t("clients.jobber.description")}
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {loading ? (
            <span className="cf-muted" style={{ fontSize: 13 }}>
              {t("clients.jobber.loading")}
            </span>
          ) : null}

          {!loading && status?.connected ? (
            <>
              <button
                type="button"
                className={ws.btnPrimary}
                onClick={() => handleSync({ resume: false })}
                disabled={syncing}
                data-testid="jobber-sync-button"
              >
                {syncing
                  ? t("clients.jobber.syncing")
                  : t("clients.jobber.syncNow")}
              </button>
              {progress?.status === "running" ||
              (status.lastSyncSummary?.errors || []).length > 0 ? (
                <button
                  type="button"
                  className={ws.btnSecondary}
                  onClick={() => handleSync({ resume: true })}
                  disabled={syncing}
                  data-testid="jobber-resume-button"
                >
                  {t("clients.jobber.resume")}
                </button>
              ) : null}
              <button
                type="button"
                className={ws.btnSecondary}
                onClick={handleDisconnect}
                disabled={syncing}
                data-testid="jobber-disconnect-button"
              >
                {t("clients.jobber.disconnect")}
              </button>
            </>
          ) : null}

          {!loading && status && !status.connected ? (
            <button
              type="button"
              className={ws.btnPrimary}
              onClick={handleConnect}
              disabled={!status.configured}
              data-testid="jobber-connect-button"
            >
              {t("clients.jobber.connect")}
            </button>
          ) : null}
        </div>
      </div>

      {!loading && status?.connected ? (
        <p className="cf-muted" style={{ margin: "10px 0 0", fontSize: 13 }}>
          {t("clients.jobber.connectedAs", {
            name: status.accountName || t("clients.jobber.account"),
          })}
          {status.lastSyncAt
            ? ` · ${t("clients.jobber.lastSync", {
                date: new Date(status.lastSyncAt).toLocaleString(),
              })}`
            : ""}
          {status.mockMode ? ` · ${t("clients.jobber.mockMode")}` : ""}
        </p>
      ) : null}

      {!loading && status && !status.configured ? (
        <p className="cf-muted" style={{ marginTop: 10, fontSize: 13 }}>
          {t("clients.jobber.notConfigured")}
        </p>
      ) : null}

      {syncing || progress?.status === "running" ? (
        <p
          className="cf-muted"
          style={{ marginTop: 10, fontSize: 13 }}
          data-testid="jobber-sync-progress"
        >
          {progressLabel || t("clients.jobber.syncing")}
          {progress?.summary
            ? ` · ${t("clients.jobber.progressCounts", formatSummary(progress.summary))}`
            : ""}
        </p>
      ) : null}

      {message ? (
        <div
          className={ws.noticeSuccessBlock}
          style={{ marginTop: 12 }}
          data-testid="jobber-sync-message"
        >
          {message}
        </div>
      ) : null}
      {error ? (
        <div
          className={ws.noticeErrorBlock}
          style={{ marginTop: 12 }}
          data-testid="jobber-sync-error"
        >
          {error}
        </div>
      ) : null}
    </section>
  );
}
