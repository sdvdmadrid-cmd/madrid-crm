import { applyMutationCsrfGuard } from "@/lib/mutation-guard";
import { correctPunchTimes, listShiftsInReview, setClockOutTime } from "@/lib/payroll-shift-review.js";
import {
  canManageSensitive,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canManageSensitive(role)) return forbiddenResponse();

    const data = await listShiftsInReview({ tenantDbId, role });
    return Response.json({ success: true, data });
  } catch (error) {
    console.error("[api/payroll/time-entries/review][GET]", error);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  const csrf = applyMutationCsrfGuard(request);
  if (csrf) return csrf;

  try {
    const context = await getAuthenticatedTenantContext(request);
    const subscriptionBlocked = getSubscriptionBlockedResponse(context);
    if (subscriptionBlocked) return subscriptionBlocked;
    const { authenticated, tenantDbId, role, userId } = context;
    if (!authenticated) return unauthenticatedResponse();
    if (!canManageSensitive(role)) return forbiddenResponse();

    const body = await request.json().catch(() => ({}));
    const data = body.clockInLocal
      ? await correctPunchTimes({
          tenantDbId,
          role,
          userId,
          entryId: body.entryId,
          clockInLocal: body.clockInLocal,
          clockOutLocal: body.clockOutLocal,
        })
      : await setClockOutTime({
          tenantDbId,
          role,
          userId,
          entryId: body.entryId,
          clockOutLocal: body.clockOutLocal,
        });
    return Response.json({ success: true, data });
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    if (status === 500) console.error("[api/payroll/time-entries/review][POST]", error);
    return Response.json(
      { success: false, error: error.message, code: error?.code || null },
      { status },
    );
  }
}
