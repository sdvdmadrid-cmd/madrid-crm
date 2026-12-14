"use client";

import { useEffect, useState } from "react";
import { formatArea } from "@/lib/cad-geometry";
import { assemblyProfileForGroup, assemblyProfileOf } from "@/lib/cad-hardscape-assembly";
import { UNIT_LABELS } from "./tools";
import styles from "./studio.module.css";

const FIELDS = [
  ["excavationDepthIn", "Excavación (in)", 0.5],
  ["baseDepthIn", "Base (in)", 0.5],
  ["sandDepthIn", "Arena (in)", 0.25],
  ["fieldWastePct", "Merma campo %", 1],
  ["borderWastePct", "Merma borde %", 1],
  ["cutsWastePct", "Cortes extra %", 1],
];

export default function QuantitiesTab({ geometry, totals, liveTakeoffs, assemblyLines, groupId, onApplyAssembly, unitSystem }) {
  const profile = groupId ? assemblyProfileForGroup(geometry, groupId) : assemblyProfileOf(geometry);
  const [form, setForm] = useState(profile);
  const signature = JSON.stringify(profile);
  useEffect(() => {
    setForm(profile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, groupId]);

  const surface = liveTakeoffs.filter((line) => !line.assembly && line.layer !== "house");
  const houseLines = liveTakeoffs.filter((line) => line.layer === "house");
  const empty = !totals.length && !assemblyLines.length && !houseLines.length;

  return (
    <div className={styles.tabBody} data-testid="cad-takeoff">
      {empty ? (
        <div className={styles.notice}>Aún no hay cantidades. Dibuja un patio, camino o área y aparecerán aquí en vivo.</div>
      ) : null}

      <div className={styles.section}>
        <div className={styles.sectionTitle}>Totales del plano</div>
        {totals.map((row) => (
          <div className={styles.stat} key={row.unit}>
            <span>Total {UNIT_LABELS[row.unit] || row.unit}</span>
            <strong data-testid={`cad-total-${row.unit}`}>{row.qty.toFixed(1)}</strong>
          </div>
        ))}
      </div>

      <div className={styles.section}>
        <div className={styles.sectionTitle}>Superficies y longitudes</div>
        {surface.map((line, index) => (
          <div className={styles.stat} key={`${line.label}-${index}`}>
            <span>{line.label}</span>
            <strong>
              {line.unit === "sq_ft" || line.unit === "m2"
                ? formatArea(line.unit === "m2" ? line.qty * 1_000_000 : line.qty * 144, unitSystem)
                : `${line.qty.toFixed(1)} ${UNIT_LABELS[line.unit] || line.unit}`}
            </strong>
          </div>
        ))}
        {!surface.length ? <p className={styles.hint}>—</p> : null}
      </div>

      <div className={styles.section} data-testid="cad-house-takeoff">
        <div className={styles.sectionTitle}>Exterior de la casa</div>
        {houseLines.map((line, index) => (
          <div className={styles.stat} key={`house-${line.label}-${index}`} data-testid={`cad-house-line-${line.houseKind}`}>
            <span>{line.label}</span>
            <strong>
              {line.unit === "sq_ft" ? `${Math.round(line.qty)} sq ft` : `${Number(line.qty).toFixed(line.unit === "sq" ? 2 : 0)} ${UNIT_LABELS[line.unit] || line.unit}`}
            </strong>
          </div>
        ))}
        {!houseLines.length ? <p className={styles.hint}>Siding, techo (squares), puertas y ventanas aparecen aquí cuando hay una casa.</p> : (
          <p className={styles.hint}>
            {houseLines.some((line) => line.service) ? "Estas cantidades se envían al estimado (solo cantidades)." : "Informativo: actívalo en Materiales para enviarlo al estimado."}
          </p>
        )}
      </div>

      <div className={styles.section}>
        <div className={styles.sectionTitle}>Ensamble (materiales de obra)</div>
        {assemblyLines.map((line, index) => (
          <div className={styles.stat} key={`asm-${line.layer}-${index}`} data-testid={`cad-assembly-${line.layer}`}>
            <span>{line.label}</span>
            <strong>
              {line.qty.toFixed(1)} {UNIT_LABELS[line.unit] || line.unit}
            </strong>
          </div>
        ))}
        {!assemblyLines.length ? <p className={styles.hint}>Se calcula con el espesor de excavación, base, arena y merma.</p> : null}
      </div>

      <form
        className={styles.section}
        data-testid="cad-assembly-form"
        onSubmit={(event) => {
          event.preventDefault();
          const patch = {};
          for (const [key] of FIELDS) patch[key] = Number(form[key]) || 0;
          patch.edgeRestraint = Boolean(form.edgeRestraint);
          patch.sandUnit = form.sandUnit;
          onApplyAssembly({ ...patch, hardscapeGroupId: groupId || undefined });
        }}
      >
        <div className={styles.sectionTitle}>Parámetros del ensamble {groupId ? "(este patio)" : "(todo el plano)"}</div>
        {FIELDS.map(([key, label, step]) => (
          <label className={styles.field} key={key}>
            <span>{label}</span>
            <input
              className={styles.input}
              type="number"
              min="0"
              step={step}
              value={form[key] ?? 0}
              data-testid={`cad-assembly-${key}`}
              onChange={(event) => setForm({ ...form, [key]: event.target.value })}
            />
          </label>
        ))}
        <label className={styles.field}>
          <span>Unidad arena</span>
          <select className={styles.select} value={form.sandUnit} onChange={(event) => setForm({ ...form, sandUnit: event.target.value })}>
            <option value="tons">toneladas</option>
            <option value="cy">yd³</option>
          </select>
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={Boolean(form.edgeRestraint)} onChange={(event) => setForm({ ...form, edgeRestraint: event.target.checked })} />
          Restricción de borde
        </label>
        <button type="submit" className={styles.btn} data-variant="primary" data-testid="cad-apply-assembly">
          Aplicar ensamble
        </button>
      </form>
    </div>
  );
}
