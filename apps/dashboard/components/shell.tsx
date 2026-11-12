'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { session } from '@/lib/api';
import { ModeProvider, useMode } from '@/lib/hooks';
import type { Mode } from '@/lib/types';

const NAVIGATION = [
  {
    heading: 'Money',
    links: [
      { href: '/', label: 'Overview' },
      { href: '/payments', label: 'Payments' },
      { href: '/orders', label: 'Payment links' },
      { href: '/refunds', label: 'Refunds' },
      { href: '/reconciliation', label: 'Match bank statement' },
    ],
  },
  {
    heading: 'Setup',
    links: [
      { href: '/settings/accounts', label: 'Receiving accounts' },
      { href: '/settings/keys', label: 'API keys' },
      { href: '/settings/webhooks', label: 'Webhooks' },
    ],
  },
];

/** The frame around every signed-in page: navigation, mode switch and sign-out. */
export function Shell({
  merchantName,
  initialMode,
  children,
}: {
  merchantName: string;
  initialMode: Mode;
  children: ReactNode;
}) {
  return (
    <ModeProvider initial={initialMode}>
      <div className="mx-auto flex min-h-dvh max-w-7xl flex-col md:flex-row">
        <aside className="border-b border-slate-200 p-4 md:w-60 md:shrink-0 md:border-r md:border-b-0 dark:border-slate-800">
          <p className="text-lg font-semibold text-slate-900 dark:text-white">PayGate</p>
          <p className="truncate text-sm text-slate-500 dark:text-slate-400">{merchantName}</p>
          <ModeSwitch />
          <Navigation />
          <SignOut />
        </aside>
        <main className="min-w-0 flex-1 p-4 md:p-8">
          <ModeBanner />
          {children}
        </main>
      </div>
    </ModeProvider>
  );
}

function ModeSwitch() {
  const { mode, setMode } = useMode();
  return (
    <div
      role="group"
      aria-label="Data shown"
      className="my-4 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
    >
      {(['test', 'live'] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={mode === option}
          onClick={() => setMode(option)}
          className={`rounded-md px-2 py-1 text-sm font-medium capitalize focus-visible:outline-2 focus-visible:outline-indigo-600 ${
            mode === option
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
          }`}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function ModeBanner() {
  const { mode } = useMode();
  if (mode !== 'test') {
    return null;
  }
  return (
    <p className="mb-6 rounded-lg bg-amber-100 px-3 py-1.5 text-center text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      Test mode: this is practice data and no real money moves. Switch to Live for real payments.
    </p>
  );
}

function Navigation() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="space-y-4">
      {NAVIGATION.map((group) => (
        <div key={group.heading}>
          <p className="mb-1 px-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
            {group.heading}
          </p>
          <ul className="flex flex-wrap gap-1 md:block md:space-y-0.5">
            {group.links.map((link) => {
              const current = pathname === link.href;
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={current ? 'page' : undefined}
                    className={`block rounded-md px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                      current
                        ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SignOut() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        await session.signOut().catch(() => undefined);
        router.replace('/login');
      }}
      className="mt-6 rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800"
    >
      Sign out
    </button>
  );
}
