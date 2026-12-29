import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken } from "@/lib/auth";
import { buildLoginRedirectPath } from "@/lib/auth-redirect";
import { listClientsForTenant } from "@/lib/clients-list-server";
import { normalizeAppRole } from "@/lib/access-control";
import ClientsPageClient from "./ClientsPageClient";
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function ClientsPage() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath("/clients"));
  }

  let initialList = null;
  try {
    initialList = await listClientsForTenant({
      tenantDbId: session.tenantDbId,
      role: normalizeAppRole(session.role),
      page: 1,
    });
  } catch (error) {
    console.error("[clients/page] initial list prefetch failed", error);
  }

  return <ClientsPageClient initialList={initialList} />;
}
