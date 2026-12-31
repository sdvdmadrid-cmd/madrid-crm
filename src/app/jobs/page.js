import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath, WORKER_PORTAL_HOME } from "@/lib/auth-redirect";
import { listJobsForTenant } from "@/lib/jobs-list-server";
import { canReadTenantData, isWorkerRole } from "@/lib/access-control";
import { resolveCachedSessionRole } from "@/lib/session-role";
import JobsPageClient from "./JobsPageClient";
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function JobsPage() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/jobs"));
  }

  const { role } = await resolveCachedSessionRole(session);
  if (isWorkerRole(role)) {
    redirect(WORKER_PORTAL_HOME);
  }

  let initialList = null;
  try {
    if (canReadTenantData(role)) {
      initialList = await listJobsForTenant({
        tenantDbId: session.tenantDbId,
        role,
        page: 1,
      });
    }
  } catch (error) {
    console.error("[jobs/page] initial list prefetch failed", error);
  }

  return <JobsPageClient initialList={initialList} />;
}
