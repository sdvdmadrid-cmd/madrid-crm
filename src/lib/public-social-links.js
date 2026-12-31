/**
 * Shared social URL helpers for website builder, reputation, and public sites.
 * Safe for client and server — no Node-only imports.
 */

export const PUBLIC_SOCIAL_NETWORKS = [
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
  { key: "twitter", label: "X" },
  { key: "tiktok", label: "TikTok" },
  { key: "youtube", label: "YouTube" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "google", label: "Google" },
  { key: "yelp", label: "Yelp" },
  { key: "houzz", label: "Houzz" },
  { key: "angi", label: "Angi" },
  { key: "thumbtack", label: "Thumbtack" },
];

export const PUBLIC_SOCIAL_KEYS = PUBLIC_SOCIAL_NETWORKS.map((item) => item.key);

const BLOCKED_SCHEME = /^(javascript|data|vbscript|file|about|blob):/i;
const OTHER_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export function emptySocialLinks() {
  return Object.fromEntries(PUBLIC_SOCIAL_KEYS.map((key) => [key, ""]));
}

export function normalizeSocialPlatformKey(value) {
  const key = String(value || "")
    .trim()
    .toLowerCase();
  if (key === "x" || key === "x.com" || key === "twitter.com") return "twitter";
  return key;
}

/**
 * Normalize a pasted profile URL.
 * Returns "" when empty or unsafe. Adds https:// when the scheme is missing.
 */
export function normalizePublicHttpUrl(value, { maxLength = 500 } = {}) {
  let raw = String(value || "").trim();
  if (!raw) return "";
  if (BLOCKED_SCHEME.test(raw)) return "";
  if (raw.startsWith("//")) raw = `https:${raw}`;
  if (!/^https?:\/\//i.test(raw)) {
    if (OTHER_SCHEME.test(raw)) return "";
    raw = `https://${raw.replace(/^\/+/, "")}`;
  }

  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.username || url.password) return "";
    const host = String(url.hostname || "").toLowerCase();
    if (!host || host === "localhost" || !host.includes(".")) return "";
    url.protocol = "https:";
    url.hash = "";
    const href = url.toString();
    if (href.length > maxLength) return "";
    return href;
  } catch {
    return "";
  }
}

export function normalizeSocialLinks(raw, extras = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const links = emptySocialLinks();
  for (const key of PUBLIC_SOCIAL_KEYS) {
    links[key] = normalizePublicHttpUrl(source[key] || source[normalizeSocialPlatformKey(key)]);
  }
  if (!links.twitter) {
    links.twitter = normalizePublicHttpUrl(source.x || source.twitter);
  }
  if (!links.google) {
    links.google = normalizePublicHttpUrl(
      extras.googleReviewsUrl || source.googleReviewsUrl || "",
    );
  }
  return links;
}

export function listPublicSocialItems(socialLinks = {}, extras = {}) {
  const links = normalizeSocialLinks(socialLinks, extras);
  return PUBLIC_SOCIAL_NETWORKS.map((item) => ({
    ...item,
    href: links[item.key] || "",
  })).filter((item) => item.href);
}

export function detectPlatformFromUrl(url) {
  const value = String(url || "").toLowerCase();
  if (!value) return "other";
  if (value.includes("google.") || value.includes("g.page") || value.includes("maps.app.goo.gl")) {
    return "google";
  }
  if (value.includes("yelp.com") || value.includes("yelp.to")) return "yelp";
  if (value.includes("facebook.com") || value.includes("fb.com") || value.includes("fb.me")) {
    return "facebook";
  }
  if (value.includes("instagram.com")) return "instagram";
  if (value.includes("tiktok.com")) return "tiktok";
  if (value.includes("youtube.com") || value.includes("youtu.be")) return "youtube";
  if (
    value.includes("twitter.com") ||
    value.includes("x.com/") ||
    value.includes("://x.com") ||
    value.includes("://www.x.com")
  ) {
    return "twitter";
  }
  if (value.includes("linkedin.com")) return "linkedin";
  if (value.includes("houzz.com")) return "houzz";
  if (value.includes("angi.com") || value.includes("angieslist")) return "angi";
  if (value.includes("thumbtack.com")) return "thumbtack";
  return "other";
}

export function isPublishableReview(row) {
  if (!row || typeof row !== "object") return false;
  if (row.hidden === true) return false;
  const show = row.showOnWebsite ?? row.show_on_website;
  if (show === false) return false;
  const text = String(row.reviewText || row.review_text || "").trim();
  return Boolean(text);
}

export function serializePublicReview(row) {
  if (!row || typeof row !== "object") return null;
  const reviewText = String(row.reviewText || row.review_text || "").trim();
  if (!reviewText) return null;
  const sourceUrl = normalizePublicHttpUrl(row.sourceUrl || row.source_url || "");
  const photoUrl = String(row.photoUrl || row.photo_url || "").trim();
  const videoUrl = normalizePublicHttpUrl(row.videoUrl || row.video_url || "");
  return {
    id: row.id,
    platform: row.platform || "manual",
    sourceUrl,
    authorName: row.authorName || row.author_name || "Customer",
    rating: row.rating != null ? Number(row.rating) : null,
    reviewText,
    reviewDate: row.reviewDate || row.review_date || null,
    photoUrl: /^https?:\/\//i.test(photoUrl) ? photoUrl.slice(0, 500) : "",
    videoUrl,
    verified: row.verified === true,
    pinned: row.pinned === true,
    serviceType: row.serviceType || row.service_type || "",
  };
}

export function buildPublicReviewStats(reviews = []) {
  const list = Array.isArray(reviews) ? reviews : [];
  const ratings = list.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n));
  const avg = ratings.length
    ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
    : null;
  return {
    count: list.length,
    averageRating: avg,
    verifiedCount: list.filter((r) => r.verified).length,
  };
}

export function selectPublicReviews(rows = [], { limit = 24 } = {}) {
  const reviews = (Array.isArray(rows) ? rows : [])
    .filter(isPublishableReview)
    .map(serializePublicReview)
    .filter((row) => row && row.reviewText)
    .slice(0, limit);
  return {
    reviews,
    stats: reviews.length ? buildPublicReviewStats(reviews) : null,
  };
}
