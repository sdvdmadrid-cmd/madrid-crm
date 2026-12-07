import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath } from "@/lib/auth-redirect";
import { listEstimatesForTenant } from "@/lib/estimates-list-server";
import { normalizeAppRole } from "@/lib/access-control";
import EstimatesPageClient from "./EstimatesPageClient";
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function EstimatesPage() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/estimates"));
  }

  let initialList = null;
  try {
    initialList = await listEstimatesForTenant({
      tenantDbId: session.tenantDbId,
      role: normalizeAppRole(session.role),
      page: 1,
    });
  } catch (error) {
    console.error("[estimates/page] initial list prefetch failed", error);
  }

  return <EstimatesPageClient initialList={initialList} />;
}
