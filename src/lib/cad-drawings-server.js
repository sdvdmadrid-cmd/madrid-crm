import "server-only";

import {
  assertGeometrySize,
  createEmptyGeometry,
  normalizeGeometry,
} from "./cad-geometry.js";
import { requireCadTenantId } from "./cad-tenant.js";
import { resolvePersistedTakeoffs, takeoffInsertPayload } from "./cad-studio-takeoff.js";
import { supabaseAdmin } from "./supabase-admin.js";
import { logSupabaseError } from "./supabase-db.js";

function serializeDrawing(row = {}, revision = null, takeoffs = []) {
  return {
    id: row.id,
    title: row.title || "Untitled plan",
    unitSystem: row.unit_system || "imperial",
    templateKey: row.template_key || "",
    status: row.status || "active",
    currentRevisionId: row.current_revision_id || null,
    clientId: row.client_id || null,
    jobId: row.job_id || null,
    estimateId: row.estimate_id || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: revision
      ? {
          id: revision.id,
          revisionNo: revision.revision_no,
          geometry: revision.geometry || createEmptyGeometry(),
          createdAt: revision.created_at,
        }
      : null,
    takeoffs,
  };
}

export async function listCadDrawings(tenantId) {
  tenantId = requireCadTenantId(tenantId);
  const { data, error } = await supabaseAdmin
    .from("cad_drawings")
    .select(
      "id, title, unit_system, template_key, status, current_revision_id, client_id, job_id, updated_at, created_at",
    )
    .eq("tenant_id", tenantId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(80);

  if (error) {
    logSupabaseError("[cad] list drawings", error, { tenantId });
    throw new Error(error.message);
  }

  return (data || []).map((row) => serializeDrawing(row));
}

export async function getCadDrawing(tenantId, drawingId) {
  tenantId = requireCadTenantId(tenantId);
  const { data: drawing, error } = await supabaseAdmin
    .from("cad_drawings")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("id", drawingId)
    .maybeSingle();

  if (error) {
    logSupabaseError("[cad] get drawing", error, { tenantId, drawingId });
    throw new Error(error.message);
  }
  if (!drawing) return null;

  let revision = null;
  if (drawing.current_revision_id) {
    const { data: rev, error: revError } = await supabaseAdmin
      .from("cad_revisions")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("drawing_id", drawing.id)
      .eq("id", drawing.current_revision_id)
      .maybeSingle();
    if (revError) throw new Error(revError.message);
    revision = rev;
  }

  let takeoffRows = [];
  if (drawing.current_revision_id) {
    const { data, error: takeoffError } = await supabaseAdmin
      .from("cad_takeoffs")
      .select("id, label, qty, unit, waste_pct, source_shape_ids")
      .eq("tenant_id", tenantId)
      .eq("drawing_id", drawing.id)
      .eq("revision_id", drawing.current_revision_id);
    if (takeoffError) throw new Error(takeoffError.message);
    takeoffRows = data || [];
  }

  return serializeDrawing(drawing, revision, takeoffRows);
}

export async function createCadDrawing(tenantId, userId, body = {}) {
  tenantId = requireCadTenantId(tenantId);
  const unitSystem = body.unitSystem === "metric" ? "metric" : "imperial";
  const templateKey = String(body.templateKey || "").trim();
  const title = String(body.title || "").trim() || "Untitled plan";
  const geometry = normalizeGeometry(
    body.geometry || createEmptyGeometry({ unitSystem, templateKey }),
  );
  assertGeometrySize(geometry);
  const now = new Date().toISOString();

  const { data: drawing, error } = await supabaseAdmin
    .from("cad_drawings")
    .insert({
      tenant_id: tenantId,
      title,
      unit_system: unitSystem,
      template_key: templateKey,
      status: "active",
      client_id: body.clientId || null,
      job_id: body.jobId || null,
      created_by: userId || null,
      created_at: now,
      updated_at: now,
    })
    .select("*")
    .single();

  if (error) {
    logSupabaseError("[cad] create drawing", error, { tenantId });
    throw new Error(error.message);
  }

  return saveCadRevision(tenantId, userId, drawing.id, geometry);
}

export async function saveCadRevision(tenantId, userId, drawingId, rawGeometry) {
  tenantId = requireCadTenantId(tenantId);
  const geometry = normalizeGeometry(rawGeometry);
  assertGeometrySize(geometry);

  const { data: drawing, error: drawingError } = await supabaseAdmin
    .from("cad_drawings")
    .select("id, title, unit_system, template_key, status, client_id, job_id, estimate_id")
    .eq("tenant_id", tenantId)
    .eq("id", drawingId)
    .maybeSingle();

  if (drawingError) throw new Error(drawingError.message);
  if (!drawing) return null;

  const { data: latest } = await supabaseAdmin
    .from("cad_revisions")
    .select("revision_no")
    .eq("tenant_id", tenantId)
    .eq("drawing_id", drawingId)
    .order("revision_no", { ascending: false })
    .limit(1)
    .maybeSingle();

  const revisionNo = Number(latest?.revision_no || 0) + 1;
  const now = new Date().toISOString();

  const { data: revision, error: revError } = await supabaseAdmin
    .from("cad_revisions")
    .insert({
      tenant_id: tenantId,
      drawing_id: drawingId,
      revision_no: revisionNo,
      geometry,
      created_by: userId || null,
      created_at: now,
    })
    .select("*")
    .single();

  if (revError) throw new Error(revError.message);

  const persisted = resolvePersistedTakeoffs(geometry);
  const { error: clearError } = await supabaseAdmin
    .from("cad_takeoffs")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("drawing_id", drawingId)
    .eq("revision_id", revision.id);
  if (clearError) throw new Error(clearError.message);

  const takeoffs = persisted.rows;
  if (takeoffs.length) {
    const { error: takeoffError } = await supabaseAdmin.from("cad_takeoffs").insert(
      takeoffs.map((line) =>
        takeoffInsertPayload(line, {
          source: persisted.source,
          tenantId,
          drawingId,
          revisionId: revision.id,
        }),
      ),
    );
    if (takeoffError) throw new Error(takeoffError.message);
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from("cad_drawings")
    .update({
      current_revision_id: revision.id,
      unit_system: geometry.unitSystem,
      updated_at: now,
    })
    .eq("tenant_id", tenantId)
    .eq("id", drawingId)
    .select("*")
    .single();

  if (updateError) throw new Error(updateError.message);

  return serializeDrawing(updated, revision, takeoffs);
}

export async function archiveCadDrawing(tenantId, drawingId) {
  tenantId = requireCadTenantId(tenantId);
  const { data, error } = await supabaseAdmin
    .from("cad_drawings")
    .update({
      status: "archived",
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", tenantId)
    .eq("id", drawingId)
    .select("id")
    .maybeSingle();

  if (error) throw new Error(error.message);
  return Boolean(data?.id);
}

export async function updateCadDrawingMeta(tenantId, drawingId, patch = {}) {
  tenantId = requireCadTenantId(tenantId);
  const update = { updated_at: new Date().toISOString() };
  if (typeof patch.title === "string") {
    const title = patch.title.trim().slice(0, 160);
    if (title) update.title = title;
  }
  if (patch.clientId !== undefined) update.client_id = patch.clientId || null;
  if (patch.jobId !== undefined) update.job_id = patch.jobId || null;

  const { data, error } = await supabaseAdmin
    .from("cad_drawings")
    .update(update)
    .eq("tenant_id", tenantId)
    .eq("id", drawingId)
    .select("*")
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data ? serializeDrawing(data) : null;
}