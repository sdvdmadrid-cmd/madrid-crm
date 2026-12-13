"use client";

import { formatLength } from "@/lib/cad-geometry";
import { toolMeta } from "./tools";
import styles from "./studio.module.css";

function fmt(value, unitSystem) {
  if (unitSystem === "metric") return formatLength(Math.abs(value), unitSystem);
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(Number(value) || 0);
  const feet = Math.floor(abs / 12);
  const inches = abs - feet * 12;
  const rounded = Math.round(inches * 10) / 10;
  return `${sign}${feet}'-${rounded}"`;
}

export default function StatusBar({
  tool,
  cursor,
  snapKind,
  snaps,
  onSnaps,
  zoom,
  onZoom,
  onFit,
  unitSystem,
  onUnitSystem,
  message,
  viewMode,
}) {
  const meta = toolMeta(tool);
  return (
    <footer className={styles.status} data-testid="cad-statusbar">
      <span className={styles.statusCell} data-testid="cad-tool-hint">
        <b style={{ color: "var(--text)" }}>{meta.label}</b>
      </span>
      <span className={styles.statusCell + " " + styles.coords} data-testid="cad-coords">
        {viewMode === "iso"
          ? "Vista 3D · arrastra para orbitar"
          : cursor
            ? `X ${fmt(cursor.x, unitSystem)}   Y ${fmt(cursor.y, unitSystem)}`
            : "X —   Y —"}
      </span>
      <span className={styles.statusCell}>
        {[
          ["grid", "REJILLA", "Ajustar a la rejilla de 6 in"],
          ["object", "OBJETOS", "Ajustar a puntos, centros e intersecciones"],
        ].map(([key, label, title]) => (
          <button
            key={key}
            type="button"
            className={styles.snapBtn}
            data-on={snaps[key]}
            title={title}
            data-testid={`cad-snap-${key}`}
            onClick={() => onSnaps({ ...snaps, [key]: !snaps[key] })}
          >
            {label}
          </button>
        ))}
        {snapKind ? <span style={{ color: "var(--warn)" }}>{snapKind}</span> : null}
      </span>
      <span className={styles.statusMsg} data-testid="cad-status">
        {message}
      </span>
      <span className={styles.statusCell}>
        <button type="button" className={styles.iconBtn} aria-label="Alejar" onClick={() => onZoom(0.8)}>
          −
        </button>
        <span data-testid="cad-zoom" style={{ minWidth: 42, textAlign: "center" }}>
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" className={styles.iconBtn} aria-label="Acercar" onClick={() => onZoom(1.25)}>
          +
        </button>
        <button type="button" className={styles.snapBtn} data-testid="cad-fit" onClick={onFit} title="Encuadrar el diseño (F)">
          AJUSTAR
        </button>
      </span>
      <span className={styles.statusCell}>
        <button
          type="button"
          className={styles.snapBtn}
          data-on="true"
          title={onUnitSystem ? "Cambiar sistema de unidades" : "Las unidades se fijan al empezar a dibujar"}
          data-testid="cad-units"
          disabled={!onUnitSystem}
          style={!onUnitSystem ? { opacity: 1, cursor: "default" } : undefined}
          onClick={() => onUnitSystem?.(unitSystem === "metric" ? "imperial" : "metric")}
        >
          {unitSystem === "metric" ? "MÉTRICO" : "PIES / PULG"}
        </button>
      </span>
    </footer>
  );
}
