"use client";

import styles from "@/app/connect-ai/connect-ai.module.css";

const OPENAI_KEYS_URL = "https://platform.openai.com/api-keys";

export default function AiConnectGuide({
  codeFromQr = "",
  apiKey = "",
  onApiKeyChange,
  busy = false,
  onSubmit,
  error = "",
  success = "",
  showAdvanced = false,
  onToggleAdvanced,
  baseUrl = "",
  onBaseUrlChange,
}) {
  const hasCode = Boolean(codeFromQr && codeFromQr.length >= 6);

  return (
    <>
      <p className={styles.lead}>
        {hasCode
          ? "Ya casi: en 2 pasos activas tu IA en FieldBase (asistente, estimados y web sin topes de la plataforma). Pagas OpenAI en tu cuenta — nosotros solo conectamos."
          : "Escanea el QR desde FieldBase (Ajustes → Conecta tu IA) o pide el enlace a quien administra la cuenta."}
      </p>

      {!hasCode ? (
        <p className={styles.err} style={{ marginTop: 0 }}>
          Este enlace necesita el código de tu empresa. Escanea el QR desde el panel de FieldBase.
        </p>
      ) : (
        <>
          <p className={styles.codeBadge}>Empresa: FB-{codeFromQr}</p>

          <div className={styles.steps}>
            <p className={styles.stepTitle}>Paso 1 — Crear tu clave (2 minutos)</p>
            <ol className={styles.stepList}>
              <li>Toca el botón azul y entra con tu cuenta de OpenAI (la misma familia que ChatGPT).</li>
              <li>Pulsa <strong>Create new secret key</strong> / Crear clave.</li>
              <li>Copia el texto que empieza con <strong>sk-</strong> (solo se muestra una vez).</li>
            </ol>
            <a
              className={styles.btnSecondary}
              href={OPENAI_KEYS_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir página de claves OpenAI
            </a>
          </div>

          <form onSubmit={onSubmit}>
            <label className={styles.field}>
              <span className={styles.label}>Paso 2 — Pegar la clave aquí</span>
              <input
                className={styles.input}
                type="password"
                value={apiKey}
                onChange={(e) => onApiKeyChange(e.target.value)}
                placeholder="sk-… (pega lo que copiaste)"
                autoComplete="off"
                data-testid="connect-ai-key"
                required
              />
            </label>
            <button type="submit" className={styles.btn} disabled={busy} data-testid="connect-ai-submit">
              {busy ? "Guardando…" : "Listo — conectar mi OpenAI"}
            </button>
          </form>

          <button type="button" className={styles.linkBtn} onClick={onToggleAdvanced}>
            {showAdvanced ? "Ocultar opciones avanzadas" : "¿Usas Groq u otro? (avanzado)"}
          </button>
          {showAdvanced ? (
            <label className={styles.field}>
              <span className={styles.label}>URL del proveedor (solo si no es OpenAI)</span>
              <input
                className={styles.input}
                value={baseUrl}
                onChange={(e) => onBaseUrlChange(e.target.value)}
                placeholder="https://api.groq.com/openai/v1"
              />
            </label>
          ) : null}
        </>
      )}

      {success ? <p className={styles.ok}>{success}</p> : null}
      {error ? <p className={styles.err}>{error}</p> : null}

      <p className={styles.hint}>
        Tu clave va cifrada y solo para tu empresa. No la compartas por mensaje con nadie que no sea
        de confianza.
      </p>
    </>
  );
}