import { cadFeatureDisabledResponse, cadTenantMissingResponse } from "@/lib/cad-access";
import { CAD_PRODUCT_CATEGORIES, mergeCadProducts } from "@/lib/cad-product-library";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  canRead,
  forbiddenResponse,
  getAuthenticatedTenantContext,
  getSubscriptionBlockedResponse,
  unauthenticatedResponse,
} from "@/lib/tenant";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const disabled = await cadFeatureDisabledResponse();
    if (disabled) return disabled;

    const context = await getAuthenticatedTenantContext(request);
    const blocked = getSubscriptionBlockedResponse(context);
    if (blocked) return blocked;
    if (!context.authenticated) return unauthenticatedResponse();
    if (!canRead(context.role)) return forbiddenResponse();
    const missingTenant = cadTenantMissingResponse(context);
    if (missingTenant) return missingTenant;

    let tenantRows = [];
    const { data, error } = await supabaseAdmin
      .from("services_catalog")
      .select("id, name, description, category, unit")
      .eq("tenant_id", context.tenantDbId)
      .limit(400);
    if (!error) tenantRows = data || [];

    return Response.json({
      success: true,
      data: {
        categories: CAD_PRODUCT_CATEGORIES,
        products: mergeCadProducts(tenantRows),
      },
    });
  } catch (error) {
    return Response.json(
      { success: false, error: error.message || "Unable to load CAD products" },
      { status: 500 },
    );
  }
}
