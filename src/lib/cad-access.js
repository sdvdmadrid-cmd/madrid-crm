import { isPlatformFeatureEnabled } from "@/lib/platform-feature-flags";

export async function cadFeatureDisabledResponse() {
  const enabled = await isPlatformFeatureEnabled("feature_cad_2d", false);
  if (enabled) return null;
  return Response.json(
    { success: false, error: "CAD 2D is disabled" },
    { status: 404 },
  );
}
