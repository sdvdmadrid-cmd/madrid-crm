"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import AiConnectGuide from "@/components/settings/AiConnectGuide";
import styles from "./connect-ai.module.css";
import "@/i18n";

function ConnectAiForm() {
  const searchParams = useSearchParams();
  const codeFromQr = useMemo(() => {
    const raw = String(searchParams.get("code") || "").trim().toUpperCase();
    return raw.replace(/^FB-?/, "").slice(0, 8);
  }, [searchParams]);

  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      if (!codeFromQr || codeFromQr.length < 6) {
        throw new Error("Escanea el QR desde FieldBase (Ajustes → Tu IA).");
      }
      const res = await fetch("/api/connect-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pairingCode: codeFromQr,
          provider: showAdvanced && baseUrl.trim() ? "openai_compatible" : "openai",
          apiKey,
          baseUrl: showAdvanced ? baseUrl.trim() : "",
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        throw new Error(payload.error || "No se pudo conectar");
      }
      setSuccess(
        "Listo. Diseño sobre fotos, estimados visuales y mockups usan tu clave — puedes cerrar esta página.",
      );
      setApiKey("");
    } catch (err) {
      setError(err.message || "Error al conectar");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.card} data-testid="connect-ai-page">
      <p className={styles.brand}>FieldBase</p>
      <h1 className={styles.title}>Activa tu IA en FieldBase</h1>
      <AiConnectGuide
        codeFromQr={codeFromQr}
        apiKey={apiKey}
        onApiKeyChange={setApiKey}
        busy={busy}
        onSubmit={submit}
        error={error}
        success={success}
        showAdvanced={showAdvanced}
        onToggleAdvanced={() => setShowAdvanced((v) => !v)}
        baseUrl={baseUrl}
        onBaseUrlChange={setBaseUrl}
      />
    </div>
  );
}

export default function ConnectAiPage() {
  return (
    <div className={styles.page}>
      <Suspense fallback={<div className={styles.card}>Cargando…</div>}>
        <ConnectAiForm />
      </Suspense>
    </div>
  );
}