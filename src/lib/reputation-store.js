import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";
import { isMissingColumnError } from "@/lib/company-profile-store";
import { getPublicWebsiteBySlug } from "@/lib/public-website";
import {
  detectPlatformFromUrl as detectPlatformFromPublicUrl,
  emptySocialLinks,
  normalizePublicHttpUrl,
  normalizeSocialLinks,
  normalizeSocialPlatformKey,
  PUBLIC_SOCIAL_KEYS,
  selectPublicReviews,
} from "@/lib/public-social-links";

const REVIEW_PLATFORMS = new Set([
  "manual",
  "google",
  "yelp",
  "facebook",
  "instagram",
  "tiktok",
  "houzz",
  "angi",
  "thumbtack",
  "other",
]);

const SOCIAL_PLATFORMS = new Set([
  "facebook",
  "instagram",
  "tiktok",
  "youtube",
  "yelp",
  "google",
  "houzz",
  "angi",
  "thumbtack",
  "linkedin",
  "twitter",
  "other",
]);

export function normalizeReviewPlatform(value) {
  const key = String(value || "manual").trim().toLowerCase();
  return REVIEW_PLATFORMS.has(key) ? key : "other";
}

export function normalizeSocialPlatform(value) {
  const key = normalizeSocialPlatformKey(value || "other");
  return SOCIAL_PLATFORMS.has(key) ? key : "other";
}

export function serializeReview(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    platform: row.platform || "manual",
    sourceUrl: row.source_url || "",
    authorName: row.author_name || "Customer",
    rating: row.rating != null ? Number(row.rating) : null,
    reviewText: row.review_text || "",
    reviewDate: row.review_date || null,
    photoUrl: row.photo_url || "",
    videoUrl: row.video_url || "",
    serviceType: row.service_type || "",
    verified: row.verified === true,
    pinned: row.pinned === true,
    hidden: row.hidden === true,
    showOnWebsite: row.show_on_website !== false,
    metadata: row.metadata || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeSocialProfile(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    platform: row.platform,
    profileUrl: row.profile_url || "",
    displayOnWebsite: row.display_on_website !== false,
    showLatestContent: row.show_latest_content === true,
    metadata: row.metadata || {},
    updatedAt: row.updated_at,
  };
}

export async function listTenantReviews(tenantId, { includeHidden = true } = {}) {
  let query = supabaseAdmin
    .from("contractor_reviews")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("pinned", { ascending: false })
    .order("review_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(200);

  if (!includeHidden) {
    query = query.eq("hidden", false).eq("show_on_website", true);
  }

  const { data, error } = await query;
  if (error) {
    if (error.code === "42P01") return [];
    throw error;
  }
  return (data || []).map(serializeReview);
}

export async function getPublicReviewsBySlug(slug) {
  const website = await getPublicWebsiteBySlug(slug);
  if (!website?.tenantId) return { reviews: [], stats: null };

  const { data, error } = await supabaseAdmin
    .from("contractor_reviews")
    .select(
      "id, platform, source_url, author_name, rating, review_text, review_date, photo_url, video_url, verified, pinned, hidden, show_on_website, service_type",
    )
    .eq("tenant_id", website.tenantId)
    .eq("show_on_website", true)
    .eq("hidden", false)
    .order("pinned", { ascending: false })
    .order("review_date", { ascending: false, nullsFirst: false })
    .limit(48);

  if (error) {
    console.warn("[reputation] getPublicReviewsBySlug", error?.message || error);
    return { reviews: [], stats: null };
  }

  return selectPublicReviews(data || [], { limit: 24 });
}

export async function listTenantSocialProfiles(tenantId) {
  const { data, error } = await supabaseAdmin
    .from("contractor_social_profiles")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("platform", { ascending: true });

  if (error) {
    if (error.code === "42P01") return [];
    throw error;
  }
  return (data || []).map(serializeSocialProfile);
}

function mergeSocialLinksFromProfiles(existingLinks, profiles) {
  const next = { ...emptySocialLinks(), ...normalizeSocialLinks(existingLinks) };
  for (const key of PUBLIC_SOCIAL_KEYS) {
    const profile = profiles.find((item) => item.platform === key);
    if (!profile) continue;
    if (!profile.displayOnWebsite) {
      next[key] = "";
      continue;
    }
    next[key] = normalizePublicHttpUrl(profile.profileUrl);
  }
  return next;
}

/** Push reputation social profiles into published site_meta.socialLinks (public site only). */
export async function syncTenantSocialLinksToWebsite(tenantId) {
  const profiles = await listTenantSocialProfiles(tenantId);

  let { data: website, error: loadError } = await supabaseAdmin
    .from("contractor_websites")
    .select("id, site_meta, draft_content")
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (loadError && isMissingColumnError(loadError, "draft_content")) {
    ({ data: website, error: loadError } = await supabaseAdmin
      .from("contractor_websites")
      .select("id, site_meta")
      .eq("tenant_id", tenantId)
      .maybeSingle());
  }

  if (loadError) {
    if (loadError.code === "42P01") return;
    throw loadError;
  }
  if (!website?.id) return;

  const meta =
    website.site_meta && typeof website.site_meta === "object" ? { ...website.site_meta } : {};
  const nextLinks = mergeSocialLinksFromProfiles(meta.socialLinks, profiles);
  const nextMeta = { ...meta, socialLinks: nextLinks };

  const patch = {
    site_meta: nextMeta,
    updated_at: new Date().toISOString(),
  };

  const draft =
    website.draft_content && typeof website.draft_content === "object"
      ? { ...website.draft_content }
      : null;
  if (draft) {
    const draftMeta =
      draft.siteMeta && typeof draft.siteMeta === "object" ? { ...draft.siteMeta } : { ...meta };
    draft.siteMeta = {
      ...draftMeta,
      socialLinks: mergeSocialLinksFromProfiles(draftMeta.socialLinks, profiles),
    };
    patch.draft_content = draft;
  }

  const { error: updateError } = await supabaseAdmin
    .from("contractor_websites")
    .update(patch)
    .eq("id", website.id);

  if (updateError) throw updateError;
}

export async function upsertTenantSocialProfile(tenantId, patch = {}) {
  const platform = normalizeSocialPlatform(patch.platform);
  const rawUrl = String(patch.profileUrl || "").trim();
  const profileUrl = rawUrl ? normalizePublicHttpUrl(rawUrl) : "";
  if (rawUrl && !profileUrl) {
    const error = new Error("Enter a valid http or https profile URL");
    error.status = 400;
    throw error;
  }

  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("contractor_social_profiles")
    .upsert(
      {
        tenant_id: tenantId,
        platform,
        profile_url: profileUrl,
        display_on_website: patch.displayOnWebsite !== false,
        show_latest_content: patch.showLatestContent === true,
        metadata: patch.metadata && typeof patch.metadata === "object" ? patch.metadata : {},
        updated_at: now,
      },
      { onConflict: "tenant_id,platform" },
    )
    .select("*")
    .maybeSingle();

  if (error) throw error;
  return serializeSocialProfile(data);
}

export function detectPlatformFromUrl(url) {
  return detectPlatformFromPublicUrl(url);
}

export const REVIEW_PLATFORM_LABELS = {
  manual: "Manual",
  google: "Google",
  yelp: "Yelp",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  houzz: "Houzz",
  angi: "Angi",
  thumbtack: "Thumbtack",
  twitter: "X",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  other: "Other",
};
