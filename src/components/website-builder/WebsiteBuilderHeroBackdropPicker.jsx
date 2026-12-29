"use client";

import styles from "./website-builder.module.css";
import {
  HERO_BACKDROP_HERO_PHOTO,
  HERO_BACKDROP_OPTIONS,
  HERO_BACKDROP_SOLID_BLACK,
  heroPhotoHasSrc,
} from "@/lib/public-site-hero-backdrop";
import { resolveHeroLayout } from "@/lib/public-site-visual-themes";

export default function WebsiteBuilderHeroBackdropPicker({
  t,
  locale = "en",
  visualTheme,
  value,
  heroPhotos,
  disabled,
  onChange,
}) {
  const layout = resolveHeroLayout(visualTheme);
  if (layout !== "cinematic") return null;

  const current = value || HERO_BACKDROP_SOLID_BLACK;
  const hasPhoto = heroPhotoHasSrc(heroPhotos);
  const isEs = locale === "es";

  return (
    <div className={styles.lookPicker} data-testid="website-hero-backdrop-picker">
      <p className={styles.lookPickerHint}>{t.heroBackdropHint}</p>
      <div className={styles.lookPickerGrid}>
        {HERO_BACKDROP_OPTIONS.map((opt) => {
          const selected = current === opt.id;
          const blocked =
            opt.id === HERO_BACKDROP_HERO_PHOTO && !hasPhoto && selected;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              className={`${styles.lookCard} ${selected ? styles.lookCardSelected : ""}`}
              onClick={() => onChange?.(opt.id)}
              aria-pressed={selected}
            >
              <div
                className={styles.heroBackdropPreview}
                data-variant={opt.id}
                aria-hidden
              />
              <span className={styles.lookCardTitle}>
                {isEs ? opt.labelEs : opt.labelEn}
              </span>
              <span className={styles.lookCardDesc}>
                {isEs ? opt.descriptionEs : opt.descriptionEn}
              </span>
              {opt.id === HERO_BACKDROP_HERO_PHOTO && !hasPhoto ? (
                <span className={styles.heroBackdropWarn}>{t.heroBackdropNeedPhoto}</span>
              ) : null}
              {blocked ? null : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}