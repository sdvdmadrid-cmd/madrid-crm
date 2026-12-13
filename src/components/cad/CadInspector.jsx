"use client";

import { useEffect, useState } from "react";
import { formatArea, formatLength } from "@/lib/cad-geometry";
import {
  feetInchesToInches,
  inchesToFeetInches,
  inspectorSizeForShape,
  measureShape,
} from "@/lib/cad-edit";
import {
  assemblyProfileForGroup,
  assemblyProfileOf,
} from "@/lib/cad-hardscape-assembly";
import { hardscapeGroupIdOf } from "@/lib/cad-hardscape-design";
import {
  isDrainageShape,
  isPropertyShape,
  propertyAreaSqIn,
  setbacksForShape,
} from "@/lib/cad-site-constraints";
import styles from "./cad.module.css";

const LAYER_LABELS = {
  "layer-site": "Sitio",
  "layer-constraints": "Restricciones",
  "layer-hardscape": "Hardscape",
  "layer-plants": "Plantas",
  "layer-lighting": "Luces",
  "layer-walls": "Muros",
  "layer-dims": "Cotas",
};

export default function CadInspector({
  geometry,
  selected,
  drawings = [],
  activeId = "",
  activeLayerId,
  totals = [],
  onApplySize,
  onRotate,
  onNoteText,
  onApplySetbacks,
  onApplyDrainageGrade,
  onApplyAssembly,
  onDelete,
  onDuplicate,
  onToggleLayer,
  onActiveLayer,
  onOpenDrawing,
  onExportPdf,
  onExportDxf,
  onApplyEstimate,
  onReferenceFile,
  onReferenceWidth,
  exporting = false,
  applyingEstimate = false,
  setbackWarningCount = 0,
  assemblyLines = [],
  canApplyEstimate = false,
}) {
  const unitSystem = geometry?.unitSystem === "metric" ? "metric" : "imperial";
  const metrics = selected ? measureShape(selected) : null;
  const sizeInfo = selected ? inspectorSizeForShape(geometry, selected) : null;
  const [widthFt, setWidthFt] = useState(0);
  const [widthIn, setWidthIn] = useState(0);
  const [heightFt, setHeightFt] = useState(0);
  const [heightIn, setHeightIn] = useState(0);
  const [note, setNote] = useState("");
  const [refFt, setRefFt] = useState(40);
  const [setbackMode, setSetbackMode] = useState("uniform");
  const [uniformFt, setUniformFt] = useState(5);
  const [frontFt, setFrontFt] = useState(5);
  const [sideFt, setSideFt] = useState(5);
  const [rearFt, setRearFt] = useState(5);
  const [gradePercent, setGradePercent] = useState(2);
  const selectedGroupId = hardscapeGroupIdOf(selected);
  const assembly = selectedGroupId
    ? assemblyProfileForGroup(geometry, selectedGroupId)
    : assemblyProfileOf(geometry);
  const [excDepth, setExcDepth] = useState(assembly.excavationDepthIn);
  const [baseDepth, setBaseDepth] = useState(assembly.baseDepthIn);
  const [sandDepth, setSandDepth] = useState(assembly.sandDepthIn);
  const [fieldWaste, setFieldWaste] = useState(assembly.fieldWastePct);
  const [borderWaste, setBorderWaste] = useState(assembly.borderWastePct);
  const [cutsWaste, setCutsWaste] = useState(assembly.cutsWastePct);
  const [edgeRestraint, setEdgeRestraint] = useState(assembly.edgeRestraint);
  const [sandUnit, setSandUnit] = useState(assembly.sandUnit);

  useEffect(() => {
    const next = selectedGroupId
      ? assemblyProfileForGroup(geometry, selectedGroupId)
      : assemblyProfileOf(geometry);
    setExcDepth(next.excavationDepthIn);
    setBaseDepth(next.baseDepthIn);
    setSandDepth(next.sandDepthIn);
    setFieldWaste(next.fieldWastePct);
    setBorderWaste(next.borderWastePct);
    setCutsWaste(next.cutsWastePct);
    setEdgeRestraint(next.edgeRestraint);
    setSandUnit(next.sandUnit);
  }, [
    selectedGroupId,
    geometry?.meta?.assembly?.excavationDepthIn,
    geometry?.meta?.assembly?.baseDepthIn,
    geometry?.meta?.assembly?.sandDepthIn,
    geometry?.meta?.assembly?.fieldWastePct,
    geometry?.meta?.assembly?.borderWastePct,
    geometry?.meta?.assembly?.cutsWastePct,
    geometry?.meta?.assembly?.edgeRestraint,
    geometry?.meta?.assembly?.sandUnit,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.excavationDepthIn,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.baseDepthIn,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.sandDepthIn,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.fieldWastePct,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.borderWastePct,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.cutsWastePct,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.edgeRestraint,
    geometry?.meta?.assembliesByGroupId?.[selectedGroupId]?.sandUnit,
  ]);

  useEffect(() => {
    if (!selected || !sizeInfo) return;
    const width = sizeInfo.bordered
      ? Number(sizeInfo.widthIn || 0)
      : selected.type === "rect"
        ? Number(selected.width || 0)
        : sizeInfo.widthIn;
    const height = sizeInfo.bordered
      ? Number(sizeInfo.heightIn || 0)
      : selected.type === "rect"
        ? Number(selected.height || 0)
        : sizeInfo.heightIn;
    const w = inchesToFeetInches(width);
    const h = inchesToFeetInches(height);
    setWidthFt(w.feet);
    setWidthIn(w.inches);
    setHeightFt(h.feet);
    setHeightIn(h.inches);
    if (selected.type === "note") setNote(selected.text || "");
    if (isPropertyShape(selected)) {
      const sb = setbacksForShape(selected);
      setSetbackMode(sb.mode);
      setUniformFt(sb.uniformFt);
      setFrontFt(sb.frontFt);
      setSideFt(sb.sideFt);
      setRearFt(sb.rearFt);
    }
    if (isDrainageShape(selected)) {
      setGradePercent(Number(selected.gradePercent ?? 2));
    }
  }, [selected, sizeInfo?.widthIn, sizeInfo?.heightIn, sizeInfo?.bordered]);

  useEffect(() => {
    if (!geometry?.reference?.widthIn) return;
    setRefFt(Math.round((geometry.reference.widthIn / 12) * 100) / 100);
  }, [geometry?.reference?.widthIn]);

  const canSize = selected && (selected.type === "rect" || (selected.type === "poly" && selected.closed));
  const propertySelected = selected && isPropertyShape(selected);
  const drainageSelected = selected && isDrainageShape(selected);

  return (
    <aside className={styles.inspector} data-testid="cad-inspector">
      <div className={styles.kicker}>Plan</div>
      {setbackWarningCount > 0 ? (
        <p className={styles.hint} data-testid="cad-setback-warning" style={{ color: "#ef4444" }}>
          Aviso: {setbackWarningCount} hardscape cruza el retiro
        </p>
      ) : null}
      <select
        className={styles.search}
        value={activeId}
        aria-label="Planos guardados"
        data-testid="cad-drawing-select"
        onChange={(event) => {
          if (event.target.value) onOpenDrawing(event.target.value);
        }}
      >
        <option value="">Planos guardados</option>
        {drawings.map((drawing) => (
          <option key={drawing.id} value={drawing.id}>
            {drawing.title}
          </option>
        ))}
      </select>
      <div className={styles.chips}>
        {(geometry?.layers || []).map((layer) => (
          <button
            key={layer.id}
            type="button"
            className={styles.chip}
            data-active={layer.id === activeLayerId}
            data-testid={`cad-layer-${layer.id}`}
            onClick={(event) => {
              if (event.shiftKey) onToggleLayer(layer.id, "locked");
              else onActiveLayer(layer.id);
            }}
          >
            <span className={styles.swatch} style={{ background: layer.color }} />
            {LAYER_LABELS[layer.id] || layer.name}
            {layer.visible ? "" : " off"}
          </button>
        ))}
      </div>
      <div className={styles.wizardRow}>
        {(geometry?.layers || []).map((layer) => (
          <button
            key={`${layer.id}-vis`}
            className={styles.ghost}
            type="button"
            onClick={() => onToggleLayer(layer.id, "visible")}
          >
            {layer.visible ? "Ocultar" : "Ver"} {LAYER_LABELS[layer.id] || layer.name}
          </button>
        ))}
      </div>
      {totals.map((row) => (
        <div className={styles.takeoffRow} key={row.unit}>
          <span>Total {row.unit}</span>
          <strong data-testid={`cad-total-${row.unit}`}>{row.qty.toFixed(1)}</strong>
        </div>
      ))}
      <div className={styles.kicker}>Ensamble</div>
      <p className={styles.hint}>
        {selectedGroupId
          ? "Perfil de este patio (override). Si no hay override, usa el del plano."
          : "Excavación, base, arena, pavers y waste del plano. Selecciona un patio para override."}
      </p>
      {selectedGroupId ? (
        <p className={styles.hint} data-testid="cad-assembly-group-hint">
          Patio seleccionado — ensamble por grupo
        </p>
      ) : null}
      <form
        className={styles.sizeForm}
        data-testid="cad-assembly-form"
        onSubmit={(event) => {
          event.preventDefault();
          onApplyAssembly?.({
            excavationDepthIn: Number(excDepth) || 0,
            baseDepthIn: Number(baseDepth) || 0,
            sandDepthIn: Number(sandDepth) || 0,
            fieldWastePct: Number(fieldWaste) || 0,
            borderWastePct: Number(borderWaste) || 0,
            cutsWastePct: Number(cutsWaste) || 0,
            edgeRestraint: Boolean(edgeRestraint),
            sandUnit,
            hardscapeGroupId: selectedGroupId || undefined,
          });
        }}
      >
        <label>
          Excavación (in)
          <input
            aria-label="Profundidad excavación"
            data-testid="cad-assembly-excavation"
            type="number"
            min="0"
            step="0.5"
            value={excDepth}
            onChange={(event) => setExcDepth(event.target.value)}
          />
        </label>
        <label>
          Base (in)
          <input
            aria-label="Profundidad base"
            data-testid="cad-assembly-base"
            type="number"
            min="0"
            step="0.5"
            value={baseDepth}
            onChange={(event) => setBaseDepth(event.target.value)}
          />
        </label>
        <label>
          Arena (in)
          <input
            aria-label="Profundidad arena"
            data-testid="cad-assembly-sand"
            type="number"
            min="0"
            step="0.25"
            value={sandDepth}
            onChange={(event) => setSandDepth(event.target.value)}
          />
        </label>
        <label>
          Unidad arena
          <select
            aria-label="Unidad de arena"
            data-testid="cad-assembly-sand-unit"
            value={sandUnit}
            onChange={(event) => setSandUnit(event.target.value)}
          >
            <option value="tons">toneladas</option>
            <option value="cy">yd³</option>
          </select>
        </label>
        <label>
          Waste campo %
          <input
            aria-label="Waste campo"
            data-testid="cad-assembly-field-waste"
            type="number"
            min="0"
            step="1"
            value={fieldWaste}
            onChange={(event) => setFieldWaste(event.target.value)}
          />
        </label>
        <label>
          Waste borde %
          <input
            aria-label="Waste borde"
            data-testid="cad-assembly-border-waste"
            type="number"
            min="0"
            step="1"
            value={borderWaste}
            onChange={(event) => setBorderWaste(event.target.value)}
          />
        </label>
        <label>
          Cortes extra %
          <input
            aria-label="Cortes waste"
            data-testid="cad-assembly-cuts-waste"
            type="number"
            min="0"
            step="1"
            value={cutsWaste}
            onChange={(event) => setCutsWaste(event.target.value)}
          />
        </label>
        <label className={styles.hint}>
          <input
            type="checkbox"
            data-testid="cad-assembly-edge"
            checked={Boolean(edgeRestraint)}
            onChange={(event) => setEdgeRestraint(event.target.checked)}
          />{" "}
          Restricción de borde
        </label>
        <button className={styles.primary} type="submit" data-testid="cad-apply-assembly">
          Aplicar ensamble
        </button>
      </form>
      {assemblyLines.slice(0, 8).map((line, index) => (
        <div className={styles.takeoffRow} key={`asm-${line.layer}-${index}`} data-testid={`cad-assembly-${line.layer}`}>
          <span>{line.label}</span>
          <strong>
            {line.qty.toFixed(1)} {line.unit}
          </strong>
        </div>
      ))}
      {selected && metrics ? (
        <>
          <div className={styles.kicker}>Selección</div>
          <p className={styles.hint}>{selected.label || selected.type}</p>
          {sizeInfo?.bordered ? (
            <p className={styles.hint} data-testid="cad-bordered-hint">
              Patio con borde soldado — medidas exteriores ({sizeInfo.borderIn}&quot; borde)
            </p>
          ) : null}
          {selected.type !== "line" &&
          selected.type !== "note" &&
          selected.type !== "arc" &&
          !propertySelected &&
          !drainageSelected ? (
            <p className={styles.hint} data-testid="cad-live-area">
              Área {formatArea(sizeInfo?.bordered ? sizeInfo.areaSqIn : metrics.areaSqIn, unitSystem)}
            </p>
          ) : null}
          {selected.type === "line" || selected.type === "arc" || selected.type === "wall" || drainageSelected ? (
            <p className={styles.hint} data-testid="cad-live-length">
              {formatLength(metrics.lengthIn, unitSystem)}
            </p>
          ) : null}
          {propertySelected ? (
            <p className={styles.hint} data-testid="cad-property-area">
              Área del lote {formatArea(propertyAreaSqIn(selected), unitSystem)}
            </p>
          ) : null}
          {propertySelected ? (
            <form
              className={styles.sizeForm}
              data-testid="cad-setback-form"
              onSubmit={(event) => {
                event.preventDefault();
                onApplySetbacks?.({
                  mode: setbackMode,
                  uniformFt: Number(uniformFt) || 0,
                  frontFt: Number(frontFt) || 0,
                  sideFt: Number(sideFt) || 0,
                  rearFt: Number(rearFt) || 0,
                });
              }}
            >
              <div className={styles.kicker}>Retiros</div>
              <label>
                Modo
                <select
                  aria-label="Modo de retiros"
                  data-testid="cad-setback-mode"
                  value={setbackMode}
                  onChange={(event) => setSetbackMode(event.target.value)}
                >
                  <option value="uniform">Uniforme</option>
                  <option value="sides">Frente / laterales / fondo</option>
                </select>
              </label>
              {setbackMode === "uniform" ? (
                <label>
                  Retiro (ft)
                  <input
                    aria-label="Retiro uniforme pies"
                    data-testid="cad-setback-uniform"
                    type="number"
                    min="0"
                    step="0.5"
                    value={uniformFt}
                    onChange={(event) => setUniformFt(event.target.value)}
                  />
                </label>
              ) : (
                <>
                  <label>
                    Frente (ft)
                    <input
                      aria-label="Retiro frente pies"
                      data-testid="cad-setback-front"
                      type="number"
                      min="0"
                      step="0.5"
                      value={frontFt}
                      onChange={(event) => setFrontFt(event.target.value)}
                    />
                  </label>
                  <label>
                    Laterales (ft)
                    <input
                      aria-label="Retiro laterales pies"
                      data-testid="cad-setback-side"
                      type="number"
                      min="0"
                      step="0.5"
                      value={sideFt}
                      onChange={(event) => setSideFt(event.target.value)}
                    />
                  </label>
                  <label>
                    Fondo (ft)
                    <input
                      aria-label="Retiro fondo pies"
                      data-testid="cad-setback-rear"
                      type="number"
                      min="0"
                      step="0.5"
                      value={rearFt}
                      onChange={(event) => setRearFt(event.target.value)}
                    />
                  </label>
                </>
              )}
              <button className={styles.primary} type="submit" data-testid="cad-apply-setbacks">
                Aplicar retiros
              </button>
            </form>
          ) : null}
          {drainageSelected ? (
            <form
              className={styles.sizeForm}
              data-testid="cad-drainage-form"
              onSubmit={(event) => {
                event.preventDefault();
                onApplyDrainageGrade?.(Number(gradePercent));
              }}
            >
              <label>
                Pendiente %
                <input
                  aria-label="Pendiente de drenaje"
                  data-testid="cad-drainage-grade"
                  type="number"
                  step="0.1"
                  value={gradePercent}
                  onChange={(event) => setGradePercent(event.target.value)}
                />
              </label>
              <button className={styles.primary} type="submit" data-testid="cad-apply-drainage-grade">
                Aplicar pendiente
              </button>
            </form>
          ) : null}
          {canSize ? (
            <form
              className={styles.sizeForm}
              onSubmit={(event) => {
                event.preventDefault();
                onApplySize(feetInchesToInches(widthFt, widthIn), feetInchesToInches(heightFt, heightIn));
              }}
            >
              <label>
                Ancho
                <span>
                  <input aria-label="Ancho pies" data-testid="cad-width-ft" type="number" value={widthFt} onChange={(event) => setWidthFt(event.target.value)} />
                  ft
                  <input aria-label="Ancho pulgadas" data-testid="cad-width-in" type="number" value={widthIn} onChange={(event) => setWidthIn(event.target.value)} />
                  in
                </span>
              </label>
              <label>
                Alto
                <span>
                  <input aria-label="Alto pies" data-testid="cad-height-ft" type="number" value={heightFt} onChange={(event) => setHeightFt(event.target.value)} />
                  ft
                  <input aria-label="Alto pulgadas" data-testid="cad-height-in" type="number" value={heightIn} onChange={(event) => setHeightIn(event.target.value)} />
                  in
                </span>
              </label>
              <button className={styles.primary} type="submit" data-testid="cad-apply-size">
                Aplicar medida
              </button>
            </form>
          ) : null}
          {selected.type === "note" ? (
            <label className={styles.sizeForm}>
              Nota
              <input
                aria-label="Texto de la nota"
                data-testid="cad-note-text"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                onBlur={() => onNoteText(note)}
              />
            </label>
          ) : null}
          <div className={styles.wizardRow}>
            <button className={styles.ghost} type="button" onClick={() => onRotate(-15)}>
              −15°
            </button>
            <button className={styles.ghost} type="button" data-testid="cad-rotate" onClick={() => onRotate(90)}>
              Girar 90°
            </button>
            <button className={styles.ghost} type="button" onClick={onDuplicate}>
              Duplicar
            </button>
            <button className={styles.ghost} type="button" onClick={onDelete}>
              Borrar
            </button>
          </div>
        </>
      ) : (
        <p className={styles.hint}>Selecciona una forma para mover, girar o poner la medida exacta.</p>
      )}
      <div className={styles.kicker}>Referencia</div>
      <label className={styles.hint}>
        Imagen o plano
        <input
          data-testid="cad-reference-file"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onReferenceFile(file);
            event.target.value = "";
          }}
        />
      </label>
      {geometry?.reference ? (
        <label className={styles.sizeForm}>
          Ancho real de la referencia (ft)
          <input
            data-testid="cad-reference-width"
            type="number"
            min="1"
            step="0.1"
            value={refFt}
            onChange={(event) => {
              setRefFt(event.target.value);
              const feet = Number(event.target.value);
              if (feet > 0) onReferenceWidth(feet * 12);
            }}
          />
        </label>
      ) : null}
      <div className={styles.wizardRow}>
        <button className={styles.primary} type="button" data-testid="cad-export-pdf" onClick={onExportPdf} disabled={exporting}>
          {exporting ? "PDF…" : "PDF"}
        </button>
        <button className={styles.ghost} type="button" data-testid="cad-export-dxf" onClick={onExportDxf}>
          DXF
        </button>
      </div>
      <button
        className={styles.primary}
        type="button"
        data-testid="cad-apply-estimate"
        disabled={!canApplyEstimate || applyingEstimate}
        onClick={onApplyEstimate}
      >
        {applyingEstimate ? "Aplicando…" : "Aplicar takeoff al estimado"}
      </button>
      <p className={styles.hint}>
        Solo cantidades (cy, sq ft, lf). Sin geometría en el estimado. Guarda el plano primero.
      </p>
      <p className={styles.hint}>DXF: líneas y polilíneas. Sin bloques ni sombreados.</p>
    </aside>
  );
}
