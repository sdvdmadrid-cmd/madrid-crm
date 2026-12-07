import "server-only";

import { cookies } from "next/headers";
import { verifySessionToken } from "@/lib/auth";
import { readCookieStoreSession } from "@/lib/session-cookie";


export async function getSuperAdminSession() {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);
  if (!session || String(session.role || "").toLowerCase() !== "super_admin") {
    return null;
  }
  return session;
}
