'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { formatTimeLeft } from '@/lib/view';

export function Button({
  children,
  variant = 'primary',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' }) {
  const styles =
    variant === 'primary'
      ? 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300 dark:disabled:bg-indigo-900'
      : 'border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800';
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex w-full items-center justify-center rounded-lg px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed ${styles} ${props.className ?? ''}`}
    >
      {children}
    </button>
  );
}

/** A value the customer has to type into their banking app, with a button to copy it. */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be refused (e.g. inside some embedded frames).
      // The value stays visible and selectable, so nothing more is needed.
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
        <dd className="truncate font-mono text-sm text-slate-900 select-all dark:text-slate-100">
          {value}
        </dd>
      </div>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy ${label}`}
        className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-indigo-400 dark:hover:bg-slate-800"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/** Live countdown to the order's deadline. */
export function Countdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="tabular-nums">{formatTimeLeft(expiresAt, now)}</span>;
}

type Tone = 'info' | 'warning' | 'error';

const TONES: Record<Tone, string> = {
  info: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-100',
  warning:
    'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100',
  error:
    'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100',
};

export function Notice({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-lg border px-3 py-2 text-sm ${TONES[tone]}`}
    >
      {children}
    </p>
  );
}

/** The large icon at the top of a result screen. */
export function StatusIcon({ kind }: { kind: 'success' | 'waiting' | 'stopped' }) {
  const styles = {
    success: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400',
    waiting: 'bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-400',
    stopped: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
  }[kind];
  const path = {
    success: 'M5 13l4 4L19 7',
    waiting: 'M12 6v6l4 2',
    stopped: 'M6 6l12 12M18 6L6 18',
  }[kind];
  return (
    <div className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${styles}`}>
      <svg
        viewBox="0 0 24 24"
        className={`h-7 w-7 ${kind === 'waiting' ? 'animate-pulse' : ''}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {kind === 'waiting' && <circle cx="12" cy="12" r="9" />}
        <path d={path} />
      </svg>
    </div>
  );
}
