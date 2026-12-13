"use client";

import { useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { makeFakeAerialDataUrl } from "@/lib/cad-fake-earth";
import { Icon } from "./icons";
import styles from "./studio.module.css";

/**
 * Optional site import. Never blocks the canvas: failures stay inside this panel.
 */
export default function SiteImportPanel({
  site,
  reference,
  onLoad,
  onClearSite,
  onClearReference,
  onReferenceFile,
  onReferenceWidth,
  onClose,
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refFt, setRefFt] = useState(() => (reference?.widthIn ? Math.round(reference.widthIn / 12) : 40));

  const load = async (event) => {
    event.preventDefault();
    if (query.trim().length < 3) return;
    setBusy(true);
    setError("");
    try {
      const payload = await getJsonOrThrow(
        await apiFetch(`/api/cad/site?q=${encodeURIComponent(query.trim())}`, { timeoutMs: 25000 }),
        "No encontramos esa dirección",
      );
      const found = payload?.data;
      if (!found?.lat) throw new Error("No encontramos esa dirección");
      let imageUrl = "";
      try {
        const photo = await apiFetch(
          `/api/cad/site/photo?lat=${encodeURIComponent(found.lat)}&lng=${encodeURIComponent(found.lng)}`,
          { timeoutMs: 25000 },
        );
        const kind = String(photo.headers.get("content-type") || "");
        if (photo.ok && kind.startsWith("image/")) {
          const blob = await photo.blob();
          if (blob && blob.size >= 4000) imageUrl = URL.createObjectURL(blob);
        }
      } catch {
        imageUrl = "";
      }
      onLoad({ ...found, imageUrl: imageUrl || makeFakeAerialDataUrl(), fakeHouse: !imageUrl });
    } catch (err) {
      setError(err.message || "No se pudo importar el sitio. Puedes seguir dibujando en la rejilla.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.float} data-testid="cad-site-panel">
      <div className={styles.floatHead}>
        <span>Importar sitio</span>
        <button type="button" className={styles.iconBtn} aria-label="Cerrar" onClick={onClose}>
          ✕
        </button>
      </div>
      <p className={styles.hint}>
        Opcional. Pone una imagen aérea de referencia debajo de la rejilla; tu diseño no depende de ella.
      </p>
      <form onSubmit={load} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <input
          className={styles.input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Dirección: 1007 S Park Blvd, Streamwood IL"
          aria-label="Dirección del sitio"
          data-testid="cad-site-address"
        />
        <button type="submit" className={styles.btn} data-variant="primary" disabled={busy || query.trim().length < 3} data-testid="cad-load-site">
          <Icon name="globe" />
          {busy ? "Buscando…" : "Cargar imagen aérea"}
        </button>
      </form>
      {error ? (
        <div className={styles.notice} data-tone="bad" data-testid="cad-site-error">
          {error}
        </div>
      ) : null}
      {site ? (
        <div className={styles.notice} data-tone="ok">
          {site.address || "Sitio cargado"}
          {site.fakeHouse ? " · imagen aérea generada (sin proveedor satelital)" : ""}
          <div style={{ marginTop: 6 }}>
            <button type="button" className={styles.btn} data-variant="danger" onClick={onClearSite} data-testid="cad-clear-site">
              Quitar imagen del sitio
            </button>
          </div>
        </div>
      ) : null}

      <div className={styles.sectionTitle} style={{ marginTop: 4 }}>
        O sube un plano / foto
      </div>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Imagen de referencia"
        data-testid="cad-reference-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onReferenceFile(file);
          event.target.value = "";
        }}
      />
      {reference ? (
        <>
          <label className={styles.field}>
            <span>Ancho real (ft)</span>
            <input
              className={styles.input}
              type="number"
              min="1"
              step="0.5"
              value={refFt}
              data-testid="cad-reference-width"
              onChange={(event) => {
                setRefFt(event.target.value);
                const feet = Number(event.target.value);
                if (feet > 0) onReferenceWidth(feet * 12);
              }}
            />
          </label>
          <button type="button" className={styles.btn} data-variant="danger" onClick={onClearReference}>
            Quitar referencia
          </button>
        </>
      ) : null}
    </div>
  );
}
