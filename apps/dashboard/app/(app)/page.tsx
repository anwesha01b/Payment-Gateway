'use client';

import { formatAmount } from '@paygate/shared';
import Link from 'next/link';
import { PaymentsTable } from '@/components/payments-table';
import { Card, ErrorNote, PageHeader } from '@/components/ui';
import { usePagedList, useResource } from '@/lib/hooks';
import type { Payment, Summary } from '@/lib/types';

export default function OverviewPage() {
  const summary = useResource<Summary>('/dashboard/summary');
  const toCheck = usePagedList<Payment>('/payments?status=pending_verification');

  const refresh = () => {
    summary.reload();
    toCheck.reload();
  };
  const totals = summary.data;

  return (
    <>
      <PageHeader title="Overview" />
      <ErrorNote>{summary.error}</ErrorNote>

      <div className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={`Received, last ${totals?.window_days ?? 30} days`}
          value={totals && formatAmount(totals.captured.amount)}
          detail={
            totals &&
            `${totals.captured.count} ${totals.captured.count === 1 ? 'payment' : 'payments'}`
          }
        />
        <Stat
          label="Needs checking"
          value={totals && String(totals.pending_verification.count)}
          detail={totals && `${formatAmount(totals.pending_verification.amount)} claimed as paid`}
          highlight={Boolean(totals && totals.pending_verification.count > 0)}
        />
        <Stat
          label="Open payment links"
          value={totals && String(totals.open_orders.count)}
          detail={totals && `${formatAmount(totals.open_orders.amount)} awaited`}
        />
        <Stat
          label="Refunds to send"
          value={totals && String(totals.pending_refunds.count)}
          detail={totals && formatAmount(totals.pending_refunds.amount)}
          highlight={Boolean(totals && totals.pending_refunds.count > 0)}
        />
      </div>

      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Payments to check
        </h2>
        <Link
          href="/payments"
          className="text-sm text-indigo-600 hover:underline dark:text-indigo-400"
        >
          All payments
        </Link>
      </div>
      <p className="mb-3 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
        These customers say they have paid. Look for each amount in your bank account, then mark it
        as received or not. Matching a bank statement does this for many payments at once.
      </p>
      <PaymentsTable
        payments={toCheck.items}
        loading={toCheck.loading}
        error={toCheck.error}
        empty="Nothing is waiting for you to check."
        onChanged={refresh}
      />
    </>
  );
}

function Stat({
  label,
  value,
  detail,
  highlight = false,
}: {
  label: string;
  value: string | null;
  detail: string | null;
  highlight?: boolean;
}) {
  return (
    <Card className={`p-4 ${highlight ? 'border-amber-300 dark:border-amber-700' : ''}`}>
      <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
        {value ?? '—'}
      </p>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{detail ?? ' '}</p>
    </Card>
  );
}
