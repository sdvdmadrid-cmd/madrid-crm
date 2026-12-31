import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath, WORKER_PORTAL_HOME } from "@/lib/auth-redirect";
import { listInvoicesForTenant } from "@/lib/invoices-list-server";
import { canReadTenantData, isWorkerRole } from "@/lib/access-control";
import { resolveCachedSessionRole } from "@/lib/session-role";
import InvoicesPageClient from "./InvoicesPageClient";
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function InvoicesPage() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/invoices"));
  }

  const { role } = await resolveCachedSessionRole(session);
  if (isWorkerRole(role)) {
    redirect(WORKER_PORTAL_HOME);
  }

  let initialList = null;
  try {
    if (canReadTenantData(role)) {
      initialList = await listInvoicesForTenant({
        tenantDbId: session.tenantDbId,
        role,
        page: 1,
      });
    }
  } catch (error) {
    console.error("[invoices/page] initial list prefetch failed", error);
  }

  return <InvoicesPageClient initialList={initialList} />;
}
