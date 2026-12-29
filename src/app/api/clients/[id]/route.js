import {
  buildClientUpdateRow,
  CLIENT_SELECT_COLUMNS,
  createClientErrorResponse,
  serializeClient,
} from "@/lib/client-records";
import {
  clientPartyFieldsChanged,
  syncRelatedRecordsForClient,
} from "@/lib/client-related-sync";
import { sanitizePayloadDeep } from "@/lib/input-sanitizer";
import { enforceSameOriginForMutation } from "@/lib/request-security";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { logSupabaseError } from "@/lib/supabase-db";
import { cookieHeaderHasSession } from "@/lib/session-cookie";
import {
  canDelete,
  canRead,
  canWrite,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

const TABLE = "clients";

function hasAuthCredentials(request) {
  const authHeader = String(request.headers.get("authorization") || "").trim();
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return true;
  }

  const cookieHeader = String(request.headers.get("cookie") || "");
  return (
    cookieHeaderHasSession(cookieHeader)
  );
}

function badId() {
  return new Response(
    JSON.stringify({ success: false, error: "Invalid client id" }),
    {
      status: 400,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function notFound() {
  return new Response(
    JSON.stringify({ success: false, error: "Client not found" }),
    {
      status: 404,
      headers: { "Content-Type": "application/json" },
    },
  );
}

export async function GET(request, { params }) {
  try {
    if (!hasAuthCredentials(request)) {
      return unauthenticatedResponse();
    }

    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
const { tenantDbId, role, authenticated  } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canRead(role)) return forbiddenResponse();

    const { id } = await params;
    if (!id) return badId();

    let query = supabaseAdmin
      .from(TABLE)
      .select(CLIENT_SELECT_COLUMNS)
      .eq("id", id);
    if ((role || "").toLowerCase() !== "super_admin") {
      query = query.eq("tenant_id", tenantDbId);
    }

    const { data, error } = await query.maybeSingle();
    if (error) {
      logSupabaseError("[api/clients/:id][GET] Supabase query error", error, {
        id,
        tenantDbId,
        role,
      });
      throw new Error(error.message);
    }
    if (!data) return notFound();

    return new Response(JSON.stringify(serializeClient(data)), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[api/clients/:id][GET] Supabase error", error);
    return createClientErrorResponse(error, "Unable to load client");
  }
}

export async function PATCH(request, { params }) {
  try {
    const csrfResponse = enforceSameOriginForMutation(request);
    if (csrfResponse) return csrfResponse;

    if (!hasAuthCredentials(request)) {
      return unauthenticatedResponse();
    }

    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
const { tenantDbId, role, authenticated  } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canWrite(role)) return forbiddenResponse();

    const { id } = await params;
    if (!id) return badId();

    const body = sanitizePayloadDeep(await request.json());
    const updateRow = buildClientUpdateRow(body);

    let existingQuery = supabaseAdmin
      .from(TABLE)
      .select(CLIENT_SELECT_COLUMNS)
      .eq("id", id)
      .maybeSingle();
    if ((role || "").toLowerCase() !== "super_admin") {
      existingQuery = existingQuery.eq("tenant_id", tenantDbId);
    }
    const { data: existing, error: existingError } = await existingQuery;
    if (existingError) {
      logSupabaseError(
        "[api/clients/:id][PATCH] Supabase read error",
        existingError,
        { id, tenantDbId, role },
      );
      throw new Error(existingError.message);
    }
    if (!existing) return notFound();

    let query = supabaseAdmin
      .from(TABLE)
      .update(updateRow)
      .eq("id", id)
      .select(CLIENT_SELECT_COLUMNS)
      .maybeSingle();

    if ((role || "").toLowerCase() !== "super_admin") {
      query = supabaseAdmin
        .from(TABLE)
        .update(updateRow)
        .eq("id", id)
        .eq("tenant_id", tenantDbId)
        .select(CLIENT_SELECT_COLUMNS)
        .maybeSingle();
    }

    const { data, error } = await query;
    if (error) {
      logSupabaseError(
        "[api/clients/:id][PATCH] Supabase update error",
        error,
        {
          id,
          tenantDbId,
          role,
          updateKeys: Object.keys(updateRow),
        },
      );
      throw new Error(error.message);
    }
    if (!data) return notFound();

    if (clientPartyFieldsChanged(existing, data)) {
      try {
        await syncRelatedRecordsForClient({
          supabase: supabaseAdmin,
          tenantId: data.tenant_id || tenantDbId,
          client: data,
          previousName: existing.name,
        });
      } catch (syncError) {
        console.error("[api/clients/:id][PATCH] related sync failed", {
          id,
          tenantDbId,
          message: syncError?.message || String(syncError),
        });
      }
    }

    return new Response(
      JSON.stringify({ success: true, data: serializeClient(data) }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    console.error("[api/clients/:id][PATCH] Supabase error", error);
    return createClientErrorResponse(error, "Unable to update client");
  }
}

export async function DELETE(request, { params }) {
  try {
    const csrfResponse = enforceSameOriginForMutation(request);
    if (csrfResponse) return csrfResponse;

    if (!hasAuthCredentials(request)) {
      return unauthenticatedResponse();
    }

    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
const { tenantDbId, role, authenticated  } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canDelete(role)) return forbiddenResponse();

    const { id } = await params;
    if (!id) return badId();

    let query = supabaseAdmin.from(TABLE).delete().eq("id", id);
    if ((role || "").toLowerCase() !== "super_admin") {
      query = query.eq("tenant_id", tenantDbId);
    }

    const { data, error } = await query.select("id");
    if (error) {
      logSupabaseError(
        "[api/clients/:id][DELETE] Supabase delete error",
        error,
        { id, tenantDbId, role },
      );
      throw new Error(error.message);
    }
    if (!data || data.length === 0) return notFound();

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[api/clients/:id][DELETE] Supabase error", error);
    return createClientErrorResponse(error, "Unable to delete client");
  }
}
