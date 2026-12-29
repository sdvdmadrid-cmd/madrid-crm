import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath } from "@/lib/auth-redirect";
import { isPlatformFeatureEnabled } from "@/lib/platform-feature-flags";
import { readCookieStoreSession } from "@/lib/session-cookie";

export default async function CadLayout({ children }) {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/cad"));
  }

  const enabled = await isPlatformFeatureEnabled("feature_cad_2d", false);
  if (!enabled) {
    redirect("/dashboard?feature=cad-disabled");
  }

  return children;
}
