"use client";
import { useStudioStore } from "@/lib/studio-v2/document/store";
import styles from "./studio-v2.module.css";

export default function StudioToolbar({ onSave, onOpenAddress }) {
  const drawingName = useStudioStore((s) => s.drawingName);
  const openedFromV1 = useStudioStore((s) => s.openedFromV1);
  const dirty = useStudioStore((s) => s.dirty);
  const saving = useStudioStore((s) => s.saving);
  const pastLen = useStudioStore((s) => s.past.length);
  const futureLen = useStudioStore((s) => s.future.length);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const view = useStudioStore((s) => s.view);
  const setView = useStudioStore((s) => s.setView);
  const googleConfigured = useStudioStore((s) => s.googleConfigured);

  return (
    <header className={styles.topbar}>
      <span className={styles.brand}>
        FieldBase Studio<span className={styles.badgeV2}>V2</span>
      </span>

      <button type="button" className={styles.btn} onClick={onOpenAddress} data-testid="btn-open-address">
        Dirección / Abrir
      </button>

      <span className={styles.muted} style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }} title={drawingName}>
        {drawingName}
        {dirty ? " *" : ""}
      </span>

      <div className={styles.sep} />

      <button type="button" className={styles.btn} onClick={undo} disabled={!pastLen} title="Deshacer (Ctrl+Z)" data-testid="btn-undo">
        ↶ Deshacer
      </button>
      <button type="button" className={styles.btn} onClick={redo} disabled={!futureLen} title="Rehacer (Ctrl+Y)" data-testid="btn-redo">
        ↷ Rehacer
      </button>

      <div className={styles.sep} />

      <select
        className={styles.select}
        value={view.timeOfDay}
        onChange={(e) => setView({ timeOfDay: e.target.value })}
        aria-label="Hora del día"
        data-testid="select-time"
      >
        <option value="morning">Mañana</option>
        <option value="midday">Mediodía</option>
        <option value="golden">Atardecer</option>
        <option value="night">Noche</option>
      </select>

      <select
        className={styles.select}
        value={view.quality === "presentation" || view.quality === "high" ? "presentation" : view.quality === "interactive" ? "interactive" : "auto"}
        onChange={(e) => setView({ quality: e.target.value })}
        aria-label="Modo de renderizado"
        data-testid="select-quality"
      >
        <option value="auto">Modo: Automático</option>
        <option value="interactive">Modo: Interactivo (rápido)</option>
        <option value="presentation">Modo: Presentación (alta)</option>
      </select>

      <button
        type="button"
        className={`${styles.btn} ${view.aerialOpacity > 0.05 ? styles.btnActive : ""}`}
        onClick={() => setView({ aerialOpacity: view.aerialOpacity > 0.05 ? 0.0 : 0.82 })}
        title="Mostrar u ocultar la imagen aérea calibrada como capa de referencia"
        data-testid="btn-toggle-aerial"
      >
        {view.aerialOpacity > 0.05 ? "Ocultar aérea" : "Ref. aérea"}
      </button>

      <button
        type="button"
        className={`${styles.btn} ${view.context3d ? styles.btnActive : ""}`}
        onClick={() => setView({ context3d: !view.context3d })}
        disabled={!googleConfigured && !view.context3d}
        title={googleConfigured ? "Mostrar Google Photorealistic 3D Tiles" : "Requiere Google Maps API"}
        data-testid="btn-context3d"
      >
        {view.context3d ? "Estudio" : "Contexto 3D"}
      </button>

      <button
        type="button"
        className={`${styles.btn} ${view.showHouse ? styles.btnActive : ""}`}
        onClick={() => setView({ showHouse: !view.showHouse })}
      >
        {view.showHouse ? "Casa 3D" : "Solo huella"}
      </button>

      <div style={{ flex: 1 }} />

      <a href="/cad" className={styles.btn} style={{ textDecoration: "none" }}>
        Volver a /cad
      </a>

      <button
        type="button"
        className={`${styles.btn} ${styles.btnPrimary}`}
        onClick={onSave}
        disabled={saving}
        data-testid="btn-save"
      >
        {saving ? "Guardando..." : openedFromV1 ? "Guardar copia V2" : "Guardar"}
      </button>
    </header>
  );
}
