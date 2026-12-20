"use client";
import { useEffect, useState } from "react";
import styles from "./studio-v2.module.css";

export default function AddressSearchModal({ open, onClose, onLoadAddress, onOpenDrawing }) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [drawings, setDrawings] = useState([]);

  useEffect(() => {
    if (!open) return;
    fetch("/api/cad/drawings", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((d) => {
        const list = d?.data?.drawings || d?.data || [];
        if (Array.isArray(list)) setDrawings(list.slice(0, 12));
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (query.trim().length < 4) return;
    setLoading(true);
    setErr("");
    try {
      await onLoadAddress(query.trim());
      setQuery("");
      onClose();
    } catch (error) {
      setErr(error?.message || "No se pudo cargar esa dirección.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()} data-testid="address-modal">
        <div className={styles.cardTitle} style={{ fontSize: 15 }}>
          Cargar propiedad o proyecto
          <button type="button" className={styles.btn} onClick={onClose}>
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label className={styles.label}>Nueva dirección (Google Geocoding / respaldo OSM)</label>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              className={styles.input}
              placeholder="Ej. 742 Evergreen Terrace, Naperville, IL"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="input-address"
              autoFocus
            />
            <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={loading} data-testid="btn-search-address">
              {loading ? "Buscando..." : "Cargar"}
            </button>
          </div>
          {err ? <div style={{ color: "#fca5a5", fontSize: 12 }}>{err}</div> : null}
          <div className={styles.muted}>
            Carga imagen aérea calibrada, huella pública (si existe) y Street View (si hay cobertura). Las dimensiones sin
            medición se marcan como Estimado.
          </div>
        </form>

        {drawings.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
            <div className={styles.label}>Proyectos guardados (planos v1 se abren como copia segura)</div>
            <div style={{ maxHeight: 200, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
              {drawings.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={styles.listItem}
                  style={{ cursor: "pointer", textAlign: "left", color: "#e6edf3" }}
                  onClick={async () => {
                    await onOpenDrawing(d.id);
                    onClose();
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {d.name || d.title || d.id.slice(0, 8)}
                  </span>
                  <span className={styles.pill}>Abrir</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
