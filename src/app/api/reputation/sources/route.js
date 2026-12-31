import { privateJson, requirePrivateTenantApi } from "@/lib/api-zone-guard";
import {
  getReviewSources,
  upsertReviewSources,
} from "@/lib/reputation-sync";
import { getReputationSyncAvailability } from "@/lib/reputation-sync/user-facing";
import { parseYelpBusinessIdFromUrl } from "@/lib/reputation-sync/yelp";
import { normalizePublicHttpUrl } from "@/lib/public-social-links";
import {
  syncTenantSocialLinksToWebsite,
  upsertTenantSocialProfile,
} from "@/lib/reputation-store";
import { revalidateTenantPublicWebsite } from "@/lib/revalidate-tenant-website";

export async function GET(request) {
  const auth = await requirePrivateTenantApi(request);
  if (!auth.ok) return auth.response;

  try {
    const data = await getReviewSources(auth.ctx.tenantDbId);
    return privateJson({
      success: true,
      data: data
        ? { ...data, syncAvailability: getReputationSyncAvailability() }
        : { syncAvailability: getReputationSyncAvailability() },
    });
  } catch (error) {
    console.error("[api/reputation/sources][GET]", error);
    return privateJson({ success: false, error: "Failed to load sources" }, { status: 500 });
  }
}

export async function POST(request) {
  const auth = await requirePrivateTenantApi(request, { write: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const rawYelp = String(body.yelpProfileUrl || "").trim();
    const rawGoogle = String(body.googleProfileUrl || "").trim();
    const yelpProfileUrl = rawYelp ? normalizePublicHttpUrl(rawYelp) : "";
    const googleProfileUrl = rawGoogle ? normalizePublicHttpUrl(rawGoogle) : "";
    if ((rawYelp && !yelpProfileUrl) || (rawGoogle && !googleProfileUrl)) {
      return privateJson(
        { success: false, error: "Enter a valid Google or Yelp profile URL" },
        { status: 400 },
      );
    }
    const patch = {};
    if (body.googlePlaceId !== undefined) patch.googlePlaceId = body.googlePlaceId;
    if (body.googleProfileUrl !== undefined) patch.googleProfileUrl = googleProfileUrl;
    if (body.yelpProfileUrl !== undefined) patch.yelpProfileUrl = yelpProfileUrl;
    if (body.yelpBusinessId !== undefined || yelpProfileUrl) {
      patch.yelpBusinessId =
        body.yelpBusinessId || parseYelpBusinessIdFromUrl(yelpProfileUrl) || undefined;
    }
    const data = await upsertReviewSources(auth.ctx.tenantDbId, patch);

    if (googleProfileUrl) {
      await upsertTenantSocialProfile(auth.ctx.tenantDbId, {
        platform: "google",
        profileUrl: googleProfileUrl,
        displayOnWebsite: true,
      });
    }
    if (yelpProfileUrl) {
      await upsertTenantSocialProfile(auth.ctx.tenantDbId, {
        platform: "yelp",
        profileUrl: yelpProfileUrl,
        displayOnWebsite: true,
      });
    }
    if (googleProfileUrl || yelpProfileUrl) {
      await syncTenantSocialLinksToWebsite(auth.ctx.tenantDbId);
      try {
        await revalidateTenantPublicWebsite(auth.ctx.tenantDbId);
      } catch (revalidateError) {
        console.warn("[api/reputation/sources] revalidate", revalidateError?.message || revalidateError);
      }
    }

    return privateJson({ success: true, data });
  } catch (error) {
    console.error("[api/reputation/sources][POST]", error);
    return privateJson({ success: false, error: "Failed to save sources" }, { status: 500 });
  }
}
