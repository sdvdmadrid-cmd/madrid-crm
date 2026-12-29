import "server-only";

import {
  ESTIMATE_LOOKUP_LIMIT,
  formatEstimateNumber,
  pickMaxEstimateSequence,
} from "@/lib/estimate-number.js";
import { stringifyEstimateNotes } from "@/lib/estimate-notes.js";
import {
  buildCatalogRowsForTrade,
  computeTradeEstimate,
} from "@/lib/trade-estimate-templates-core.js";
import {
  resolveTradeProfessionKey,
  tradeHasEstimateTemplate,
} from "@/lib/trade-profession.js";
import {
  getCompanyProfileByTenant,
  upsertCompanyProfileForTenant,
} from "@/lib/company-profile-store.js";
import { supabaseAdmin } from "@/lib/supabase-admin.js";

async function allocateEstimateNumber(tenantId) {
  const { data: numberRows } = await supabaseAdmin
    .from("estimates")
    .select("estimate_number")
    .eq("tenant_id", tenantId)
    .ilike("estimate_number", "EST-%")
    .order("created_at", { ascending: false })
    .limit(ESTIMATE_LOOKUP_LIMIT);

  return formatEstimateNumber(pickMaxEstimateSequence(numberRows || []) + 1);
}

/**
 * On registration: seed catalog + starter draft estimate for template trades.
 */
export async function provisionTradeEstimateTemplatesForTenant({
  tenantId,
  userId,
  tradeRaw,
} = {}) {
  const tid = String(tenantId || "").trim();
  if (!tid) return { ok: false, reason: "missing_tenant" };

  const tradeKey = resolveTradeProfessionKey(tradeRaw);
  if (!tradeHasEstimateTemplate(tradeKey)) {
    return { ok: true, skipped: true, tradeKey, reason: "no_template" };
  }

  const existingProfile = await getCompanyProfileByTenant({ tenantId: tid });
  const prefs = existingProfile?.serviceCatalogPreferences || {};
  if (
    prefs.tradeProfession === tradeKey &&
    prefs.tradeTemplatesProvisionedAt &&
    prefs.tradeStarterEstimateId
  ) {
    return {
      ok: true,
      skipped: true,
      tradeKey,
      starterEstimateId: prefs.tradeStarterEstimateId,
    };
  }

  const catalogRows = buildCatalogRowsForTrade(tradeKey);
  for (const row of catalogRows) {
    const { data: existing } = await supabaseAdmin
      .from("services_catalog")
      .select("id")
      .eq("tenant_id", tid)
      .eq("name", row.name)
      .eq("category", row.category)
      .maybeSingle();
    if (existing?.id) continue;

    await supabaseAdmin.from("services_catalog").insert({
      tenant_id: tid,
      user_id: userId || null,
      created_by: userId || null,
      name: row.name,
      description: row.description,
      category: row.category,
      unit: row.unit || "service",
      price_min: Number(row.priceMin || 0),
      price_max: Number(row.priceMax || 0),
      materials: String(row.materials || ""),
    });
  }

  const draft = computeTradeEstimate(tradeKey, {});
  const estimateNumber = await allocateEstimateNumber(tid);
  const nowIso = new Date().toISOString();

  const { data: inserted, error } = await supabaseAdmin
    .from("estimates")
    .insert({
      tenant_id: tid,
      user_id: userId || null,
      created_by: userId || null,
      client_name: "Trade template — example job",
      estimate_number: estimateNumber,
      status: "draft",
      currency: "USD",
      items: draft.services,
      subtotal: draft.subtotal,
      tax: 0,
      total: draft.subtotal,
      notes: stringifyEstimateNotes({
        address: "",
        noteText: `${draft.scopeNotes}\n\nAuto-provisioned starter template for trade: ${tradeKey}. Duplicate or edit before sending to a client.`,
        clientUuid: "",
        clientEmail: "",
        clientPhone: "",
      }),
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("id")
    .single();

  if (error) {
    console.error("[trade-estimate-provision] estimate insert failed", error.message);
    return { ok: false, reason: error.message, tradeKey };
  }

  const nextPrefs = {
    ...prefs,
    tradeProfession: tradeKey,
    tradeTemplatesProvisionedAt: nowIso,
    tradeStarterEstimateId: inserted.id,
  };

  await upsertCompanyProfileForTenant({
    tenantId: tid,
    userId,
    profile: {
      ...(existingProfile || {}),
      businessType: existingProfile?.businessType || tradeRaw || tradeKey,
      serviceCatalogPreferences: nextPrefs,
    },
  });

  return {
    ok: true,
    tradeKey,
    starterEstimateId: inserted.id,
    catalogRowsSeeded: catalogRows.length,
  };
}