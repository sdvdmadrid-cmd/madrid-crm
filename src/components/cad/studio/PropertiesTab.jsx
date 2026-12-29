"use client";

import { useEffect, useMemo, useState } from "react";
import { formatArea, formatLength, shapePoints } from "@/lib/cad-geometry";
import { feetInchesToInches, inchesToFeetInches, inspectorSizeForShape, measureShape } from "@/lib/cad-edit";
import { hardscapeGroupIdOf } from "@/lib/cad-hardscape-design";
import { isBuildingShape, listBuildings } from "@/lib/cad-building";
import { isBedShape, isDeckShape } from "@/lib/cad-outdoor";
import { AttachControls, BedInspector, BuildingInspector, DeckInspector, HouseBuilder } from "./HousePanel";
import { isDrainageShape, isPropertyShape, propertyAreaSqIn, setbacksForShape } from "@/lib/cad-site-constraints";
import { LAYER_LABELS } from "./tools";
import styles from "./studio.module.css";

const TYPE_LABELS = {
  rect: "Rectángulo",
  poly: "Polígono",
  line: "Línea",
  arc: "Arco",
  circle: "Círculo",
  wall: "Muro",
  dimension: "Cota",
  note: "Nota",
  block: "Objeto",
  drainage: "Drenaje",
  measure: "Medida",
};

function FtIn({ label, ft, inch, onFt, onIn, testId }) {
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <span className={styles.dimInputs}>
        <input className={`${styles.input} ${styles.inputSm}`} type="number" aria-label={`${label} pies`} data-testid={`${testId}-ft`} value={ft} onChange={(e) => onFt(e.target.value)} />
        ft
        <input className={`${styles.input} ${styles.inputSm}`} type="number" step="0.25" aria-label={`${label} pulgadas`} data-testid={`${testId}-in`} value={inch} onChange={(e) => onIn(e.target.value)} />
        in
      </span>
    </div>
  );
}

