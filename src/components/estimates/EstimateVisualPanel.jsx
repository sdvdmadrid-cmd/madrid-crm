"use client";

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import styles from "@/app/estimates/new/estimates-new.module.css";
import "@/i18n";

export default function EstimateVisualPanel({
  serviceAddress,
  value,
  onChange,
  disabled = false,
  outdoorSiteVisual = true,
}) {
  const { t } = useTranslation();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState(value?.prompt || "");

  const previewUrl =
    value?.resultImageDataUrl || value?.sourceImageDataUrl || "";

  const loadSitePhoto = async () => {
    setError("");
    setBusy("photo");
    try {
      const res = await apiFetch("/api/estimates/visual/site-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: serviceAddress }),
      });
      const json = await getJsonOrThrow(res, t("estimateVisual.loadPhotoFailed"));
      onChange({
        ...(value || {}),
        sourceImageDataUrl: json.data.dataUrl,
        sourceLabel: json.data.sourceLabel,
        resultImageDataUrl: "",
        prompt,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setError(err.message || t("estimateVisual.sitePhotoFailed"));
    } finally {
      setBusy("");
    }
  };

  const enhance = async () => {
    setError("");
    const source = value?.sourceImageDataUrl;
    if (!source) {
      setError(t("estimateVisual.needPhoto"));
      return;
    }
    setBusy("enhance");
    try {
      const res = await apiFetch("/api/estimates/visual/enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceImageDataUrl: source,
          sourceLabel: value?.sourceLabel,
          prompt,
        }),
      });
      const json = await getJsonOrThrow(res, t("estimateVisual.generateFailed"));
      onChange(json.data);
      setPrompt(json.data.prompt || prompt);
    } catch (err) {
      setError(err.message || t("estimateVisual.previewFailed"));
    } finally {
      setBusy("");
    }
  };

  const onUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError(t("estimateVisual.photoTooLarge"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      onChange({
        ...(value || {}),
        sourceImageDataUrl: String(reader.result || ""),
        sourceLabel: "upload",
        resultImageDataUrl: "",
        prompt,
        createdAt: new Date().toISOString(),
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <section className={`${styles.card} ${styles.cardCompact}`} data-testid="estimate-visual-panel">
      <h2 className={styles.cardTitle}>
        {outdoorSiteVisual ? t("estimateVisual.title") : t("estimateVisual.indoorTitle")}
      </h2>
      <p className={styles.hintText}>
        {outdoorSiteVisual ? t("estimateVisual.hint") : t("estimateVisual.indoorHint")}
      </p>

      <div className={styles.visualActions}>
        {outdoorSiteVisual ? (
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={disabled || !serviceAddress.trim() || Boolean(busy)}
            onClick={loadSitePhoto}
            data-testid="estimate-visual-site-photo"
          >
            {busy === "photo" ? t("estimateVisual.loading") : t("estimateVisual.loadPhoto")}
          </button>
        ) : null}
        <button
          type="button"
          className={styles.btnSecondary}
          disabled={disabled || Boolean(busy)}
          onClick={() => fileRef.current?.click()}
        >
          {t("estimateVisual.uploadPhoto")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={onUpload}
        />
      </div>

      <label className={styles.field}>
        {t("estimateVisual.promptLabel")}
        <textarea
          className={styles.textarea}
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            outdoorSiteVisual
              ? t("estimateVisual.promptPlaceholder")
              : t("estimateVisual.indoorPromptPlaceholder")
          }
          disabled={disabled || Boolean(busy)}
        />
      </label>

      <button
        type="button"
        className={styles.btnPrimary}
        disabled={disabled || !value?.sourceImageDataUrl || !prompt.trim() || Boolean(busy)}
        onClick={enhance}
        data-testid="estimate-visual-enhance"
      >
        {busy === "enhance" ? t("estimateVisual.generating") : t("estimateVisual.generate")}
      </button>

      <p className={styles.hintText}>{t("estimateVisual.connectNote")}</p>

      {previewUrl ? (
        <div className={styles.visualPreviewWrap}>
          <img src={previewUrl} alt={t("estimateVisual.previewAlt")} className={styles.visualPreview} />
        </div>
      ) : null}

      {error ? <p className={styles.errorText}>{error}</p> : null}
    </section>
  );
}