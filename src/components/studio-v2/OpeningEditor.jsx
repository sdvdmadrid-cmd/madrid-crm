"use client";
import { useStudioStore } from "@/lib/studio-v2/document/store";
import styles from "./studio-v2.module.css";

const WALL_LABELS = ["Muro trasero (0)", "Muro izquierdo (1)", "Muro frontal (2)", "Muro derecho (3)"];

export default function OpeningEditor({ building }) {
  const dispatch = useStudioStore((s) => s.dispatchCommand);
  const selection = useStudioStore((s) => s.selection);
  const setSelection = useStudioStore((s) => s.setSelection);
  const selectedOpeningId = selection?.kind === "opening" ? selection.id : null;
  const activeWall = selection?.wallIndex ?? 2;

  const selectedOp = building.openings.find((o) => o.id === selectedOpeningId) || null;

  function addOpening(kind) {
    dispatch({
      type: "ADD_OPENING",
      buildingId: building.id,
      opening: { kind, wallIndex: activeWall, offsetRatio: 0.5 },
    });
  }

  return (
    <div className={styles.card}>
      <div className={styles.cardTitle}>
        Aberturas ({building.openings.length})
        <span className={styles.pill}>{WALL_LABELS[activeWall] || `Muro ${activeWall}`}</span>
      </div>

      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button type="button" className={styles.btn} onClick={() => addOpening("window")} data-testid="btn-add-window">
          + Ventana
        </button>
        <button type="button" className={styles.btn} onClick={() => addOpening("door")}>
          + Puerta
        </button>
        <button type="button" className={styles.btn} onClick={() => addOpening("garage_door")}>
          + Cochera
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 140, overflowY: "auto" }}>
        {building.openings.map((op) => {
          const isSel = op.id === selectedOpeningId;
          const label = op.kind === "garage_door" ? "Puerta cochera" : op.kind === "door" ? "Puerta" : "Ventana";
          return (
            <div
              key={op.id}
              className={styles.listItem}
              style={{ borderColor: isSel ? "#3b82f6" : undefined, cursor: "pointer" }}
              onClick={() => setSelection({ kind: "opening", id: op.id, buildingId: building.id, wallIndex: op.wallIndex })}
            >
              <span>
                {label} · M{op.wallIndex} ({(op.widthM * 3.281).toFixed(1)}×{(op.heightM * 3.281).toFixed(1)} ft)
              </span>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDanger}`}
                style={{ padding: "2px 6px", fontSize: 10 }}
                onClick={(e) => {
                  e.stopPropagation();
                  dispatch({ type: "DELETE_OPENING", buildingId: building.id, openingId: op.id });
                  if (isSel) setSelection({ kind: "building", id: building.id });
                }}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      {selectedOp ? (
        <div style={{ borderTop: "1px solid #2b384a", paddingTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <div className={styles.label} style={{ color: "#93c5fd", fontWeight: 600 }}>
            Editando abertura seleccionada
          </div>
          <div className={styles.row}>
            <div className={styles.field}>
              <label className={styles.label}>Muro</label>
              <select
                className={styles.select}
                value={selectedOp.wallIndex}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_OPENING",
                    buildingId: building.id,
                    openingId: selectedOp.id,
                    patch: { wallIndex: Number(e.target.value) },
                  })
                }
              >
                {building.footprint.map((_, i) => (
                  <option key={i} value={i}>
                    {WALL_LABELS[i] || `Muro ${i}`}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Posición ({Math.round(selectedOp.offsetRatio * 100)}%)</label>
              <input
                type="range"
                min={0.1}
                max={0.9}
                step={0.02}
                value={selectedOp.offsetRatio}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_OPENING",
                    buildingId: building.id,
                    openingId: selectedOp.id,
                    patch: { offsetRatio: Number(e.target.value) },
                  })
                }
              />
            </div>
          </div>
          <div className={styles.row}>
            <div className={styles.field}>
              <label className={styles.label}>Ancho (m)</label>
              <input
                type="number"
                step={0.1}
                min={0.5}
                max={6.5}
                className={styles.input}
                value={Number(selectedOp.widthM.toFixed(2))}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_OPENING",
                    buildingId: building.id,
                    openingId: selectedOp.id,
                    patch: { widthM: Number(e.target.value) },
                  })
                }
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Alto (m)</label>
              <input
                type="number"
                step={0.1}
                min={0.5}
                max={3.2}
                className={styles.input}
                value={Number(selectedOp.heightM.toFixed(2))}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_OPENING",
                    buildingId: building.id,
                    openingId: selectedOp.id,
                    patch: { heightM: Number(e.target.value) },
                  })
                }
              />
            </div>
          </div>
          {selectedOp.kind === "window" ? (
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={Boolean(selectedOp.shutters)}
                onChange={(e) =>
                  dispatch({
                    type: "UPDATE_OPENING",
                    buildingId: building.id,
                    openingId: selectedOp.id,
                    patch: { shutters: e.target.checked },
                  })
                }
              />
              Postigos decorativos (shutters)
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
