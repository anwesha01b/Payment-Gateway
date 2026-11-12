'use client';

import { formatAmount, isValidAmount, parseMajorUnits } from '@paygate/shared';
import { type FormEvent, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  type Column,
  CopyButton,
  DataTable,
  ErrorNote,
  Field,
  LoadMore,
  Mono,
  PageHeader,
} from '@/components/ui';
import { api } from '@/lib/api';
import { describeStatus, formatDateTime } from '@/lib/format';
import { useAction, usePagedList } from '@/lib/hooks';
import type { Order } from '@/lib/types';

const CHECKOUT_URL = (process.env.NEXT_PUBLIC_CHECKOUT_URL ?? 'http://localhost:3001').replace(
  /\/$/,
  '',
);

const linkFor = (order: Order) => `${CHECKOUT_URL}/pay/${order.id}`;

export default function OrdersPage() {
  const orders = usePagedList<Order>('/orders');
  const [created, setCreated] = useState<Order | null>(null);

  const columns: Column<Order>[] = [
    { header: 'Created', cell: (order) => formatDateTime(order.created_at) },
    {
      header: 'Amount',
      align: 'right',
      cell: (order) => (
        <span className="font-medium tabular-nums">{formatAmount(order.amount)}</span>
      ),
    },
    {
      header: 'Status',
      cell: (order) => {
        const status = describeStatus(order.status);
        return <Badge tone={status.tone}>{status.label}</Badge>;
      },
    },
    { header: 'Your reference', cell: (order) => order.receipt ?? '—' },
    { header: 'Expires', cell: (order) => formatDateTime(order.expires_at) },
    { header: 'Order', cell: (order) => <Mono>{order.id}</Mono> },
    {
      header: 'Payment link',
      align: 'right',
      cell: (order) =>
        order.status === 'created' || order.status === 'attempted' ? (
          <span className="flex justify-end gap-1">
            <CopyButton value={linkFor(order)} label="Copy link" />
            <a
              href={linkFor(order)}
              target="_blank"
              rel="noreferrer"
              className="px-1 py-0.5 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Open
            </a>
          </span>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Payment links"
        description="Create a link for an amount and send it to your customer. They pay straight into your bank account. Your own website can also create these through the API."
      />
      <CreateLink
        onCreated={(order) => {
          setCreated(order);
          orders.reload();
        }}
      />
      {created && (
        <Card className="mb-6 border-emerald-300 p-4 dark:border-emerald-800">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            Link created for {formatAmount(created.amount)}. Send it to your customer:
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 break-all text-sm select-all">{linkFor(created)}</code>
            <CopyButton value={linkFor(created)} />
          </div>
        </Card>
      )}
      <DataTable
        columns={columns}
        rows={orders.items}
        loading={orders.loading}
        error={orders.error}
        empty="No payment links yet. Create your first one above."
        footer={
          orders.hasMore && (
            <LoadMore hasMore={orders.hasMore} loading={orders.loading} onClick={orders.loadMore} />
          )
        }
      />
    </>
  );
}

const EXPIRY_OPTIONS = [
  { label: '30 minutes', seconds: 30 * 60 },
  { label: '1 day', seconds: 24 * 60 * 60 },
  { label: '7 days', seconds: 7 * 24 * 60 * 60 },
];

function CreateLink({ onCreated }: { onCreated: (order: Order) => void }) {
  const { busy, error, run } = useAction();
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState('');
  const [expiresIn, setExpiresIn] = useState(EXPIRY_OPTIONS[1]!.seconds);
  const paise = parseMajorUnits(amount);
  const valid = paise !== null && isValidAmount(paise);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const body = {
      amount: paise,
      expires_in: expiresIn,
      ...(receipt.trim() ? { receipt: receipt.trim() } : {}),
    };
    const order = await run(() => api<Order>('/orders', { method: 'POST', body }));
    if (order) {
      setAmount('');
      setReceipt('');
      onCreated(order);
    }
  }

  return (
    <Card className="mb-6 p-4">
      <form
        onSubmit={submit}
        className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto]"
      >
        <Field
          label="Amount (₹)"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="decimal"
          placeholder="1299.00"
          required
        />
        <Field
          label="Your reference (optional)"
          value={receipt}
          onChange={(event) => setReceipt(event.target.value)}
          maxLength={64}
          placeholder="INV-1001"
        />
        <div>
          <label
            htmlFor="expiry"
            className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200"
          >
            Valid for
          </label>
          <select
            id="expiry"
            value={expiresIn}
            onChange={(event) => setExpiresIn(Number(event.target.value))}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
          >
            {EXPIRY_OPTIONS.map((option) => (
              <option key={option.seconds} value={option.seconds}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={busy || !valid}>
          Create link
        </Button>
      </form>
      {amount !== '' && !valid && (
        <p className="mt-2 text-xs text-slate-500">Enter an amount between ₹1 and ₹1,00,00,000.</p>
      )}
      <div className="mt-2">
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Card>
  );
}
