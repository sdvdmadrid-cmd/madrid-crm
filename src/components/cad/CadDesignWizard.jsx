"use client";

import { useEffect, useMemo, useState } from "react";
import {
  PAVER_PATTERNS,
  borderProductOptions,
  createBorderedPatio,
  createFirePitRing,
  createHouseFootprint,
  createWalkway,
  fieldProductOptions,
} from "@/lib/cad-hardscape-design";
import styles from "./cad.module.css";

export default function CadDesignWizard({ products, onPlace, onPatioOffWall, canPatioOffWall }) {
  const fields = useMemo(() => fieldProductOptions(products), [products]);
  const borders = useMemo(() => borderProductOptions(products), [products]);
  const [kind, setKind] = useState("patio");
  const [open, setOpen] = useState(false);
  const [widthFt, setWidthFt] = useState(12);
  const [depthFt, setDepthFt] = useState(12);
  const [borderIn, setBorderIn] = useState(8);
  const [pattern, setPattern] = useState("herringbone");
  const [fieldId, setFieldId] = useState(fields[0]?.id || "");
  const [borderId, setBorderId] = useState(borders[0]?.id || "");

  useEffect(() => {
    if (fields[0] && !fields.some((item) => item.id === fieldId)) setFieldId(fields[0].id);
    if (borders[0] && !borders.some((item) => item.id === borderId)) setBorderId(borders[0].id);
  }, [fields, borders, fieldId, borderId]);

  const place = () => {
    if (kind === "house") {
      onPlace(
        createHouseFootprint({
          widthIn: Number(widthFt) * 12,
          heightIn: Number(depthFt) * 12,
        }),
      );
      return;
    }
    if (kind === "fire") {
      onPlace(createFirePitRing({ bandProductId: borderId || undefined }));
      return;
    }
    const common = {
      fieldProductId: fieldId,
      borderProductId: borderId,
      pattern,
      borderIn: Number(borderIn),
    };
    if (kind === "walk") {
      onPlace(
        createWalkway({
          ...common,
          lengthIn: Number(widthFt) * 12,
          widthIn: Number(depthFt) * 12,
        }),
      );
      return;
    }
    onPlace(
      createBorderedPatio({
        ...common,
        widthIn: Number(widthFt) * 12,
        heightIn: Number(depthFt) * 12,
      }),
    );
  };

  return (
    <div className={styles.wizard} data-testid="cad-design-wizard">
      <div className={styles.kicker}>Insert</div>
      <div className={styles.chips}>
        {canPatioOffWall ? (
          <button className={styles.primary} type="button" data-testid="cad-patio-off-wall" onClick={onPatioOffWall}>
            Patio off wall
          </button>
        ) : null}
        {[
          { id: "patio", label: "Patio" },
          { id: "walk", label: "Walk" },
          { id: "house", label: "House" },
          { id: "fire", label: "Fire pit" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={styles.chip}
            data-active={kind === item.id && open}
            onClick={() => {
              setKind(item.id);
              setOpen(true);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {open ? (
        <>
          {kind !== "fire" ? (
            <div className={styles.wizardRow}>
              <input className={styles.search} type="number" min="4" value={widthFt} onChange={(e) => setWidthFt(e.target.value)} aria-label="Width ft" />
              <input className={styles.search} type="number" min="3" value={depthFt} onChange={(e) => setDepthFt(e.target.value)} aria-label="Depth ft" />
            </div>
          ) : null}
          {kind === "house" ? (
            <button className={styles.primary} type="button" data-testid="cad-place-design" onClick={place}>
              Place house
            </button>
          ) : null}
          {kind !== "house" ? (
            <>
              <select className={styles.search} value={fieldId} onChange={(e) => setFieldId(e.target.value)} aria-label="Field product">
                {fields.map((item) => (
                  <option key={item.id} value={item.id}>
                    {(item.brand ? `${item.brand} ` : "") + (item.series || item.name)}
                    {item.colorName ? ` · ${item.colorName}` : ""}
                  </option>
                ))}
              </select>
              <select className={styles.search} value={borderId} onChange={(e) => setBorderId(e.target.value)} aria-label="Border product">
                {borders.map((item) => (
                  <option key={item.id} value={item.id}>
                    {(item.brand ? `${item.brand} ` : "") + (item.series || item.name)}
                    {item.colorName ? ` · ${item.colorName}` : ""}
                  </option>
                ))}
              </select>
              {kind !== "fire" ? (
                <div className={styles.wizardRow}>
                  <select className={styles.search} value={pattern} onChange={(e) => setPattern(e.target.value)} aria-label="Pattern">
                    {PAVER_PATTERNS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                  <input className={styles.search} type="number" min="4" value={borderIn} onChange={(e) => setBorderIn(e.target.value)} aria-label="Border inches" />
                </div>
              ) : null}
              <button className={styles.primary} type="button" data-testid="cad-place-design" onClick={place}>
                Place
              </button>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
