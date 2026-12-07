import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath } from "@/lib/auth-redirect";
import { listInvoicesForTenant } from "@/lib/invoices-list-server";
import { normalizeAppRole } from "@/lib/access-control";
import InvoicesPageClient from "./InvoicesPageClient";
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function InvoicesPage() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/invoices"));
  }

  let initialList = null;
  try {
    initialList = await listInvoicesForTenant({
      tenantDbId: session.tenantDbId,
      role: normalizeAppRole(session.role),
      page: 1,
    });
  } catch (error) {
    console.error("[invoices/page] initial list prefetch failed", error);
  }

  return <InvoicesPageClient initialList={initialList} />;
}
