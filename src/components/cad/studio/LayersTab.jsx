"use client";

import { Icon } from "./icons";
import { LAYER_LABELS } from "./tools";
import styles from "./studio.module.css";

export default function LayersTab({ geometry, activeLayerId, onActiveLayer, onToggleLayer }) {
  return (
    <div className={styles.tabBody} data-testid="cad-layers">
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Capas del plano</div>
        <p className={styles.hint}>La capa activa recibe lo que dibujes. El ojo oculta; el candado bloquea la edición.</p>
        {(geometry?.layers || []).map((layer) => (
          <div
            key={layer.id}
            className={styles.layerRow}
            data-active={layer.id === activeLayerId}
            data-testid={`cad-layer-${layer.id}`}
            onClick={() => onActiveLayer(layer.id)}
          >
            <span className={styles.swatch} style={{ background: layer.color }} />
            <span className={styles.layerName}>{LAYER_LABELS[layer.id] || layer.name}</span>
            <span className={styles.layerCount}>{layer.shapes?.length || 0}</span>
            <button
              type="button"
              className={styles.iconBtn}
              data-on={layer.visible !== false}
              aria-label={layer.visible !== false ? "Ocultar capa" : "Mostrar capa"}
              title={layer.visible !== false ? "Ocultar" : "Mostrar"}
              onClick={(event) => {
                event.stopPropagation();
                onToggleLayer(layer.id, "visible");
              }}
            >
              <Icon name={layer.visible !== false ? "eye" : "eyeOff"} />
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              data-on={!layer.locked}
              aria-label={layer.locked ? "Desbloquear capa" : "Bloquear capa"}
              title={layer.locked ? "Desbloquear" : "Bloquear"}
              onClick={(event) => {
                event.stopPropagation();
                onToggleLayer(layer.id, "locked");
              }}
            >
              <Icon name={layer.locked ? "lock" : "unlock"} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
