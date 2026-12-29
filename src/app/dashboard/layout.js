import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifySessionToken } from '@/lib/auth';
import { readCookieStoreSession } from "@/lib/session-cookie";


export default async function DashboardLayout({ children }) {
  const cookieStore = await cookies();
  const token = readCookieStoreSession(cookieStore);
  const session = verifySessionToken(token);

  // Redirect super_admin to Owner Command Center
  if (session && String(session.role || '').toLowerCase() === 'super_admin') {
    redirect('/owner/overview');
  }

  return <>{children}</>;
}
