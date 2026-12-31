import "server-only";

import { resolveCompanyLogoUrl } from "@/lib/resolve-company-logo-url";

function getAppBaseUrl() {
  return String(
    process.env.APP_BASE_URL || process.env.APP_URL || "https://fieldbaseapp.net",
  ).replace(/\/$/, "");
}

export function getPublicSiteUrl(slug) {
  const base = getAppBaseUrl();
  return `${base}/sites/${encodeURIComponent(String(slug || "").trim().toLowerCase())}`;
}

function isHostedHttpUrl(value) {
  const s = String(value || "").trim();
  return /^https?:\/\//i.test(s);
}

function resolvePublicSiteLogo(site) {
  return (
    site?.companyProfile?.resolvedLogoUrl ||
    resolveCompanyLogoUrl(site?.companyProfile)
  );
}

function pickPhotoSrc(photo) {
  if (!photo) return "";
  if (typeof photo === "string") return photo;
  return photo.src || photo.url || "";
}

/**
 * Returns the first hosted (https/http) photo URL we can find on the
 * public site, suitable for use as an Open Graph / Twitter card image.
 * Skips `data:` URLs since those can't be fetched by external crawlers.
 */
export function resolvePublicSiteSocialImage(site) {
  if (!site) return null;
  const candidates = [
    ...(Array.isArray(site.galleryPhotos) ? site.galleryPhotos : []),
    ...(Array.isArray(site.heroPhotos) ? site.heroPhotos : []),
    ...(Array.isArray(site.portfolio?.featured) ? site.portfolio.featured : []),
  ];
  for (const photo of candidates) {
    const src = pickPhotoSrc(photo);
    if (isHostedHttpUrl(src)) return src;
  }
  const logo = resolvePublicSiteLogo(site);
  if (isHostedHttpUrl(logo)) return logo;
  return null;
}

export function buildLocalBusinessJsonLd(site) {
  if (!site?.slug) return null;

  const companyName =
    site.companyProfile?.publicDisplayName ||
    site.companyProfile?.companyName ||
    "Local Business";
  const url = getPublicSiteUrl(site.slug);
  const phone = site.companyProfile?.phone || "";
  const address = site.companyProfile?.businessAddress || "";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: companyName,
    url,
    description: site.subheadline || site.aboutText || "",
    telephone: phone || undefined,
    address: address
      ? {
          "@type": "PostalAddress",
          streetAddress: address,
        }
      : undefined,
    areaServed: site.companyProfile?.businessCity || undefined,
    image: (() => {
      const img = resolvePublicSiteLogo(site);
      if (!img || img.startsWith("data:image/")) return undefined;
      return img;
    })(),
  };

  if (site.companyProfile?.googleReviewsUrl) {
    jsonLd.sameAs = [site.companyProfile.googleReviewsUrl];
  }

  const social = site.socialLinks || {};
  const socialUrls = [
    social.facebook,
    social.instagram,
    social.twitter,
    social.yelp,
    social.tiktok,
    social.linkedin,
    social.youtube,
    social.google,
    social.houzz,
    social.angi,
    social.thumbtack,
  ].filter(Boolean);
  if (socialUrls.length) {
    jsonLd.sameAs = [...(jsonLd.sameAs || []), ...socialUrls];
  }

  return jsonLd;
}

export function buildPublicSiteMetadata(site, { page = "home" } = {}) {
  const companyName =
    site?.companyProfile?.publicDisplayName ||
    site?.companyProfile?.companyName ||
    "Local Business";
  const seoTitle = String(site?.seoTitle || "").trim();
  const seoDescription = String(site?.seoDescription || "").trim();
  const title =
    page === "request"
      ? `Request a Quote | ${companyName}`
      : seoTitle || site?.headline || companyName;
  const description =
    page === "request"
      ? `Request a free quote from ${companyName}. Fast response, no obligation.`
      : seoDescription ||
        site?.subheadline ||
        site?.aboutText?.slice(0, 160) ||
        `${companyName} — professional home services in your area.`;
  const url =
    page === "request"
      ? `${getPublicSiteUrl(site.slug)}/request`
      : getPublicSiteUrl(site.slug);
  const themeColor = site?.themeColor || "#1d4ed8";

  const socialImage = resolvePublicSiteSocialImage(site);
  const openGraph = {
    type: "website",
    url,
    title,
    description,
    siteName: companyName,
  };
  const twitter = {
    card: "summary_large_image",
    title,
    description,
  };
  if (socialImage) {
    openGraph.images = [
      { url: socialImage, alt: `${companyName} — featured project` },
    ];
    twitter.images = [socialImage];
  }

  return {
    title: { absolute: title },
    description,
    metadataBase: new URL(getAppBaseUrl()),
    alternates: { canonical: url },
    openGraph,
    twitter,
    robots: {
      index: true,
      follow: true,
    },
    other: {
      "theme-color": themeColor,
    },
  };
}
