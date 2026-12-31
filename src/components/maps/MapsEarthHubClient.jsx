"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import PlacesAutocomplete from "@/components/PlacesAutocomplete";
import PremiumPageShell from "@/components/workspace/PremiumPageShell";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import styles from "@/app/maps/maps.module.css";
import { useTranslation } from "react-i18next";
import "@/i18n";

function mapsSearchUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function earthSearchUrl(address) {
  return `https://earth.google.com/web/search/${encodeURIComponent(address)}`;
}

function streetViewUrl(address) {
  return `https://www.google.com/maps?q=${encodeURIComponent(address)}&layer=c`;
}

function applyMapsAssistAction(action, helpers) {
  const type = String(action?.type || "").trim();
  const payload = action?.payload && typeof action.payload === "object" ? action.payload : {};
  if (type === "maps.setPhotoExpanded") {
    helpers.setPhotoExpanded(Boolean(payload.expanded));
    return true;
  }
  if (type === "maps.setVisualResult") {
    if (payload.resultImageDataUrl) {
      helpers.setResultPhoto(String(payload.resultImageDataUrl));
    }
    if (payload.prompt) helpers.setPrompt(String(payload.prompt));
    helpers.setPhotoExpanded(true);
    return true;
  }
  return false;
}

export default function MapsEarthHubClient() {
  const { t } = useTranslation();
  const fileRef = useRef(null);
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zip, setZip] = useState("");
  const [sourcePhoto, setSourcePhoto] = useState("");
  const [sourceLabel, setSourceLabel] = useState("");
  const [resultPhoto, setResultPhoto] = useState("");
  const [prompt, setPrompt] = useState("");
  const [photoExpanded, setPhotoExpanded] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const fullAddress = [address.trim(), city.trim(), [state.trim(), zip.trim()].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");

  const previewUrl = resultPhoto || sourcePhoto;

  const loadSitePhoto = useCallback(async () => {
    setError("");
    setBusy("photo");
    setResultPhoto("");
    try {
      const res = await apiFetch("/api/estimates/visual/site-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: fullAddress, width: 1280, height: 720 }),
      });
      const json = await getJsonOrThrow(res, "Could not load site photo.");
      setSourcePhoto(json.data.dataUrl);
      setSourceLabel(json.data.sourceLabel || "");
      setPhotoExpanded(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }, [fullAddress]);

  const enhance = useCallback(async () => {
    setError("");
    if (!sourcePhoto) {
      setError(t("mapsHub.needPhoto"));
      return;
    }
    const userPrompt = prompt.trim();
    if (!userPrompt) {
      setError(t("mapsHub.needPrompt"));
      return;
    }
    setBusy("enhance");
    try {
      const res = await apiFetch("/api/estimates/visual/enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceImageDataUrl: sourcePhoto,
          sourceLabel,
          prompt: userPrompt,
        }),
      });
      const json = await getJsonOrThrow(res, "Could not generate preview.");
      setResultPhoto(json.data.resultImageDataUrl || "");
      setPrompt(json.data.prompt || userPrompt);
      setPhotoExpanded(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }, [sourcePhoto, sourceLabel, prompt, t]);

  const onUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError(t("mapsHub.uploadTooBig"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSourcePhoto(String(reader.result || ""));
      setSourceLabel("upload");
      setResultPhoto("");
      setPhotoExpanded(true);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const snapshot = () => ({
      address: fullAddress,
      sourceImageDataUrl: sourcePhoto,
      resultImageDataUrl: resultPhoto,
      sitePhoto: sourcePhoto,
      prompt,
      photoExpanded,
      sourceLabel,
    });
    window.__fieldbaseMapsSnapshot = snapshot;

    const onAssist = (event) => {
      const actions = Array.isArray(event?.detail?.actions) ? event.detail.actions : [];
      const helpers = {
        setPhotoExpanded,
        setResultPhoto,
        setPrompt,
      };
      for (const action of actions) {
        applyMapsAssistAction(action, helpers);
      }
    };
    window.addEventListener("fieldbase:maps-assist", onAssist);
    return () => {
      delete window.__fieldbaseMapsSnapshot;
      window.removeEventListener("fieldbase:maps-assist", onAssist);
    };
  }, [fullAddress, sourcePhoto, resultPhoto, prompt, photoExpanded, sourceLabel]);

  return (
    <PremiumPageShell title={t("mapsHub.title")} subtitle={t("mapsHub.subtitle")}>
      <section className={styles.card} data-testid="maps-earth-hub">
        <h2 className={styles.cardTitle}>{t("mapsHub.addressTitle")}</h2>
        <PlacesAutocomplete
          id="maps-hub-address"
          value={address}
          onChange={setAddress}
          onSelect={(place) => {
            setAddress(place.street || "");
            if (place.city) setCity(place.city);
            if (place.state) setState(place.state);
            if (place.zip) setZip(place.zip);
          }}
          placeholder={t("mapsHub.addressPlaceholder")}
          inputClass={styles.input}
        />
        <div className={styles.grid}>
          <input
            className={styles.input}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder={t("mapsHub.city")}
          />
          <input
            className={styles.input}
            value={state}
            onChange={(e) => setState(e.target.value.toUpperCase().slice(0, 2))}
            placeholder={t("mapsHub.state")}
            maxLength={2}
          />
          <input
            className={styles.input}
            value={zip}
            onChange={(e) => setZip(e.target.value)}
            placeholder={t("mapsHub.zip")}
          />
        </div>

        <div className={styles.actions}>
          <a
            className={styles.btnPrimary}
            href={fullAddress ? mapsSearchUrl(fullAddress) : "#"}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!fullAddress}
            onClick={(e) => {
              if (!fullAddress) e.preventDefault();
            }}
          >
            {t("mapsHub.openMaps")}
          </a>
          <a
            className={styles.btnSecondary}
            href={fullAddress ? earthSearchUrl(fullAddress) : "#"}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!fullAddress}
            onClick={(e) => {
              if (!fullAddress) e.preventDefault();
            }}
          >
            {t("mapsHub.openEarth")}
          </a>
          <a
            className={styles.btnSecondary}
            href={fullAddress ? streetViewUrl(fullAddress) : "#"}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!fullAddress}
            onClick={(e) => {
              if (!fullAddress) e.preventDefault();
            }}
          >
            {t("mapsHub.openStreetView")}
          </a>
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={!fullAddress || Boolean(busy)}
            onClick={loadSitePhoto}
            data-testid="maps-hub-site-photo"
          >
            {busy === "photo" ? t("mapsHub.loadingPhoto") : t("mapsHub.loadSitePhoto")}
          </button>
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={Boolean(busy)}
            onClick={() => fileRef.current?.click()}
          >
            {t("mapsHub.uploadPhoto")}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={onUpload}
          />
        </div>

        {previewUrl ? (
          <div
            className={`${styles.previewFrame} ${photoExpanded ? styles.previewFrameExpanded : ""}`}
            data-testid="maps-hub-preview"
          >
            <div className={styles.previewToolbar}>
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() => setPhotoExpanded((v) => !v)}
              >
                {photoExpanded ? t("mapsHub.shrinkPhoto") : t("mapsHub.enlargePhoto")}
              </button>
              {resultPhoto ? (
                <button
                  type="button"
                  className={styles.btnGhost}
                  onClick={() => setResultPhoto("")}
                >
                  {t("mapsHub.showOriginal")}
                </button>
              ) : null}
            </div>
            <img src={previewUrl} alt="" className={styles.preview} />
            {resultPhoto ? (
              <p className={styles.previewCaption}>{t("mapsHub.aiPreviewLabel")}</p>
            ) : null}
          </div>
        ) : null}

        <div className={styles.visualBlock}>
          <h3 className={styles.visualTitle}>{t("mapsHub.aiTitle")}</h3>
          <p className={styles.hint}>{t("mapsHub.aiHint")}</p>
          <label className={styles.promptLabel}>
            {t("mapsHub.promptLabel")}
            <textarea
              className={styles.textarea}
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t("mapsHub.promptPlaceholder")}
              disabled={Boolean(busy)}
            />
          </label>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={!sourcePhoto || !prompt.trim() || Boolean(busy)}
            onClick={enhance}
            data-testid="maps-hub-enhance"
          >
            {busy === "enhance" ? t("mapsHub.generating") : t("mapsHub.generatePreview")}
          </button>
          <p className={styles.hint} style={{ marginTop: 8 }}>
            {t("mapsHub.aiRequiresConnect")}
          </p>
        </div>

        {error ? <p className={styles.error}>{error}</p> : null}
      </section>

      <div className={styles.linkGrid}>
        <Link href="/calendar" className={styles.linkCard}>
          <strong>{t("mapsHub.calendarTitle")}</strong>
          <span>{t("mapsHub.calendarDesc")}</span>
        </Link>
        <Link href="/estimates/new" className={styles.linkCard}>
          <strong>{t("mapsHub.estimateTitle")}</strong>
          <span>{t("mapsHub.estimateDesc")}</span>
        </Link>
        <Link href="/jobs" className={styles.linkCard}>
          <strong>{t("mapsHub.jobsTitle")}</strong>
          <span>{t("mapsHub.jobsDesc")}</span>
        </Link>
      </div>
    </PremiumPageShell>
  );
}