import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath } from "@/lib/auth-redirect";
import { isPlatformFeatureEnabled } from "@/lib/platform-feature-flags";
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function WebsiteBuilderLayout({ children }) {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/website"));
  }

  const enabled = await isPlatformFeatureEnabled("feature_website_builder", true);
  if (!enabled) {
    redirect("/dashboard?feature=website-builder-disabled");
  }

  return children;
}
