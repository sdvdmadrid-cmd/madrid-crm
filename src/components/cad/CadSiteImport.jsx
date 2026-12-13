"use client";

import { useState } from "react";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import { makeFakeAerialDataUrl } from "@/lib/cad-fake-earth";
import styles from "./cad.module.css";

export default function CadSiteImport({ onLoad, onBlank, loadedAddress = "", variant = "rail" }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
      const site = payload?.data;
      if (!site?.lat) throw new Error("No encontramos esa dirección");
      let imageUrl = "";
      try {
        const photo = await apiFetch(
          `/api/cad/site/photo?lat=${encodeURIComponent(site.lat)}&lng=${encodeURIComponent(site.lng)}`,
          { timeoutMs: 25000 },
        );
        const kind = String(photo.headers.get("content-type") || "");
        if (photo.ok && kind.startsWith("image/")) {
          const blob = await photo.blob();
          if (blob && blob.size >= 4000) imageUrl = URL.createObjectURL(blob);
        }
      } catch {
        // Invented aerial still looks like a house from the sky.
      }
      const fakeHouse = !imageUrl;
      onLoad({
        ...site,
        imageUrl: imageUrl || makeFakeAerialDataUrl(),
        fakeHouse,
      });
    } catch (err) {
      setError(err.message || "No encontramos esa dirección");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={variant === "launch" ? styles.launchForm : styles.wizard} onSubmit={load} data-testid="cad-site-import">
      {variant === "launch" ? (
        <>
          <div className={styles.kicker}>FieldBase</div>
          <h2 className={styles.launchTitle}>¿Dónde está la casa?</h2>
          <p className={styles.hint}>
            Escribe la dirección. Sale la foto de satélite. Luego das 4 clics en el techo y ya está el plan.
          </p>
        </>
      ) : (
        <div className={styles.kicker}>Casa</div>
      )}
      <input
        className={styles.search}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="1007 S Park Blvd, Streamwood IL"
        data-testid="cad-site-address"
        autoFocus={variant === "launch"}
      />
      <button className={styles.primary} type="submit" disabled={busy} data-testid="cad-load-site">
        {busy ? "Buscando la casa…" : "Ver la casa"}
      </button>
      {onBlank ? (
        <button className={styles.ghost} type="button" data-testid="cad-blank-plan" onClick={onBlank}>
          Plano en blanco
        </button>
      ) : null}
      {loadedAddress ? <p className={styles.hint}>{loadedAddress}</p> : null}
      {error ? (
        <p className={styles.error} data-testid="cad-site-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
