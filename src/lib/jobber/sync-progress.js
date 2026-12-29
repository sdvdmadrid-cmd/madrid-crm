import { supabaseAdmin } from "../supabase-admin-core.js";
import { JOBBER_PROVIDER } from "./config.js";

export const JOBBER_SYNC_STAGES = [
  "clients",
  "jobs",
  "quotes",
  "invoices",
  "requests",
  "visits",
  "products",
  "finalize",
];

/**
 * Persist sync progress on the Jobber integration metadata (tenant-scoped).
 */
export async function writeJobberSyncProgress({
  tenantId,
  userId,
  patch = {},
}) {
  const { data: integration } = await supabaseAdmin
    .from("integrations")
    .select("metadata")
    .eq("tenant_id", tenantId)
    .eq("provider", JOBBER_PROVIDER)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const prior =
    integration?.metadata && typeof integration.metadata === "object"
      ? integration.metadata
      : {};

  const metadata = {
    ...prior,
    syncProgress: {
      ...(prior.syncProgress && typeof prior.syncProgress === "object"
        ? prior.syncProgress
        : {}),
      ...patch,
      updatedAt: new Date().toISOString(),
    },
  };

  let query = supabaseAdmin
    .from("integrations")
    .update({
      metadata,
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", tenantId)
    .eq("provider", JOBBER_PROVIDER);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  const { error } = await query;
  if (error) throw new Error(error.message);
  return metadata;
}

export function stageIndex(stage) {
  const idx = JOBBER_SYNC_STAGES.indexOf(stage);
  return idx < 0 ? 0 : idx;
}

export function shouldSkipStage(resumeFrom, stage) {
  if (!resumeFrom) return false;
  return stageIndex(stage) < stageIndex(resumeFrom);
}
