'use client';

import { formatAmount } from '@paygate/shared';
import { type FormEvent, useState } from 'react';
import { DialogButtons } from '@/components/payment-actions';
import {
  Badge,
  Button,
  type Column,
  DataTable,
  Dialog,
  ErrorNote,
  Field,
  LoadMore,
  Mono,
  PageHeader,
} from '@/components/ui';
import { api } from '@/lib/api';
import { describeRefundStatus, formatDateTime } from '@/lib/format';
import { useAction, usePagedList } from '@/lib/hooks';
import type { Refund } from '@/lib/types';

export default function RefundsPage() {
  const refunds = usePagedList<Refund>('/refunds');
  const [sending, setSending] = useState<Refund | null>(null);
  const cancel = useAction();

  const columns: Column<Refund>[] = [
    { header: 'Recorded', cell: (refund) => formatDateTime(refund.created_at) },
    {
      header: 'Amount',
      align: 'right',
      cell: (refund) => (
        <span className="font-medium tabular-nums">{formatAmount(refund.amount)}</span>
      ),
    },
    {
      header: 'Status',
      cell: (refund) => {
        const status = describeRefundStatus(refund.status);
        return <Badge tone={status.tone}>{status.label}</Badge>;
      },
    },
    { header: 'Bank reference', cell: (refund) => <Mono>{refund.utr ?? '—'}</Mono> },
    { header: 'Payment', cell: (refund) => <Mono>{refund.payment_id}</Mono> },
    {
      header: 'Actions',
      align: 'right',
      cell: (refund) =>
        refund.status === 'pending' ? (
          <span className="flex justify-end gap-1">
            <Button variant="link" onClick={() => setSending(refund)}>
              Mark as sent
            </Button>
            <Button
              variant="link"
              disabled={cancel.busy}
              onClick={async () => {
                await cancel.run(() => api(`/refunds/${refund.id}/cancel`, { method: 'POST' }));
                refunds.reload();
              }}
            >
              Cancel
            </Button>
          </span>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Refunds"
        description="PayGate never holds your money, so you send each refund from your own bank. Record refunds from the Payments page; mark them here once sent."
      />
      <div className="mb-3">
        <ErrorNote>{cancel.error}</ErrorNote>
      </div>
      <DataTable
        columns={columns}
        rows={refunds.items}
        loading={refunds.loading}
        error={refunds.error}
        empty="No refunds recorded."
        footer={
          refunds.hasMore && (
            <LoadMore
              hasMore={refunds.hasMore}
              loading={refunds.loading}
              onClick={refunds.loadMore}
            />
          )
        }
      />
      {sending && (
        <MarkSentDialog
          refund={sending}
          onClose={() => setSending(null)}
          onDone={() => {
            setSending(null);
            refunds.reload();
          }}
        />
      )}
    </>
  );
}

function MarkSentDialog({
  refund,
  onClose,
  onDone,
}: {
  refund: Refund;
  onClose: () => void;
  onDone: () => void;
}) {
  const { busy, error, run } = useAction();
  const [utr, setUtr] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await run(() =>
      api(`/refunds/${refund.id}/processed`, { method: 'POST', body: { utr: utr.trim() } }),
    );
    if (result) {
      onDone();
    }
  }

  return (
    <Dialog title="Mark refund as sent" open onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Confirm that you have sent {formatAmount(refund.amount)} back to the customer from your
          bank.
        </p>
        <Field
          label="Bank reference of the refund"
          value={utr}
          onChange={(event) => setUtr(event.target.value)}
          placeholder="512345678901"
          required
          hint="The UTR your bank shows for the transfer you sent."
        />
        <ErrorNote>{error}</ErrorNote>
        <DialogButtons busy={busy} onClose={onClose} submitLabel="Mark as sent" />
      </form>
    </Dialog>
  );
}
