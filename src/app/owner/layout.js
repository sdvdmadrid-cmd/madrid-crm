import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import OwnerShell from '@/components/owner/OwnerShell';
import { verifySessionToken } from '@/lib/auth';
import { LOGOUT_GUARD_COOKIE } from '@/lib/auth-logout-guard.js';
import { buildLoginRedirectPath } from '@/lib/auth-redirect';
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function OwnerLayout({ children }) {
  const cookieStore = await cookies();

  if (cookieStore.get(LOGOUT_GUARD_COOKIE)?.value === '1') {
    redirect('/login');
  }

  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  if (!session) {
    redirect(buildLoginRedirectPath('/owner/overview'));
  }

  if (String(session.role || '').toLowerCase() !== 'super_admin') {
    redirect('/dashboard');
  }

  return <OwnerShell>{children}</OwnerShell>;
}