export default function PropertiesTab({
  geometry,
  selected,
  unitSystem,
  onApplySize,
  onRotate,
  onNoteText,
  onApplySetbacks,
  onApplyDrainageGrade,
  onDuplicate,
  onDelete,
  onApplyProduct,
  activeProductName,
  onVertex,
  onEdgeLength,
  onConnectWalk,
  onQuick,
  onNorth,
  setbackWarningCount,
  outdoor,
  selectedOpeningId = "",
}) {
  const metrics = selected ? measureShape(selected) : null;
  const sizeInfo = selected ? inspectorSizeForShape(geometry, selected) : null;
  const propertySelected = Boolean(selected && isPropertyShape(selected));
  const drainageSelected = Boolean(selected && isDrainageShape(selected));
  const canSize = Boolean(selected && (selected.type === "rect" || (selected.type === "poly" && selected.closed)));
  const groupId = hardscapeGroupIdOf(selected);
  const buildingSel = isBuildingShape(selected);
  const deckSel = isDeckShape(selected);
  const bedSel = isBedShape(selected);
  const hasBuildings = listBuildings(geometry).length > 0;

  const [w, setW] = useState({ ft: 0, inch: 0 });
  const [h, setH] = useState({ ft: 0, inch: 0 });
  const [note, setNote] = useState("");
  const [grade, setGrade] = useState(2);
  const [sbMode, setSbMode] = useState("uniform");
  const [sb, setSb] = useState({ uniform: 5, front: 5, side: 5, rear: 5 });

  useEffect(() => {
    if (!selected || !sizeInfo) return;
    const width = sizeInfo.bordered ? Number(sizeInfo.widthIn || 0) : selected.type === "rect" ? Number(selected.width || 0) : sizeInfo.widthIn;
    const height = sizeInfo.bordered ? Number(sizeInfo.heightIn || 0) : selected.type === "rect" ? Number(selected.height || 0) : sizeInfo.heightIn;
    const a = inchesToFeetInches(width);
    const b = inchesToFeetInches(height);
    setW({ ft: a.feet, inch: a.inches });
    setH({ ft: b.feet, inch: b.inches });
    if (selected.type === "note") setNote(selected.text || "");
    if (propertySelected) {
      const s = setbacksForShape(selected);
      setSbMode(s.mode);
      setSb({ uniform: s.uniformFt, front: s.frontFt, side: s.sideFt, rear: s.rearFt });
    }
    if (drainageSelected) setGrade(Number(selected.gradePercent ?? 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, sizeInfo?.widthIn, sizeInfo?.heightIn, sizeInfo?.bordered]);

  const points = useMemo(
    () => (selected?.type === "poly" && !propertySelected && !drainageSelected ? shapePoints(selected) : []),
    [selected, propertySelected, drainageSelected],
  );

  if (!selected) {
    return (
      <div className={styles.tabBody} data-testid="cad-props-empty">
        {outdoor ? <HouseBuilder onPlace={outdoor.placeHouse} hasBuilding={hasBuildings} /> : null}
        {outdoor && hasBuildings ? (
          <div className={styles.section} data-testid="cad-quick-outdoor">
            <div className={styles.sectionTitle}>Exterior sobre la casa</div>
            <div className={styles.row}>
              <button type="button" className={styles.btn} data-testid="cad-quick-deck" onClick={() => onQuick("add_deck", { widthFt: 16, depthFt: 12, side: "back", atDoor: true, heightIn: 24 })}>
                Deck 16×12
              </button>
              <button type="button" className={styles.btn} data-testid="cad-quick-bed" onClick={() => onQuick("add_bed", { widthFt: 20, depthFt: 6, side: "right" })}>
                Jardín 20×6
              </button>
            </div>
          </div>
        ) : null}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>Inserción rápida</div>
          <p className={styles.hint}>Nada seleccionado. Dibuja con la paleta izquierda o inserta un elemento ya dimensionado:</p>
          <div className={styles.row}>
            <button type="button" className={styles.btn} data-testid="cad-quick-patio" onClick={() => onQuick("patio_free", { widthFt: 24, depthFt: 24 })}>
              Patio 24×24 ft
            </button>
            <button type="button" className={styles.btn} data-testid="cad-quick-patio-small" onClick={() => onQuick("patio_free", { widthFt: 12, depthFt: 12 })}>
              Patio 12×12 ft
            </button>
          </div>
          <div className={styles.row}>
            <button type="button" className={styles.btn} data-testid="cad-walk" onClick={() => onQuick("walk", { lengthFt: 18, widthFt: 4 })}>
              Camino conectado
            </button>
            <button type="button" className={styles.btn} onClick={() => onQuick("fire_pit")}>
              Fire pit
            </button>
            <button type="button" className={styles.btn} onClick={() => onQuick("tree", { count: 3 })}>
              3 árboles
            </button>
          </div>
        </div>
        <div className={styles.section}>
          <div className={styles.sectionTitle}>Documento</div>
          <div className={styles.stat}>
            <span>Unidades</span>
            <strong>{unitSystem === "metric" ? "Métrico (mm / m)" : "Pies y pulgadas"}</strong>
          </div>
          <div className={styles.stat}>
            <span>Norte</span>
            <strong>{Number(geometry?.northDeg || 0)}°</strong>
          </div>
          <button type="button" className={styles.btn} onClick={onNorth}>
            Girar norte 90°
          </button>
          {setbackWarningCount > 0 ? (
            <div className={styles.notice} data-tone="bad" data-testid="cad-setback-warning">
              {setbackWarningCount} elemento(s) de hardscape cruzan el retiro.
            </div>
          ) : null}
        </div>
        <p className={styles.hint}>
          Atajos: V seleccionar · H mover · Q patio · K camino · P polígono · Ctrl+Z deshacer · Ctrl+S guardar · F encuadrar · Supr borrar.
        </p>
      </div>
    );
  }

  const type = buildingSel ? "Casa / edificio" : deckSel ? "Deck" : bedSel ? "Jardín" : TYPE_LABELS[selected.type] || selected.type;
  const hasArea = selected.type !== "line" && selected.type !== "note" && selected.type !== "arc" && selected.type !== "wall" && !propertySelected && !drainageSelected && selected.type !== "block";

  return (
    <div className={styles.tabBody} data-testid="cad-inspector">
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Selección</div>
        <div className={styles.stat}>
          <span>Elemento</span>
          <strong data-testid="cad-sel-label">{selected.label || type}</strong>
        </div>
        <div className={styles.stat}>
          <span>Tipo · capa</span>
          <strong>
            {type} · {LAYER_LABELS[selected.layerId] || selected.layerId || "—"}
          </strong>
        </div>
        {selected.productName ? (
          <div className={styles.stat}>
            <span>Producto</span>
            <strong style={{ textAlign: "right" }}>
              {selected.productName}
            </strong>
          </div>
        ) : null}
        {hasArea ? (
          <div className={styles.statBig}>
            <div className={styles.label}>{sizeInfo?.bordered ? "Área exterior (con borde)" : "Área"}</div>
            <div className={styles.value} data-testid="cad-live-area">
              {formatArea(sizeInfo?.bordered ? sizeInfo.areaSqIn : metrics.areaSqIn, unitSystem)}
            </div>
          </div>
        ) : null}
        {selected.type === "line" || selected.type === "arc" || selected.type === "wall" || drainageSelected ? (
          <div className={styles.statBig}>
            <div className={styles.label}>Longitud</div>
            <div className={styles.value} data-testid="cad-live-length">
              {formatLength(metrics.lengthIn, unitSystem)}
            </div>
          </div>
        ) : null}
        {propertySelected ? (
          <div className={styles.statBig}>
            <div className={styles.label}>Área del lote</div>
            <div className={styles.value} data-testid="cad-property-area">
              {formatArea(propertyAreaSqIn(selected), unitSystem)}
            </div>
          </div>
        ) : null}
        {hasArea && metrics?.lengthIn ? (
          <div className={styles.stat}>
            <span>Perímetro</span>
            <strong>{formatLength(metrics.lengthIn, unitSystem)}</strong>
          </div>
        ) : null}
      </div>

      {buildingSel && outdoor ? (
        <BuildingInspector building={selected} geometry={geometry} selectedOpeningId={selectedOpeningId} h={outdoor} unitSystem={unitSystem} />
      ) : null}
      {deckSel && outdoor ? <DeckInspector deck={selected} geometry={geometry} h={outdoor} unitSystem={unitSystem} /> : null}
      {bedSel && outdoor ? <BedInspector bed={selected} geometry={geometry} h={outdoor} unitSystem={unitSystem} /> : null}
      {!deckSel && !bedSel && !buildingSel && outdoor && (selected.attach || (groupId && hasBuildings)) ? (
        <div className={styles.section}>
          <AttachControls shape={selected} geometry={geometry} h={outdoor} attached={Boolean(selected.attach)} unitSystem={unitSystem} />
        </div>
      ) : null}

      {canSize ? (
        <form
          className={styles.section}
          onSubmit={(event) => {
            event.preventDefault();
            onApplySize(feetInchesToInches(w.ft, w.inch), feetInchesToInches(h.ft, h.inch));
          }}
        >
          <div className={styles.sectionTitle}>Medida exacta</div>
          {sizeInfo?.bordered ? (
            <p className={styles.hint} data-testid="cad-bordered-hint">
              Patio con borde soldado: medidas exteriores ({sizeInfo.borderIn}&quot; de borde).
            </p>
          ) : null}
          <FtIn label="Ancho" ft={w.ft} inch={w.inch} onFt={(v) => setW({ ...w, ft: v })} onIn={(v) => setW({ ...w, inch: v })} testId="cad-width" />
          <FtIn label="Alto" ft={h.ft} inch={h.inch} onFt={(v) => setH({ ...h, ft: v })} onIn={(v) => setH({ ...h, inch: v })} testId="cad-height" />
          <button type="submit" className={styles.btn} data-variant="primary" data-testid="cad-apply-size">
            Aplicar medida
          </button>
          {groupId ? (
            <button type="button" className={styles.btn} data-testid="cad-connect-walk" onClick={onConnectWalk}>
              + Camino conectado a este patio
            </button>
          ) : null}
        </form>
      ) : null}

      {points.length >= 3 ? (
        <div className={styles.section} data-testid="cad-vertex-editor">
          <div className={styles.sectionTitle}>Lados y vértices (ft)</div>
          <div className={styles.edgeTable}>
            <span className={styles.th}>Lado</span>
            <span className={styles.th}>Largo (ft)</span>
            <span className={styles.th}>Vértice X, Y</span>
            {points.map((point, index) => {
              const next = points[(index + 1) % points.length];
              const len = Math.hypot(next.x - point.x, next.y - point.y);
              return (
                <EdgeRow key={`${selected.id}-${index}`} count={points.length} index={index} point={point} lengthIn={len} onVertex={onVertex} onEdgeLength={onEdgeLength} unitSystem={unitSystem} />
              );
            })}
          </div>
          <p className={styles.hint}>Cambiar un largo mueve el vértice siguiente; el área se recalcula al instante.</p>
        </div>
      ) : null}

      {propertySelected ? (
        <form
          className={styles.section}
          data-testid="cad-setback-form"
          onSubmit={(event) => {
            event.preventDefault();
            onApplySetbacks({
              mode: sbMode,
              uniformFt: Number(sb.uniform) || 0,
              frontFt: Number(sb.front) || 0,
              sideFt: Number(sb.side) || 0,
              rearFt: Number(sb.rear) || 0,
            });
          }}
        >
          <div className={styles.sectionTitle}>Retiros</div>
          <label className={styles.field}>
            <span>Modo</span>
            <select className={styles.select} value={sbMode} onChange={(e) => setSbMode(e.target.value)} data-testid="cad-setback-mode">
              <option value="uniform">Uniforme</option>
              <option value="sides">Frente / laterales / fondo</option>
            </select>
          </label>
          {sbMode === "uniform" ? (
            <label className={styles.field}>
              <span>Retiro (ft)</span>
              <input className={styles.input} type="number" min="0" step="0.5" value={sb.uniform} data-testid="cad-setback-uniform" onChange={(e) => setSb({ ...sb, uniform: e.target.value })} />
            </label>
          ) : (
            <>
              {[
                ["front", "Frente (ft)"],
                ["side", "Laterales (ft)"],
                ["rear", "Fondo (ft)"],
              ].map(([key, label]) => (
                <label className={styles.field} key={key}>
                  <span>{label}</span>
                  <input className={styles.input} type="number" min="0" step="0.5" value={sb[key]} data-testid={`cad-setback-${key}`} onChange={(e) => setSb({ ...sb, [key]: e.target.value })} />
                </label>
              ))}
            </>
          )}
          <button type="submit" className={styles.btn} data-variant="primary" data-testid="cad-apply-setbacks">
            Aplicar retiros
          </button>
        </form>
      ) : null}

      {drainageSelected ? (
        <form
          className={styles.section}
          data-testid="cad-drainage-form"
          onSubmit={(event) => {
            event.preventDefault();
            onApplyDrainageGrade(Number(grade));
          }}
        >
          <div className={styles.sectionTitle}>Drenaje</div>
          <label className={styles.field}>
            <span>Pendiente %</span>
            <input className={styles.input} type="number" step="0.1" value={grade} data-testid="cad-drainage-grade" onChange={(e) => setGrade(e.target.value)} />
          </label>
          <button type="submit" className={styles.btn} data-variant="primary" data-testid="cad-apply-drainage-grade">
            Aplicar pendiente
          </button>
        </form>
      ) : null}

      {selected.type === "note" ? (
        <div className={styles.section}>
          <div className={styles.sectionTitle}>Texto de la nota</div>
          <input
            className={styles.input}
            value={note}
            aria-label="Texto de la nota"
            data-testid="cad-note-text"
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => onNoteText(note)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onNoteText(note);
            }}
          />
        </div>
      ) : null}

      <div className={styles.section}>
        <div className={styles.sectionTitle}>Acciones</div>
        <div className={styles.row}>
          <button type="button" className={styles.btn} onClick={() => onRotate(-15)}>
            −15°
          </button>
          <button type="button" className={styles.btn} data-testid="cad-rotate" onClick={() => onRotate(90)}>
            Girar 90°
          </button>
        </div>
        <div className={styles.row}>
          <button type="button" className={styles.btn} onClick={onDuplicate}>
            Duplicar
          </button>
          <button type="button" className={styles.btn} data-variant="danger" data-testid="cad-delete" onClick={onDelete}>
            Borrar
          </button>
        </div>
        {activeProductName ? (
          <button type="button" className={styles.btn} onClick={onApplyProduct} data-testid="cad-apply-product" title="Aplica el producto activo de Materiales a esta forma">
            Aplicar «{activeProductName}»
          </button>
        ) : null}
      </div>
    </div>
  );
}

