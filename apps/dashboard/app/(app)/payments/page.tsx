'use client';

import { useState } from 'react';
import { PaymentsTable } from '@/components/payments-table';
import { LoadMore, PageHeader } from '@/components/ui';
import { usePagedList } from '@/lib/hooks';
import type { Payment, PaymentStatus } from '@/lib/types';

const FILTERS: Array<{ label: string; status: PaymentStatus | null }> = [
  { label: 'All', status: null },
  { label: 'Needs checking', status: 'pending_verification' },
  { label: 'Received', status: 'captured' },
  { label: 'Awaiting payment', status: 'created' },
  { label: 'Failed', status: 'failed' },
  { label: 'Expired', status: 'expired' },
];

export default function PaymentsPage() {
  const [status, setStatus] = useState<PaymentStatus | null>(null);
  const payments = usePagedList<Payment>(status ? `/payments?status=${status}` : '/payments');

  return (
    <>
      <PageHeader
        title="Payments"
        description="Every attempt a customer has made to pay you. A payment counts as received only after you, or a bank statement, confirm the money arrived."
      />
      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-1.5">
        {FILTERS.map((filter) => (
          <button
            key={filter.label}
            type="button"
            aria-pressed={filter.status === status}
            onClick={() => setStatus(filter.status)}
            className={`rounded-full px-3 py-1 text-sm focus-visible:outline-2 focus-visible:outline-indigo-600 ${
              filter.status === status
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-950 dark:text-slate-300 dark:ring-slate-700'
            }`}
          >
            {filter.label}
          </button>
        ))}
      </div>
      <PaymentsTable
        payments={payments.items}
        loading={payments.loading}
        error={payments.error}
        empty="No payments here yet."
        onChanged={payments.reload}
        footer={
          payments.hasMore && (
            <LoadMore
              hasMore={payments.hasMore}
              loading={payments.loading}
              onClick={payments.loadMore}
            />
          )
        }
      />
    </>
  );
}
