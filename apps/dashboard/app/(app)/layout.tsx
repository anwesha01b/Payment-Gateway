import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { callBackend, MODE_COOKIE, readMode, SESSION_COOKIE } from '@/lib/server/backend';

/** Every page in this group requires a signed-in merchant. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) {
    redirect('/login');
  }
  const response = await callBackend('/auth/me', { token });
  if (!response.ok) {
    redirect('/login');
  }
  const merchant = (await response.json()) as { name: string };

  return (
    <Shell merchantName={merchant.name} initialMode={readMode(jar.get(MODE_COOKIE)?.value)}>
      {children}
    </Shell>
  );
}
