/**
 * Public contractor site visual themes — distinct faces (palette + layout), not just accent color.
 */

export const PUBLIC_VISUAL_THEME_KEYS = [
  "cinematic-edge",
  "slate-pro",
  "forest-trust",
  "studio-light",
  "midnight-accent",
  "sand-warm",
  "coastal-breeze",
];

const BASE = {
  fontBody: "'Inter', system-ui, -apple-system, sans-serif",
  fontDisplay: "'Inter', system-ui, -apple-system, sans-serif",
  radius: "12px",
  radiusLg: "20px",
};

/** @type {Record<string, { key: string, label: string, description: string, swatch: string[], heroLayout: 'split'|'center'|'cinematic', tokens: Record<string,string>, waves: { a: [string,string], b: [string,string] } }>} */
export const PUBLIC_VISUAL_THEMES = {
  "cinematic-edge": {
    key: "cinematic-edge",
    label: "Cinematic Edge",
    description: "Full-bleed hero, black canvas, electric accent — sharp & modern.",
    swatch: ["#000000", "#0055ff", "#0a0a0a"],
    heroLayout: "cinematic",
    tokens: {
      ...BASE,
      fontDisplay: "'Segoe UI', 'Helvetica Neue', system-ui, sans-serif",
      radius: "2px",
      radiusLg: "4px",
      navBg: "rgba(0,0,0,0.92)",
      navText: "#f8fafc",
      navLink: "rgba(248,250,252,0.55)",
      navBorder: "rgba(255,255,255,0.06)",
      heroBg: "#000000",
      heroText: "#f8fafc",
      heroSub: "rgba(248,250,252,0.72)",
      heroBadgeBg: "rgba(0,85,255,0.15)",
      heroBadgeText: "#93c5fd",
      heroPillBg: "transparent",
      heroPillText: "rgba(248,250,252,0.5)",
      btnSecondaryBg: "rgba(255,255,255,0.08)",
      statBg: "#050505",
      statTileBg: "rgba(255,255,255,0.04)",
      statNum: "#f8fafc",
      statLabel: "rgba(248,250,252,0.45)",
      sectionHeading: "#0a0a0a",
      sectionMuted: "#64748b",
      aboutBg: "#f8fafc",
      aboutText: "#334155",
      testimonialBg: "#ffffff",
      cardBg: "#ffffff",
      ctaBg: "#000000",
      ctaText: "#f8fafc",
      ctaSub: "rgba(248,250,252,0.55)",
      footerBg: "#000000",
      bodyBg: "#ffffff",
      bodyText: "#0a0a0a",
    },
    waves: { a: ["#000000", "#ffffff"], b: ["#ffffff", "#f8fafc"] },
  },
  "slate-pro": {
    key: "slate-pro",
    label: "Slate Pro",
    description: "Dark hero, photo grid — classic contractor look.",
    swatch: ["#1e293b", "#3b82f6", "#eff6ff"],
    heroLayout: "split",
    tokens: {
      ...BASE,
      navBg: "#1e293b",
      navText: "#ffffff",
      navLink: "#94a3b8",
      navBorder: "rgba(255,255,255,0.1)",
      heroBg: "#1e293b",
      heroText: "#ffffff",
      heroSub: "#94a3b8",
      heroBadgeBg: "rgba(29,78,216,0.2)",
      heroBadgeText: "#93c5fd",
      heroPillBg: "rgba(29,78,216,0.15)",
      heroPillText: "#93c5fd",
      btnSecondaryBg: "rgba(255,255,255,0.1)",
      statBg: "#1e293b",
      statTileBg: "#1e3a5f",
      statNum: "#ffffff",
      statLabel: "#64748b",
      sectionHeading: "#1e293b",
      sectionMuted: "#6b7280",
      aboutBg: "#eff6ff",
      aboutText: "#334155",
      testimonialBg: "#eff6ff",
      cardBg: "#ffffff",
      ctaBg: "#1e293b",
      ctaText: "#ffffff",
      ctaSub: "#94a3b8",
      footerBg: "#0f172a",
      bodyBg: "#ffffff",
      bodyText: "#0f172a",
    },
    waves: { a: ["#1e293b", "#ffffff"], b: ["#ffffff", "#eff6ff"] },
  },
  "forest-trust": {
    key: "forest-trust",
    label: "Forest Trust",
    description: "Deep green hero, natural cream sections.",
    swatch: ["#14532d", "#22c55e", "#f0fdf4"],
    heroLayout: "split",
    tokens: {
      ...BASE,
      navBg: "#14532d",
      navText: "#f0fdf4",
      navLink: "#86efac",
      navBorder: "rgba(255,255,255,0.12)",
      heroBg: "linear-gradient(165deg, #14532d 0%, #052e16 100%)",
      heroText: "#f0fdf4",
      heroSub: "#bbf7d0",
      heroBadgeBg: "rgba(34,197,94,0.25)",
      heroBadgeText: "#dcfce7",
      heroPillBg: "rgba(255,255,255,0.12)",
      heroPillText: "#dcfce7",
      btnSecondaryBg: "rgba(255,255,255,0.14)",
      statBg: "#052e16",
      statTileBg: "rgba(255,255,255,0.08)",
      statNum: "#f0fdf4",
      statLabel: "#86efac",
      sectionHeading: "#14532d",
      sectionMuted: "#4b5563",
      aboutBg: "#f0fdf4",
      aboutText: "#166534",
      testimonialBg: "#ecfdf5",
      cardBg: "#ffffff",
      ctaBg: "#14532d",
      ctaText: "#f0fdf4",
      ctaSub: "#bbf7d0",
      footerBg: "#052e16",
      bodyBg: "#ffffff",
      bodyText: "#14532d",
    },
    waves: { a: ["#052e16", "#ffffff"], b: ["#ffffff", "#f0fdf4"] },
  },
  "studio-light": {
    key: "studio-light",
    label: "Clean Studio",
    description: "Bright white layout, centered hero, editorial type.",
    swatch: ["#ffffff", "#0f172a", "#f8fafc"],
    heroLayout: "center",
    tokens: {
      ...BASE,
      fontDisplay: "'Georgia', 'Times New Roman', serif",
      navBg: "#ffffff",
      navText: "#0f172a",
      navLink: "#64748b",
      navBorder: "rgba(15,23,42,0.08)",
      heroBg: "#f8fafc",
      heroText: "#0f172a",
      heroSub: "#475569",
      heroBadgeBg: "rgba(15,23,42,0.06)",
      heroBadgeText: "#334155",
      heroPillBg: "rgba(15,23,42,0.05)",
      heroPillText: "#475569",
      btnSecondaryBg: "#e2e8f0",
      statBg: "#f1f5f9",
      statTileBg: "#ffffff",
      statNum: "#0f172a",
      statLabel: "#64748b",
      sectionHeading: "#0f172a",
      sectionMuted: "#64748b",
      aboutBg: "#ffffff",
      aboutText: "#334155",
      testimonialBg: "#f8fafc",
      cardBg: "#ffffff",
      ctaBg: "#0f172a",
      ctaText: "#ffffff",
      ctaSub: "#94a3b8",
      footerBg: "#0f172a",
      bodyBg: "#ffffff",
      bodyText: "#0f172a",
      radius: "8px",
      radiusLg: "12px",
    },
    waves: { a: ["#f1f5f9", "#ffffff"], b: ["#ffffff", "#f8fafc"] },
  },
  "midnight-accent": {
    key: "midnight-accent",
    label: "Midnight",
    description: "Near-black hero, bold accent, high contrast.",
    swatch: ["#020617", "#f59e0b", "#1e293b"],
    heroLayout: "split",
    tokens: {
      ...BASE,
      navBg: "#020617",
      navText: "#f8fafc",
      navLink: "#94a3b8",
      navBorder: "rgba(255,255,255,0.08)",
      heroBg: "linear-gradient(180deg, #020617 0%, #0f172a 100%)",
      heroText: "#f8fafc",
      heroSub: "#cbd5e1",
      heroBadgeBg: "rgba(245,158,11,0.15)",
      heroBadgeText: "#fde68a",
      heroPillBg: "rgba(255,255,255,0.06)",
      heroPillText: "#e2e8f0",
      btnSecondaryBg: "rgba(255,255,255,0.08)",
      statBg: "#0f172a",
      statTileBg: "#1e293b",
      statNum: "#f8fafc",
      statLabel: "#94a3b8",
      sectionHeading: "#0f172a",
      sectionMuted: "#64748b",
      aboutBg: "#f1f5f9",
      aboutText: "#1e293b",
      testimonialBg: "#f8fafc",
      cardBg: "#ffffff",
      ctaBg: "#020617",
      ctaText: "#f8fafc",
      ctaSub: "#94a3b8",
      footerBg: "#020617",
      bodyBg: "#ffffff",
      bodyText: "#0f172a",
    },
    waves: { a: ["#0f172a", "#ffffff"], b: ["#ffffff", "#f1f5f9"] },
  },
  "sand-warm": {
    key: "sand-warm",
    label: "Warm Sand",
    description: "Stone & terracotta tones — approachable trades.",
    swatch: ["#78350f", "#ea580c", "#fff7ed"],
    heroLayout: "center",
    tokens: {
      ...BASE,
      navBg: "#fff7ed",
      navText: "#431407",
      navLink: "#9a3412",
      navBorder: "rgba(120,53,15,0.12)",
      heroBg: "linear-gradient(180deg, #ffedd5 0%, #fff7ed 55%, #ffffff 100%)",
      heroText: "#431407",
      heroSub: "#78350f",
      heroBadgeBg: "rgba(234,88,12,0.12)",
      heroBadgeText: "#9a3412",
      heroPillBg: "rgba(120,53,15,0.08)",
      heroPillText: "#78350f",
      btnSecondaryBg: "rgba(120,53,15,0.1)",
      statBg: "#fff7ed",
      statTileBg: "#ffffff",
      statNum: "#9a3412",
      statLabel: "#78350f",
      sectionHeading: "#431407",
      sectionMuted: "#78716c",
      aboutBg: "#fffbeb",
      aboutText: "#57534e",
      testimonialBg: "#fff7ed",
      cardBg: "#ffffff",
      ctaBg: "#431407",
      ctaText: "#fff7ed",
      ctaSub: "#fed7aa",
      footerBg: "#431407",
      bodyBg: "#ffffff",
      bodyText: "#431407",
    },
    waves: { a: ["#fff7ed", "#ffffff"], b: ["#ffffff", "#fffbeb"] },
  },
  "coastal-breeze": {
    key: "coastal-breeze",
    label: "Coastal",
    description: "Air, sky blues, soft sections — pools & exterior.",
    swatch: ["#0c4a6e", "#38bdf8", "#e0f2fe"],
    heroLayout: "split",
    tokens: {
      ...BASE,
      navBg: "#0c4a6e",
      navText: "#f0f9ff",
      navLink: "#7dd3fc",
      navBorder: "rgba(255,255,255,0.12)",
      heroBg: "linear-gradient(145deg, #0c4a6e 0%, #0369a1 50%, #0284c7 100%)",
      heroText: "#f0f9ff",
      heroSub: "#bae6fd",
      heroBadgeBg: "rgba(56,189,248,0.2)",
      heroBadgeText: "#e0f2fe",
      heroPillBg: "rgba(255,255,255,0.12)",
      heroPillText: "#e0f2fe",
      btnSecondaryBg: "rgba(255,255,255,0.15)",
      statBg: "#0369a1",
      statTileBg: "rgba(255,255,255,0.1)",
      statNum: "#f0f9ff",
      statLabel: "#7dd3fc",
      sectionHeading: "#0c4a6e",
      sectionMuted: "#64748b",
      aboutBg: "#e0f2fe",
      aboutText: "#0c4a6e",
      testimonialBg: "#f0f9ff",
      cardBg: "#ffffff",
      ctaBg: "#0c4a6e",
      ctaText: "#f0f9ff",
      ctaSub: "#bae6fd",
      footerBg: "#082f49",
      bodyBg: "#ffffff",
      bodyText: "#0f172a",
    },
    waves: { a: ["#0369a1", "#ffffff"], b: ["#ffffff", "#e0f2fe"] },
  },
};

