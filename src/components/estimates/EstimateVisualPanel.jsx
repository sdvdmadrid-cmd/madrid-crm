"use client";

import { useRef, useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import styles from "@/app/estimates/new/estimates-new.module.css";

export default function EstimateVisualPanel({
  serviceAddress,
  value,
  onChange,
  disabled = false,
}) {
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
      const json = await getJsonOrThrow(res, "Could not load site photo.");
      onChange({
        ...(value || {}),
        sourceImageDataUrl: json.data.dataUrl,
        sourceLabel: json.data.sourceLabel,
        resultImageDataUrl: "",
        prompt,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setError(err.message || "Site photo failed");
    } finally {
      setBusy("");
    }
  };

  const enhance = async () => {
    setError("");
    const source = value?.sourceImageDataUrl;
    if (!source) {
      setError("Load a site photo or upload one first.");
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
      const json = await getJsonOrThrow(res, "Could not generate preview.");
      onChange(json.data);
      setPrompt(json.data.prompt || prompt);
    } catch (err) {
      setError(err.message || "AI preview failed");
    } finally {
      setBusy("");
    }
  };

  const onUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError("Photo must be under 4 MB.");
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
      <h2 className={styles.cardTitle}>Visual for the customer</h2>
      <p className={styles.hintText}>
        Street View or satellite → describe the change → AI mockup goes on the PDF and client link.
      </p>

      <div className={styles.visualActions}>
        <button
          type="button"
          className={styles.btnSecondary}
          disabled={disabled || !serviceAddress.trim() || Boolean(busy)}
          onClick={loadSitePhoto}
          data-testid="estimate-visual-site-photo"
        >
          {busy === "photo" ? "Loading…" : "Load site photo"}
        </button>
        <button
          type="button"
          className={styles.btnSecondary}
          disabled={disabled || Boolean(busy)}
          onClick={() => fileRef.current?.click()}
        >
          Upload photo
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
        What should we show the customer?
        <textarea
          className={styles.textarea}
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. Add a modern concrete patio and walkway in front"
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
        {busy === "enhance" ? "Generating…" : "Generate preview"}
      </button>

      {previewUrl ? (
        <div className={styles.visualPreviewWrap}>
          <img src={previewUrl} alt="Project preview" className={styles.visualPreview} />
        </div>
      ) : null}

      {error ? <p className={styles.errorText}>{error}</p> : null}
    </section>
  );
}