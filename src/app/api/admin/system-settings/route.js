import { getAuthenticatedTenantContext } from "@/lib/tenant";

function currentSettings() {
  return {
    emailProvider: process.env.EMAIL_PROVIDER || "resend",
    emailFrom: process.env.EMAIL_FROM || "FieldBase <no-reply@fieldbaseapp.net>",
    stripeApiKey: process.env.STRIPE_SECRET_KEY ? "***configured***" : "⚠ missing",
    stripeConnectEnabled:
      String(process.env.STRIPE_CONNECT_ENABLED || "").trim() === "true",
    sessionSecretStatus: process.env.SESSION_SECRET ? "✓ Configured" : "⚠ Missing",
    lastHealthCheck: new Date().toISOString(),
  };
}

async function requireResolvedSuperAdmin(request) {
  const context = await getAuthenticatedTenantContext(request);
  if (!context?.authenticated || context.role !== "super_admin") {
    return Response.json(
      { success: false, error: "Forbidden — super admin only" },
      { status: 403 },
    );
  }
  return null;
}

export async function GET(request) {
  try {
    const denied = await requireResolvedSuperAdmin(request);
    if (denied) return denied;

    return Response.json({
      success: true,
      data: currentSettings(),
    });
  } catch (err) {
    console.error("[admin/system-settings] GET failed", err);
    return Response.json(
      { success: false, error: err.message || "Internal server error" },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  try {
    const denied = await requireResolvedSuperAdmin(request);
    if (denied) return denied;

    await request.json().catch(() => ({}));

    return Response.json({
      success: true,
      data: currentSettings(),
    });
  } catch (err) {
    console.error("[admin/system-settings] POST failed", err);
    return Response.json(
      { success: false, error: err.message || "Internal server error" },
      { status: 500 },
    );
  }
}
