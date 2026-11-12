'use client';

import { formatAmount } from '@paygate/shared';
import type { ReactNode } from 'react';
import { describeStatus, formatDateTime, METHOD_LABEL } from '@/lib/format';
import type { Payment } from '@/lib/types';
import { PaymentActions } from './payment-actions';
import { Badge, type Column, DataTable, Mono } from './ui';

/** The payments table, shared by the overview and the payments page. */
export function PaymentsTable({
  payments,
  loading,
  error,
  empty,
  footer,
  onChanged,
}: {
  payments: Payment[];
  loading: boolean;
  error: string | null;
  empty: string;
  footer?: ReactNode;
  onChanged: () => void;
}) {
  const columns: Column<Payment>[] = [
    { header: 'Started', cell: (payment) => formatDateTime(payment.created_at) },
    {
      header: 'Amount',
      align: 'right',
      cell: (payment) => (
        <span className="font-medium tabular-nums">
          {formatAmount(payment.amount)}
          {payment.refund_status && (
            <span className="block text-xs font-normal text-slate-500">
              {formatAmount(payment.amount_refunded)} refunded
            </span>
          )}
        </span>
      ),
    },
    {
      header: 'Status',
      cell: (payment) => {
        const status = describeStatus(payment.status);
        return <Badge tone={status.tone}>{status.label}</Badge>;
      },
    },
    { header: 'Method', cell: (payment) => METHOD_LABEL[payment.method] },
    { header: 'Bank reference', cell: (payment) => <Mono>{payment.utr ?? '—'}</Mono> },
    { header: 'Payment', cell: (payment) => <Mono>{payment.id}</Mono> },
    {
      header: 'Actions',
      align: 'right',
      cell: (payment) => <PaymentActions payment={payment} onChanged={onChanged} />,
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={payments}
      loading={loading}
      error={error}
      empty={empty}
      footer={footer}
    />
  );
}
