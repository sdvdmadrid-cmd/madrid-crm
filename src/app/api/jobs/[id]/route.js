import {
  attachFreshPartyToJobDbRow,
  enrichJobWithPartyInfo,
} from "@/lib/client-document-party";
import { sanitizePayloadDeep } from "@/lib/input-sanitizer";
import { JOB_FILES_BUCKET } from "@/lib/job-files";
import { enforceSameOriginForMutation } from "@/lib/request-security";
import { logSupabaseError, normalizeUuid } from "@/lib/supabase-db";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  canDelete,
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

const JOBS = "jobs";
const JOB_FILES = "job_files";

const serialize = (doc) => ({
  _id: doc.id,
  id: doc.id,
  tenantId: doc.tenant_id || "",
  userId: doc.user_id || null,
  title: doc.title || "",
  description: doc.description || "",
  clientId: doc.client_id || "",
  clientName: doc.client_name || "",
  service: doc.service || "",
  status: doc.status || "Pending",
  price: doc.price || "",
  dueDate: doc.due_date || "",
  taxState: doc.tax_state || "",
  downPaymentPercent: doc.down_payment_percent || "0",
  scopeDetails: doc.scope_details || "",
  squareMeters: doc.square_meters || "",
  complexity: doc.complexity || "standard",
  materialsIncluded:
    typeof doc.materials_included === "boolean" ? doc.materials_included : true,
  travelMinutes: doc.travel_minutes || "",
  urgency: doc.urgency || "flexible",
  estimateSnapshot: doc.estimate_snapshot || null,
  laborCostTotal: Number(doc.labor_cost_total || 0),
  laborHoursTotal: Number(doc.labor_hours_total || 0),
  laborBurdenTotal: Number(doc.labor_burden_total || 0),
  quoteToken: doc.quote_token || null,
  quoteSharedAt: doc.quote_shared_at || null,
  quoteSentAt: doc.quote_sent_at || null,
  quoteSentTo: doc.quote_sent_to || "",
  createdAt: doc.created_at || null,
  updatedAt: doc.updated_at || null,
});