export function resolvePublicVisualTheme(key) {
  const normalized = String(key || "").trim();
  if (normalized && PUBLIC_VISUAL_THEMES[normalized]) {
    return PUBLIC_VISUAL_THEMES[normalized];
  }
  return PUBLIC_VISUAL_THEMES["slate-pro"];
}

export function listPublicVisualThemeOptions() {
  return PUBLIC_VISUAL_THEME_KEYS.map((key) => {
    const t = PUBLIC_VISUAL_THEMES[key];
    return {
      key: t.key,
      label: t.label,
      description: t.description,
      swatch: t.swatch,
      heroLayout: t.heroLayout,
    };
  });
}

const INDUSTRY_THEME_SUGGESTIONS = {
  roofing: "cinematic-edge",
  landscaping_hardscaping: "forest-trust",
  plumbing: "coastal-breeze",
  hvac: "coastal-breeze",
  electrical: "midnight-accent",
  painting: "studio-light",
  cleaning: "studio-light",
  pool: "coastal-breeze",
  concrete: "sand-warm",
  remodeling: "sand-warm",
  general: "slate-pro",
};

export function suggestVisualThemeForIndustry(industryKey) {
  const key = String(industryKey || "").trim();
  return INDUSTRY_THEME_SUGGESTIONS[key] || "slate-pro";
}

