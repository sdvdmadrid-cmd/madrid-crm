"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { apiFetch } from "@/lib/client-auth";
import PremiumPageShell from "@/components/workspace/PremiumPageShell";
import styles from "../settings.module.css";
import "@/i18n";

export default function SettingsAiConnectPage() {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    const res = await apiFetch("/api/settings/ai-connect");
    const payload = await res.json();
    if (!res.ok || !payload.success) {
      setError(payload.error || "Load failed");
      return;
    }
    setData(payload.data);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openOnPhone = data?.connectUrl
    ? () => {
        window.open(data.connectUrl, "_blank", "noopener,noreferrer");
      }
    : null;

  return (
    <PremiumPageShell title={t("settingsAi.title")} subtitle={t("settingsAi.subtitleSimple")}>
      <Link
        href="/settings"
        className={styles.cardCta}
        style={{ display: "inline-block", marginBottom: "1rem" }}
      >
        ← {t("settingsHub.title")}
      </Link>

      {!data?.connected ? (
        <div
          className={styles.cardDesc}
          style={{
            maxWidth: 520,
            margin: "0 auto 1rem",
            textAlign: "left",
            background: "linear-gradient(135deg, #eff6ff 0%, #ecfdf5 100%)",
            padding: "1rem 1.1rem",
            borderRadius: 12,
            border: "1px solid #bfdbfe",
          }}
        >
          <p style={{ fontWeight: 700, margin: "0 0 0.5rem", textAlign: "center" }}>
            {t("settingsAi.pitchTitle")}
          </p>
          <p style={{ margin: "0 0 0.65rem", lineHeight: 1.45, fontSize: "0.92rem" }}>
            {t("settingsAi.pitchHero")}
          </p>
          <ul style={{ margin: "0 0 0.5rem", paddingLeft: "1.2rem", lineHeight: 1.5 }}>
            <li>{t("settingsAi.pitch1")}</li>
            <li>{t("settingsAi.pitch2")}</li>
            <li>{t("settingsAi.pitch3")}</li>
          </ul>
          <p style={{ margin: 0, fontWeight: 600, fontSize: "0.9rem", textAlign: "center" }}>
            {t("settingsAi.pitchCta")}
          </p>
        </div>
      ) : null}

      <section
        className={`${styles.card} ${styles.card_violet}`}
        data-testid="settings-ai-connect"
        style={{ maxWidth: 420, margin: "0 auto", textAlign: "center" }}
      >
        {data?.connected ? (
          <>
            <p className={styles.cardDesc} style={{ color: "#15803d", fontWeight: 600 }}>
              {t("settingsAi.connected", {
                provider: data.provider || "openai",
                last4: data.keyLast4 || "****",
              })}
            </p>
            <p className={styles.cardDesc} style={{ fontSize: "0.88rem", lineHeight: 1.45 }}>
              {t("settingsAi.connectedVisualTip")}
            </p>
          </>
        ) : (
          <p className={styles.cardDesc}>{t("settingsAi.notConnected")}</p>
        )}

        {data?.qrDataUrl ? (
          <img
            src={data.qrDataUrl}
            alt=""
            width={240}
            height={240}
            style={{ borderRadius: 12, background: "#fff", padding: 12, margin: "0 auto" }}
          />
        ) : null}

        <ol className={styles.cardDesc} style={{ textAlign: "left", margin: "1rem auto", maxWidth: 320 }}>
          <li>{t("settingsAi.step1")}</li>
          <li>{t("settingsAi.step2")}</li>
          <li>{t("settingsAi.step3")}</li>
        </ol>

        {data?.connectUrl ? (
          <button type="button" className={styles.cardCta} onClick={openOnPhone}>
            {t("settingsAi.openOnPhone")}
          </button>
        ) : null}

        <p className={styles.cardDesc} style={{ fontSize: "0.85rem", marginTop: "1rem" }}>
          {t("settingsAi.companyCode")}:{" "}
          <strong data-testid="settings-ai-pairing-code">{data?.pairingCode || "…"}</strong>
        </p>

        {data?.connectUrl ? (
          <p
            className={styles.cardDesc}
            style={{ fontSize: "0.8rem", wordBreak: "break-all", opacity: 0.85 }}
          >
            {data.connectUrl}
          </p>
        ) : null}
      </section>

      {error ? <p style={{ color: "#b91c1c", textAlign: "center" }}>{error}</p> : null}
    </PremiumPageShell>
  );
}