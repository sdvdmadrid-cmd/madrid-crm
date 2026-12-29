import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath } from "@/lib/auth-redirect";
import { readCookieStoreSession } from "@/lib/session-cookie";


export const dynamic = "force-dynamic";

export default async function PlatformFeedbackRedirectPage() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/owner/support"));
  }

  const role = String(session.role || "").toLowerCase();
  if (role !== "super_admin") {
    redirect("/dashboard");
  }

  redirect("/owner/support");
}