/**
 * Inline style object for React (public page + builder preview).
 */
export function buildPublicVisualThemeStyle(themeKey, accentColor) {
  const theme = resolvePublicVisualTheme(themeKey);
  const accent = String(accentColor || "#1d4ed8").trim() || "#1d4ed8";
  const t = theme.tokens;
  return {
    "--theme": accent,
    "--ps-nav-bg": t.navBg,
    "--ps-nav-text": t.navText,
    "--ps-nav-link": t.navLink,
    "--ps-nav-border": t.navBorder,
    "--ps-hero-bg": t.heroBg,
    "--ps-hero-text": t.heroText,
    "--ps-hero-sub": t.heroSub,
    "--ps-hero-badge-bg": t.heroBadgeBg,
    "--ps-hero-badge-text": t.heroBadgeText,
    "--ps-hero-pill-bg": t.heroPillBg,
    "--ps-hero-pill-text": t.heroPillText,
    "--ps-btn-secondary-bg": t.btnSecondaryBg,
    "--ps-stat-bg": t.statBg,
    "--ps-stat-tile-bg": t.statTileBg,
    "--ps-stat-num": t.statNum,
    "--ps-stat-label": t.statLabel,
    "--ps-section-heading": t.sectionHeading,
    "--ps-section-muted": t.sectionMuted,
    "--ps-about-bg": t.aboutBg,
    "--ps-about-text": t.aboutText,
    "--ps-testimonial-bg": t.testimonialBg,
    "--ps-card-bg": t.cardBg,
    "--ps-cta-bg": t.ctaBg,
    "--ps-cta-text": t.ctaText,
    "--ps-cta-sub": t.ctaSub,
    "--ps-footer-bg": t.footerBg,
    "--ps-body-bg": t.bodyBg,
    "--ps-body-text": t.bodyText,
    "--ps-radius": t.radius,
    "--ps-radius-lg": t.radiusLg,
    "--ps-font-body": t.fontBody,
    "--ps-font-display": t.fontDisplay,
  };
}