function badId() {
  return new Response(
    JSON.stringify({ success: false, error: "Invalid job id" }),
    {
      status: 400,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function notFound() {
  return new Response(
    JSON.stringify({ success: false, error: "Job not found" }),
    {
      status: 404,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function buildUpdateRow(body) {
  const row = { updated_at: new Date().toISOString() };

  if ("title" in body) row.title = String(body.title || "");
  if ("description" in body) row.description = String(body.description || "");
  if ("clientId" in body) row.client_id = normalizeUuid(body.clientId);
  if ("clientName" in body) row.client_name = String(body.clientName || "");
  if ("service" in body) row.service = String(body.service || "");
  if ("status" in body) row.status = String(body.status || "Pending");
  if ("price" in body) row.price = String(body.price || "");
  if ("dueDate" in body) row.due_date = String(body.dueDate || "");
  if ("taxState" in body) row.tax_state = String(body.taxState || "");
  if ("downPaymentPercent" in body) {
    row.down_payment_percent = String(body.downPaymentPercent || "0");
  }
  if ("scopeDetails" in body)
    row.scope_details = String(body.scopeDetails || "");
  if ("squareMeters" in body)
    row.square_meters = String(body.squareMeters || "");
  if ("complexity" in body)
    row.complexity = String(body.complexity || "standard");
  if ("materialsIncluded" in body) {
    row.materials_included = Boolean(body.materialsIncluded);
  }
  if ("travelMinutes" in body)
    row.travel_minutes = String(body.travelMinutes || "");
  if ("urgency" in body) row.urgency = String(body.urgency || "flexible");
  if ("estimateSnapshot" in body)
    row.estimate_snapshot = body.estimateSnapshot || null;

  return row;
}

export async function GET(request, { params }) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { tenantDbId, role, authenticated  } = context;
        if (!authenticated) {
      return unauthenticatedResponse();
    }
    if (!canRead(role)) return forbiddenResponse();

    const { id } = await params;
    if (!id) {
      return badId();
    }

    let query = supabaseAdmin.from(JOBS).select("*").eq("id", id);
    if ((role || "").toLowerCase() !== "super_admin") {
      query = query.eq("tenant_id", tenantDbId);
    }

    const { data: doc, error } = await query.maybeSingle();
    if (error) {
      logSupabaseError("[api/jobs/:id][GET] Supabase query error", error, {
        id,
        tenantDbId,
        role,
      });
      throw new Error(error.message);
    }

    if (!doc) {
      return notFound();
    }

    const serialized = serialize(doc);
    const enriched = await enrichJobWithPartyInfo(
      supabaseAdmin,
      tenantDbId,
      serialized,
    );

    return new Response(JSON.stringify(enriched), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[api/jobs/:id][GET] Supabase error", error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}

export async function PATCH(request, { params }) {
  const csrfResponse = enforceSameOriginForMutation(request);
  if (csrfResponse) return csrfResponse;
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { tenantDbId, role, authenticated  } = context;
        if (!authenticated) {
      return unauthenticatedResponse();
    }

    if (!canDelete(role)) {
      return forbiddenResponse();
    }

    const { id } = await params;
    if (!id) {
      return badId();
    }

    const body = sanitizePayloadDeep(await request.json());
    const updateRow = buildUpdateRow(body);

    let existingQuery = supabaseAdmin
      .from(JOBS)
      .select("client_id, client_name")
      .eq("id", id)
      .maybeSingle();
    if ((role || "").toLowerCase() !== "super_admin") {
      existingQuery = existingQuery.eq("tenant_id", tenantDbId);
    }
    const { data: existing } = await existingQuery;

    const withParty = await attachFreshPartyToJobDbRow(
      supabaseAdmin,
      tenantDbId,
      {
        client_id: updateRow.client_id ?? existing?.client_id,
        client_name: updateRow.client_name ?? existing?.client_name,
      },
    );
    if (withParty.client_id) updateRow.client_id = withParty.client_id;
    if (withParty.client_name) updateRow.client_name = withParty.client_name;

    let query = supabaseAdmin
      .from(JOBS)
      .update(updateRow)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if ((role || "").toLowerCase() !== "super_admin") {
      query = supabaseAdmin
        .from(JOBS)
        .update(updateRow)
        .eq("id", id)
        .eq("tenant_id", tenantDbId)
        .select("*")
        .maybeSingle();
    }

    const { data: updated, error } = await query;
    if (error) {
      logSupabaseError("[api/jobs/:id][PATCH] Supabase update error", error, {
        id,
        tenantDbId,
        role,
        updateRow,
      });
      throw new Error(error.message);
    }

    if (!updated) {
      return notFound();
    }

    const enriched = await enrichJobWithPartyInfo(
      supabaseAdmin,
      tenantDbId,
      serialize(updated),
    );

    return new Response(
      JSON.stringify({ success: true, data: enriched }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    console.error("[api/jobs/:id][PATCH] Supabase error", error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}

export async function DELETE(request, { params }) {
  const csrfResponse = enforceSameOriginForMutation(request);
  if (csrfResponse) return csrfResponse;
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { tenantDbId, role, authenticated  } = context;
        if (!authenticated) {
      return unauthenticatedResponse();
    }

    if (!canDelete(role)) {
      return forbiddenResponse();
    }

    const { id } = await params;
    if (!id) {
      return badId();
    }

    const body = await request.json().catch(() => ({}));
    if (String(body?.confirmText || "").trim() !== "DELETE") {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Type DELETE to confirm job deletion",
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    let jobLookup = supabaseAdmin
      .from(JOBS)
      .select("id")
      .eq("id", id)
      .maybeSingle();

    if ((role || "").toLowerCase() !== "super_admin") {
      jobLookup = supabaseAdmin
        .from(JOBS)
        .select("id")
        .eq("id", id)
        .eq("tenant_id", tenantDbId)
        .maybeSingle();
    }

    const { data: existingJob, error: jobLookupError } = await jobLookup;
    if (jobLookupError) {
      logSupabaseError("[api/jobs/:id][DELETE] Supabase lookup error", jobLookupError, {
        id,
        tenantDbId,
        role,
      });
      throw new Error(jobLookupError.message);
    }

    if (!existingJob) {
      return notFound();
    }

    const { data: relatedFiles, error: filesQueryError } = await supabaseAdmin
      .from(JOB_FILES)
      .select("id, file_path")
      .eq("job_id", id);

    if (filesQueryError) {
      logSupabaseError("[api/jobs/:id][DELETE] Supabase files query error", filesQueryError, {
        id,
        tenantDbId,
        role,
      });
      throw new Error(filesQueryError.message);
    }

    const filePaths = (relatedFiles || [])
      .map((row) => row.file_path)
      .filter(Boolean);

    if (filePaths.length > 0) {
      const { error: storageDeleteError } = await supabaseAdmin.storage
        .from(JOB_FILES_BUCKET)
        .remove(filePaths);
      if (storageDeleteError) {
        throw new Error(storageDeleteError.message);
      }
    }

    const { error: filesDeleteError } = await supabaseAdmin
      .from(JOB_FILES)
      .delete()
      .eq("job_id", id);

    if (filesDeleteError) {
      logSupabaseError("[api/jobs/:id][DELETE] Supabase file records delete error", filesDeleteError, {
        id,
        tenantDbId,
        role,
      });
      throw new Error(filesDeleteError.message);
    }

    let query = supabaseAdmin.from(JOBS).delete().eq("id", id);
    if ((role || "").toLowerCase() !== "super_admin") {
      query = query.eq("tenant_id", tenantDbId);
    }

    const { data, error } = await query.select("id");
    if (error) {
      logSupabaseError("[api/jobs/:id][DELETE] Supabase delete error", error, {
        id,
        tenantDbId,
        role,
      });
      throw new Error(error.message);
    }

    if (!data || data.length === 0) {
      return notFound();
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[api/jobs/:id][DELETE] Supabase error", error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}
