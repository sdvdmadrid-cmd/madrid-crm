import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { isValidYmd } from "@/lib/local-date";
import {
  isGoogleRouteOptimizationConfigured,
  optimizeRouteWithGoogleDirections,
} from "@/lib/google-route-optimization";
import { buildGoogleMapsDirectionsUrl } from "@/lib/google-route-optimization-core";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { scopeByTenant } from "@/lib/tenant-scope";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";
import { getCompanyProfileByTenant } from "@/lib/company-profile-store";
import {
  getRouteOptimizeDailyQuota,
  recordRouteOptimizeDailyQuota,
} from "@/lib/rate-limit";

function appointmentToStop(row) {
  return {
    id: row.id,
    type: "appointment",
    label: row.title || row.client || "Visit",
    clientName: row.client || row.client_name || "",
    time: row.time || "",
    location: row.location || "",
    address: row.location || "",
    lat: row.latitude,
    lng: row.longitude,
  };
}

async function loadStopsForDate({ tenantDbId, role, date, stopIds }) {
  let query = scopeByTenant(
    supabaseAdmin
      .from("appointments")
      .select("id, title, client, location, time, date, status, latitude, longitude")
      .eq("date", date)
      .neq("status", "cancelled")
      .order("time", { ascending: true }),
    { tenantDbId, role },
  );

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  let rows = (data || []).filter((r) => String(r.location || "").trim());
  if (Array.isArray(stopIds) && stopIds.length) {
    const set = new Set(stopIds.map(String));
    rows = rows.filter((r) => set.has(String(r.id)));
  }
  return rows.map(appointmentToStop);
}

export async function GET(request) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();

    const quota = await getRouteOptimizeDailyQuota(context.tenantDbId);

    return Response.json({
      success: true,
      data: {
        configured: isGoogleRouteOptimizationConfigured(),
        provider: "google_routes",
        maxWaypoints: 23,
        quota: {
          limit: quota.limit,
          used: quota.used,
          remaining: quota.remaining,
        },
      },
    });
  } catch (error) {
    console.error("[api/operations/route-optimize][GET]", error);
    return Response.json(
      { success: false, error: "Unable to read route optimizer status" },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  const csrfBlock = applyMutationCsrfGuard(request);
  if (csrfBlock) return csrfBlock;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();

    const quota = await getRouteOptimizeDailyQuota(context.tenantDbId);
    if (!quota.allowed) {
      return Response.json(
        {
          success: false,
          code: "quota_exceeded",
          error: `Daily route optimization limit reached (${quota.limit} per day). Try again tomorrow or open Google Maps with today's stops in calendar order.`,
          quota: {
            limit: quota.limit,
            used: quota.used,
            remaining: 0,
          },
        },
        { status: 429 },
      );
    }

    const body = await request.json().catch(() => ({}));
    const date = String(body.date || "").trim();
    if (!isValidYmd(date)) {
      return Response.json(
        { success: false, error: "date must be YYYY-MM-DD" },
        { status: 400 },
      );
    }

    const roundTrip = body.roundTrip !== false;
    const stopIds = Array.isArray(body.stopIds) ? body.stopIds : null;

    let stops = Array.isArray(body.stops) ? body.stops : null;
    if (!stops?.length) {
      stops = await loadStopsForDate({
        tenantDbId: context.tenantDbId,
        role: context.role,
        date,
        stopIds,
      });
    }

    if (!stops.length) {
      return Response.json(
        {
          success: false,
          error:
            "No visits with addresses for this day. Add appointments with verified job-site addresses on the calendar.",
        },
        { status: 400 },
      );
    }

    const profile = await getCompanyProfileByTenant({
      tenantId: context.tenantDbId,
    });
    const depotAddress =
      String(body.depotAddress || profile?.businessAddress || "").trim() || null;
    const depot = depotAddress ? { address: depotAddress } : body.depot || null;

    const result = await optimizeRouteWithGoogleDirections({
      depot,
      stops,
      roundTrip,
    });

    if (!result.ok) {
      return Response.json(
        {
          success: false,
          error: result.error,
          code: result.code || "optimize_failed",
          status: result.status,
        },
        { status: result.code === "not_configured" ? 503 : 400 },
      );
    }

    const navStops = [
      ...(result.depot
        ? [{ address: result.depot.address, lat: result.depot.lat, lng: result.depot.lng }]
        : []),
      ...result.orderedStops,
    ];

    await recordRouteOptimizeDailyQuota(context.tenantDbId);
    const quotaAfter = await getRouteOptimizeDailyQuota(context.tenantDbId);

    return Response.json({
      success: true,
      data: {
        date,
        roundTrip,
        orderedStops: result.orderedStops,
        waypointOrder: result.waypointOrder,
        metrics: result.metrics,
        provider: result.provider,
        depot: result.depot,
        mapsUrl: buildGoogleMapsDirectionsUrl(navStops, { roundTrip }),
        quota: {
          limit: quotaAfter.limit,
          used: quotaAfter.used,
          remaining: quotaAfter.remaining,
        },
      },
    });
  } catch (error) {
    console.error("[api/operations/route-optimize][POST]", error);
    return Response.json(
      { success: false, error: error?.message || "Route optimization failed" },
      { status: 500 },
    );
  }
}