export function resolveHeroLayout(themeKey, override) {
  const layout = String(override || "").trim();
  if (layout === "center" || layout === "split" || layout === "cinematic") {
    return layout;
  }
  return resolvePublicVisualTheme(themeKey).heroLayout;
}

/** Suggested accent when adopting a visual theme (user can override). */
export function suggestAccentForVisualTheme(themeKey) {
  const key = String(themeKey || "").trim();
  if (key === "cinematic-edge") return "#0055ff";
  if (key === "forest-trust") return "#22c55e";
  if (key === "sand-warm") return "#ea580c";
  if (key === "coastal-breeze") return "#0ea5e9";
  return null;
}

/** Structural CSS for public pages (uses --ps-* tokens). */
export const PUBLIC_SITE_STRUCTURAL_CSS = `
  .ps-site-shell { min-height: 100%; background: var(--ps-body-bg); color: var(--ps-body-text); font-family: var(--ps-font-body); }
  .ps-site-shell .s-nav { background: var(--ps-nav-bg); border-bottom: 1px solid var(--ps-nav-border); }
  .ps-site-shell .s-logo { color: var(--ps-nav-text); }
  .ps-site-shell .s-nav-links a { color: var(--ps-nav-link); }
  .ps-site-shell .s-nav-links a:hover { color: var(--ps-nav-text); }
  .ps-site-shell .s-hero { background: var(--ps-hero-bg); color: var(--ps-hero-text); }
  .ps-site-shell .s-hero-badge { background: var(--ps-hero-badge-bg); color: var(--ps-hero-badge-text); }
  .ps-site-shell .s-hero-sub { color: var(--ps-hero-sub); }
  .ps-site-shell .s-hero-pill { background: var(--ps-hero-pill-bg); color: var(--ps-hero-pill-text); }
  .ps-site-shell .s-btn-secondary { background: var(--ps-btn-secondary-bg); color: var(--ps-hero-text); }
  .ps-site-shell .s-stats { background: var(--ps-stat-bg); }
  .ps-site-shell .s-stat-tile { background: var(--ps-stat-tile-bg); border-radius: var(--ps-radius); }
  .ps-site-shell .s-stat-num { color: var(--ps-stat-num); }
  .ps-site-shell .s-stat-label { color: var(--ps-stat-label); }
  .ps-site-shell .s-section-eyebrow { color: var(--ps-section-heading); font-family: var(--ps-font-display); }
  .ps-site-shell .s-section-sub { color: var(--ps-section-muted); }
  .ps-site-shell .s-about { background: var(--ps-about-bg); }
  .ps-site-shell .s-about-inner p { color: var(--ps-about-text); }
  .ps-site-shell .s-testimonials { background: var(--ps-testimonial-bg); }
  .ps-site-shell .s-test-card { background: var(--ps-card-bg); border-radius: var(--ps-radius-lg); }
  .ps-site-shell .s-cta { background: var(--ps-cta-bg); }
  .ps-site-shell .s-cta h2 { color: var(--ps-cta-text); font-family: var(--ps-font-display); }
  .ps-site-shell .s-cta-sub { color: var(--ps-cta-sub); }
  .ps-site-shell .s-cta-phone { color: var(--ps-cta-text); }
  .ps-site-shell .s-footer { background: var(--ps-footer-bg); }
  .ps-site-shell[data-hero-layout="center"] .s-hero-inner { flex-direction: column; align-items: center; text-align: center; }
  .ps-site-shell[data-hero-layout="center"] .s-hero-sub { margin-left: auto; margin-right: auto; }
  .ps-site-shell[data-hero-layout="center"] .s-hero-btns { justify-content: center; }
  .ps-site-shell[data-hero-layout="center"] .s-hero-proof { justify-content: center; }
  .ps-site-shell[data-hero-layout="center"] .s-hero-right { max-width: 960px; width: 100%; }

  [data-preview-root] { font-family: var(--ps-font-body); }
  [data-preview-root] .preview-nav {
    background: var(--ps-nav-bg) !important;
    border-bottom-color: var(--ps-nav-border) !important;
    color: var(--ps-nav-text);
  }
  [data-preview-root] .preview-nav-links span,
  [data-preview-root] .preview-nav-links button { color: var(--ps-nav-link) !important; }
  [data-preview-root] .preview-hero,
  [data-preview-root] .preview-hero-wrap {
    background: var(--ps-hero-bg) !important;
    color: var(--ps-hero-text);
  }
  [data-preview-root] .preview-hero h1 {
    color: var(--ps-hero-text);
    font-family: var(--ps-font-display);
  }
  [data-preview-root] .preview-hero-sub { color: var(--ps-hero-sub) !important; }
  [data-preview-root] .preview-trust-pill {
    background: var(--ps-hero-badge-bg);
    color: var(--ps-hero-badge-text);
  }
  [data-preview-root] .preview-btn-secondary {
    background: var(--ps-btn-secondary-bg) !important;
    color: var(--ps-hero-text) !important;
  }
  [data-preview-root][data-hero-layout="center"] .preview-hero-inner,
  [data-preview-root][data-hero-layout="center"] .previewHeroStack {
    align-items: center;
    text-align: center;
  }

  /* ── Cinematic full-bleed hero (public + preview) ── */
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero {
    position: relative;
    min-height: min(88vh, 820px);
    padding: 0;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 1;
    pointer-events: none;
    background: linear-gradient(
      180deg,
      rgba(0, 0, 0, 0.35) 0%,
      rgba(0, 0, 0, 0.72) 55%,
      rgba(0, 0, 0, 0.95) 100%
    );
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-inner {
    position: relative;
    z-index: 2;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: clamp(100px, 14vh, 160px) 24px 72px;
    max-width: 920px;
    margin: 0 auto;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-left {
    padding-bottom: 0;
    max-width: 100%;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero h1 {
    font-weight: 300;
    letter-spacing: 0.06em;
    line-height: 1.08;
    text-wrap: balance;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-sub {
    max-width: 560px;
    margin-left: auto;
    margin-right: auto;
    font-weight: 400;
    letter-spacing: 0.02em;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-btns {
    justify-content: center;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-btn-primary {
    text-transform: uppercase;
    letter-spacing: 0.14em;
    font-size: 11px;
    font-weight: 700;
    border-radius: 0;
    padding: 16px 32px;
    box-shadow: 0 0 32px color-mix(in srgb, var(--theme) 45%, transparent);
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-btn-secondary {
    text-transform: uppercase;
    letter-spacing: 0.12em;
    font-size: 11px;
    border-radius: 0;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-right {
    position: absolute;
    inset: 0;
    z-index: 0;
    max-width: none;
    width: 100%;
    display: block;
    padding: 0;
    margin: 0;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-photo {
    position: absolute;
    inset: 0;
    padding-bottom: 0;
    border-radius: 0;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-photo:not(:first-child) {
    display: none;
  }
  .ps-site-shell[data-hero-layout="cinematic"] .s-hero-photo-caption {
    display: none;
  }
  .ps-site-shell[data-visual-theme="cinematic-edge"] .s-nav {
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(12px);
    border-bottom-color: rgba(255, 255, 255, 0.06);
  }
  .ps-site-shell[data-visual-theme="cinematic-edge"] .s-nav-links a {
    text-transform: uppercase;
    font-size: 10px;
    letter-spacing: 0.16em;
    font-weight: 600;
  }
  .ps-site-shell[data-visual-theme="cinematic-edge"] .s-nav-cta {
    border-radius: 0;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    font-size: 10px;
  }
  .ps-site-shell[data-visual-theme="cinematic-edge"] .s-hero-badge {
    text-transform: uppercase;
    letter-spacing: 0.2em;
    font-size: 10px;
    border-radius: 0;
    background: transparent;
    border: 1px solid color-mix(in srgb, var(--theme) 55%, transparent);
    color: color-mix(in srgb, var(--theme) 80%, #fff);
  }
  .ps-site-shell[data-visual-theme="cinematic-edge"] .s-hero-pill {
    display: none;
  }

  .ps-site-shell[data-hero-layout="cinematic"][data-hero-backdrop="solid-black"] .s-hero {
    background: #000000 !important;
  }
  .ps-site-shell[data-hero-layout="cinematic"][data-hero-backdrop="solid-black"] .s-hero::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background:
      radial-gradient(ellipse 90% 55% at 50% 12%, color-mix(in srgb, var(--theme) 22%, transparent), transparent 60%),
      radial-gradient(ellipse 60% 40% at 80% 80%, rgba(255, 255, 255, 0.04), transparent);
  }
  .ps-site-shell[data-hero-layout="cinematic"][data-hero-backdrop="solid-black"] .s-hero::after {
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.15) 0%, rgba(0, 0, 0, 0.85) 70%, #000000 100%);
  }
  .ps-site-shell[data-hero-layout="cinematic"][data-hero-backdrop="solid-black"] .s-hero-right {
    display: none !important;
  }

  [data-preview-root][data-hero-layout="cinematic"][data-hero-backdrop="solid-black"] .previewHeroMedia {
    display: none !important;
  }
  [data-preview-root][data-hero-layout="cinematic"][data-hero-backdrop="solid-black"] .preview-hero-wrap,
  [data-preview-root][data-hero-layout="cinematic"][data-hero-backdrop="solid-black"] .preview-hero {
    background: #000000 !important;
  }

  [data-preview-root][data-hero-layout="cinematic"] .preview-hero-wrap,
  [data-preview-root][data-hero-layout="cinematic"] .preview-hero {
    position: relative;
    min-height: 420px;
    overflow: hidden;
    padding: 0 !important;
  }
  [data-preview-root][data-hero-layout="cinematic"] .previewHeroStack {
    position: relative;
    z-index: 2;
    padding: 56px 20px 48px;
    text-align: center;
    align-items: center;
  }
  [data-preview-root][data-hero-layout="cinematic"] .preview-hero h1 {
    font-weight: 300;
    letter-spacing: 0.05em;
  }
  [data-preview-root][data-hero-layout="cinematic"] .previewHeroMedia {
    position: absolute;
    inset: 0;
    z-index: 0;
    margin: 0;
    opacity: 0.85;
  }
  [data-preview-root][data-hero-layout="cinematic"] .previewHeroMedia::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(0,0,0,0.4), rgba(0,0,0,0.88));
  }
  [data-preview-root][data-hero-layout="cinematic"] .preview-btn-primary {
    text-transform: uppercase;
    letter-spacing: 0.12em;
    font-size: 10px;
    border-radius: 0;
  }
  [data-preview-root][data-visual-theme="cinematic-edge"] .preview-nav {
    backdrop-filter: blur(10px);
  }
`;