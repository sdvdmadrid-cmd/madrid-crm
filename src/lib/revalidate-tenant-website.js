import "server-only";

import { revalidatePath, revalidateTag } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { revalidatePublicWebsitePaths } from "@/lib/public-website-routing";

export async function revalidateTenantPublicWebsite(tenantId) {
  const id = String(tenantId || "").trim();
  if (!id) return;

  const { data, error } = await supabaseAdmin
    .from("contractor_websites")
    .select("slug")
    .eq("tenant_id", id)
    .maybeSingle();

  if (error || !data?.slug) return;
  revalidatePublicWebsitePaths(data.slug, revalidatePath, revalidateTag);
}
