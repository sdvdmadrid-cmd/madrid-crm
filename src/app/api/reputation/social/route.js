import { supabaseAdmin } from "@/lib/supabase-admin";
import { privateJson, requirePrivateTenantApi } from "@/lib/api-zone-guard";
import {
  listTenantSocialProfiles,
  normalizeSocialPlatform,
  syncTenantSocialLinksToWebsite,
  upsertTenantSocialProfile,
} from "@/lib/reputation-store";
import { normalizePublicHttpUrl } from "@/lib/public-social-links";
import { revalidateTenantPublicWebsite } from "@/lib/revalidate-tenant-website";

export async function GET(request) {
  const auth = await requirePrivateTenantApi(request);
  if (!auth.ok) return auth.response;

  try {
    const profiles = await listTenantSocialProfiles(auth.ctx.tenantDbId);
    return privateJson({ success: true, data: profiles });
  } catch (error) {
    console.error("[api/reputation/social][GET]", error);
    return privateJson({ success: false, error: "Unable to load social profiles" }, { status: 500 });
  }
}

async function writeSocialLinkFallback(tenantId, platform, profileUrl) {
  const { data: website, error } = await supabaseAdmin
    .from("contractor_websites")
    .select("id, site_meta")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error || !website?.id) return;
  const meta =
    website.site_meta && typeof website.site_meta === "object" ? { ...website.site_meta } : {};
  const existing =
    meta.socialLinks && typeof meta.socialLinks === "object" ? { ...meta.socialLinks } : {};
  existing[platform] = profileUrl;
  await supabaseAdmin
    .from("contractor_websites")
    .update({
      site_meta: { ...meta, socialLinks: existing },
      updated_at: new Date().toISOString(),
    })
    .eq("id", website.id);
}

export async function POST(request) {
  const auth = await requirePrivateTenantApi(request, { write: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const platform = normalizeSocialPlatform(body.platform);
    const rawUrl = String(body.profileUrl || "").trim();
    const profileUrl = rawUrl ? normalizePublicHttpUrl(rawUrl) : "";
    if (rawUrl && !profileUrl) {
      return privateJson(
        { success: false, error: "Enter a valid http or https profile URL" },
        { status: 400 },
      );
    }

    let saved = null;
    try {
      saved = await upsertTenantSocialProfile(auth.ctx.tenantDbId, {
        platform,
        profileUrl,
        displayOnWebsite: body.displayOnWebsite !== false,
        showLatestContent: body.showLatestContent === true,
        metadata: body.metadata,
      });
    } catch (saveError) {
      const message = String(saveError?.message || saveError || "");
      if (platform === "twitter" && /platform|check/i.test(message)) {
        await writeSocialLinkFallback(auth.ctx.tenantDbId, "twitter", profileUrl);
        saved = {
          platform,
          profileUrl,
          displayOnWebsite: body.displayOnWebsite !== false,
        };
      } else {
        throw saveError;
      }
    }

    await syncTenantSocialLinksToWebsite(auth.ctx.tenantDbId);
    try {
      await revalidateTenantPublicWebsite(auth.ctx.tenantDbId);
    } catch (revalidateError) {
      console.warn("[api/reputation/social] revalidate", revalidateError?.message || revalidateError);
    }

    return privateJson({ success: true, data: saved });
  } catch (error) {
    console.error("[api/reputation/social][POST]", error);
    const status = error?.status === 400 ? 400 : 500;
    return privateJson(
      { success: false, error: status === 400 ? error.message : "Unable to save social profile" },
      { status },
    );
  }
}
