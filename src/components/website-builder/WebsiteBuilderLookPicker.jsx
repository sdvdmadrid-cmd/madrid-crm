"use client";

import styles from "./website-builder.module.css";
import { listPublicVisualThemeOptions } from "@/lib/public-site-visual-themes";

export default function WebsiteBuilderLookPicker({ t, value, onChange, disabled }) {
  const options = listPublicVisualThemeOptions();
  const current = String(value || "slate-pro").trim() || "slate-pro";

  return (
    <div className={styles.lookPicker} data-testid="website-look-picker">
      <p className={styles.lookPickerHint}>{t.sectionSiteLookHint}</p>
      <div className={styles.lookPickerGrid}>
        {options.map((opt) => {
          const selected = opt.key === current;
          return (
            <button
              key={opt.key}
              type="button"
              disabled={disabled}
              className={`${styles.lookCard} ${selected ? styles.lookCardSelected : ""}`}
              onClick={() => onChange?.(opt.key)}
              aria-pressed={selected}
            >
              <div className={styles.lookSwatches} aria-hidden>
                {(opt.swatch || []).slice(0, 3).map((color, i) => (
                  <span
                    key={`${opt.key}-${i}`}
                    className={styles.lookSwatchChip}
                    style={{ background: color }}
                  />
                ))}
              </div>
              <span className={styles.lookCardTitle}>{opt.label}</span>
              <span className={styles.lookCardDesc}>{opt.description}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}