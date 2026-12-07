import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath } from "@/lib/auth-redirect";
import { readCookieStoreSession } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";


/**
 * Legacy /admin entry — canonical platform console is /owner/overview.
 */
export default async function AdminPage() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);
  const role = String(session?.role || "").toLowerCase();

  if (!session || role !== "super_admin") {
    redirect(buildLoginRedirectPath("/owner/overview"));
  }

  redirect("/owner/overview");
}
