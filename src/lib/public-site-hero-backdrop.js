/**
 * Hero background for cinematic / dark layouts: pure black or full-bleed photo.
 */

export const HERO_BACKDROP_SOLID_BLACK = "solid-black";
export const HERO_BACKDROP_HERO_PHOTO = "hero-photo";

export const HERO_BACKDROP_OPTIONS = [
  {
    id: HERO_BACKDROP_SOLID_BLACK,
    labelEn: "Elegant black",
    labelEs: "Negro elegante",
    descriptionEn: "Minimal cinematic look — accent color only.",
    descriptionEs: "Look cinematográfico minimalista — solo tu color de acento.",
  },
  {
    id: HERO_BACKDROP_HERO_PHOTO,
    labelEn: "Hero photo background",
    labelEs: "Foto de fondo",
    descriptionEn: "Your first hero image fills the screen behind the headline.",
    descriptionEs: "La primera foto hero cubre la pantalla detrás del titular.",
  },
];

export function heroPhotoHasSrc(heroPhotos) {
  const first = Array.isArray(heroPhotos) ? heroPhotos[0] : null;
  const src = String(first?.src || "").trim();
  return src.startsWith("http") || src.startsWith("data:image/");
}

/**
 * @returns {'solid-black' | 'hero-photo'}
 */
export function resolveHeroBackdropMode(siteMeta, heroPhotos = []) {
  const choice = String(siteMeta?.heroBackdrop || "").trim();
  const hasPhoto = heroPhotoHasSrc(heroPhotos);
  if (choice === HERO_BACKDROP_SOLID_BLACK) return HERO_BACKDROP_SOLID_BLACK;
  if (choice === HERO_BACKDROP_HERO_PHOTO) {
    return hasPhoto ? HERO_BACKDROP_HERO_PHOTO : HERO_BACKDROP_SOLID_BLACK;
  }
  return hasPhoto ? HERO_BACKDROP_HERO_PHOTO : HERO_BACKDROP_SOLID_BLACK;
}