function EdgeRow({ count, index, point, lengthIn, onVertex, onEdgeLength, unitSystem }) {
  const div = unitSystem === "metric" ? 1000 : 12;
  const round = (v) => Math.round(v * 100) / 100;
  const [x, setX] = useState(round(point.x / div));
  const [y, setY] = useState(round(point.y / div));
  const [len, setLen] = useState(round(lengthIn / div));
  useEffect(() => {
    setX(round(point.x / div));
    setY(round(point.y / div));
    setLen(round(lengthIn / div));
  }, [point.x, point.y, lengthIn, div]);
  const commitVertex = () => {
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isFinite(nx) && Number.isFinite(ny)) onVertex(index, { x: nx * div, y: ny * div });
  };
  const commitLen = () => {
    const value = Number(len);
    if (value > 0) onEdgeLength(index, value * div);
  };
  return (
    <>
      <span style={{ color: "var(--muted)" }}>{index + 1}→{((index + 1) % count) + 1}</span>
      <input className={styles.input} type="number" step="0.25" aria-label={`Largo del lado ${index + 1}`} data-testid={`cad-edge-${index}`} value={len} onChange={(e) => setLen(e.target.value)} onBlur={commitLen} onKeyDown={(e) => e.key === "Enter" && commitLen()} />
      <span style={{ display: "flex", gap: 3 }}>
        <input className={styles.input} type="number" step="0.25" aria-label={`Vértice ${index + 1} X`} data-testid={`cad-vx-${index}`} value={x} onChange={(e) => setX(e.target.value)} onBlur={commitVertex} onKeyDown={(e) => e.key === "Enter" && commitVertex()} />
        <input className={styles.input} type="number" step="0.25" aria-label={`Vértice ${index + 1} Y`} data-testid={`cad-vy-${index}`} value={y} onChange={(e) => setY(e.target.value)} onBlur={commitVertex} onKeyDown={(e) => e.key === "Enter" && commitVertex()} />
      </span>
    </>
  );
}
