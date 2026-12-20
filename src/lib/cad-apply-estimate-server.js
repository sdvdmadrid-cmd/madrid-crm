import "server-only";

import {
  assertNoGeometryInItems,
  buildEstimateServicesFromTakeoffs,
  isUuid,
  mergeCadServicesIntoEstimateItems,
} from "./cad-takeoff-to-estimate.js";
import { requireCadTenantId } from "./cad-tenant.js";
import { getCadDrawing } from "./cad-drawings-server.js";
import { normalizeGeometry } from "./cad-geometry.js";
import { formatEstimateNumber, pickMaxEstimateSequence } from "./estimate-number.js";
import { stringifyEstimateNotes } from "./estimate-notes.js";
import { serializeEstimateBase } from "./estimate-serializer.js";
import { supabaseAdmin } from "./supabase-admin.js";

const ESTIMATES_TABLE = "estimates";
const ESTIMATE_LOOKUP_LIMIT = 80;

function recomputeSubtotal(services) {
  if (!Array.isArray(services)) return 0;
  let sum = 0;
  for (const service of services) {
    const qty = Number(service?.qty ?? service?.quantity ?? 0);
    const unitPrice = Number(service?.unitPrice ?? service?.price ?? 0);
    if (!Number.isFinite(qty) || !Number.isFinite(unitPrice)) continue;
    // Prefer explicit line price when present; else qty * unitPrice
    const line = Number(service?.price);
    if (Number.isFinite(line) && service?.unitPrice != null) {
      sum += Number((qty * Number(service.unitPrice)).toFixed(2));
    } else if (Number.isFinite(line) && qty <= 0) {
      sum += line;
    } else {
      sum += Number((qty * unitPrice).toFixed(2));
    }
  }
  return Math.round(sum * 100) / 100;
}

async function nextEstimateNumber(tenantId) {
  const { data, error } = await supabaseAdmin
    .from(ESTIMATES_TABLE)
    .select("estimate_number, created_at")
    .eq("tenant_id", tenantId)
    .ilike("estimate_number", "EST-%")
    .order("created_at", { ascending: false })
    .limit(ESTIMATE_LOOKUP_LIMIT);
  if (error) throw new Error(error.message);
  return formatEstimateNumber(pickMaxEstimateSequence(data) + 1);
}

/**
 * Apply CAD takeoff/assembly quantities to an estimate (create or update).
 * Geometry polygons are never stored in items.
 */
export async function applyCadTakeoffToEstimate({
  tenantId,
  userId,
  drawingId,
  estimateId = null,
  clientName = "",
  clientId = null,
  jobId = null,
  replaceCad = true,
} = {}) {
  tenantId = requireCadTenantId(tenantId);
  const drawing = await getCadDrawing(tenantId, drawingId);
  if (!drawing?.revision?.geometry) {
    throw new Error("Drawing not found or has no geometry");
  }
  const geometry = normalizeGeometry(drawing.revision.geometry);
  const cadServices = buildEstimateServicesFromTakeoffs(geometry);
  assertNoGeometryInItems(cadServices);
  if (!cadServices.length) {
    throw new Error("No takeoff quantities to apply");
  }

  const now = new Date().toISOString();
  const linkedClientId = isUuid(clientId) ? clientId : isUuid(drawing.clientId) ? drawing.clientId : null;
  const linkedJobId = isUuid(jobId) ? jobId : isUuid(drawing.jobId) ? drawing.jobId : null;
  const targetEstimateId = isUuid(estimateId) ? estimateId : isUuid(drawing.estimateId) ? drawing.estimateId : null;

  let estimateRow = null;

  if (targetEstimateId) {
    const { data: existing, error } = await supabaseAdmin
      .from(ESTIMATES_TABLE)
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("id", targetEstimateId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!existing) throw new Error("Estimate not found");

    const merged = mergeCadServicesIntoEstimateItems(existing.items, cadServices, { replaceCad });
    assertNoGeometryInItems(merged);
    const subtotal = recomputeSubtotal(merged);
    const tax = Math.max(0, Number(existing.tax || 0));
    const total = Math.round((subtotal + tax) * 100) / 100;

    const { data: updated, error: updateError } = await supabaseAdmin
      .from(ESTIMATES_TABLE)
      .update({
        items: merged,
        subtotal,
        tax,
        total,
        updated_at: now,
      })
      .eq("tenant_id", tenantId)
      .eq("id", existing.id)
      .select("*")
      .single();
    if (updateError) throw new Error(updateError.message);
    estimateRow = updated;
  } else {
    const name =
      String(clientName || "").trim() ||
      String(drawing.title || "").replace(/^Plano\s*/i, "").trim() ||
      "CAD takeoff";
    const estimateNumber = await nextEstimateNumber(tenantId);
    const subtotal = recomputeSubtotal(cadServices);
    const { data: created, error: createError } = await supabaseAdmin
      .from(ESTIMATES_TABLE)
      .insert({
        tenant_id: tenantId,
        user_id: userId || null,
        created_by: userId || null,
        client_name: name.slice(0, 160),
        status: "draft",
        items: cadServices,
        subtotal,
        tax: 0,
        total: subtotal,
        currency: "USD",
        estimate_number: estimateNumber,
        notes: stringifyEstimateNotes({
          noteText: `Cantidades aplicadas desde Design Studio (${drawing.title || "plano"}). Precios en 0 — edítalos en el estimado.`,
          clientUuid: linkedClientId || "",
          address: "",
        }),
        created_at: now,
        updated_at: now,
      })
      .select("*")
      .single();
    if (createError) throw new Error(createError.message);
    estimateRow = created;
  }

  const drawingPatch = {
    estimate_id: estimateRow.id,
    updated_at: now,
  };
  if (linkedClientId) drawingPatch.client_id = linkedClientId;
  if (linkedJobId) drawingPatch.job_id = linkedJobId;

  await supabaseAdmin
    .from("cad_drawings")
    .update(drawingPatch)
    .eq("tenant_id", tenantId)
    .eq("id", drawingId);

  return {
    estimate: serializeEstimateBase(estimateRow),
    servicesAdded: cadServices.length,
    drawingId,
  };
}
