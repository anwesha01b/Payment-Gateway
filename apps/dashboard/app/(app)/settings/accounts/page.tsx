'use client';

import { type FormEvent, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  type Column,
  DataTable,
  ErrorNote,
  Field,
  Mono,
  PageHeader,
  SelectField,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useResource } from '@/lib/hooks';
import type { ReceivingAccount } from '@/lib/types';

export default function ReceivingAccountsPage() {
  const accounts = useResource<{ items: ReceivingAccount[] }>('/receiving-accounts');
  const action = useAction();

  const change = async (request: () => Promise<unknown>) => {
    await action.run(request);
    accounts.reload();
  };

  const columns: Column<ReceivingAccount>[] = [
    {
      header: 'Account',
      cell: (account) => (
        <span>
          <span className="font-medium">{account.label}</span>{' '}
          {account.is_default && <Badge tone="good">Default</Badge>}
        </span>
      ),
    },
    { header: 'Type', cell: (account) => (account.type === 'upi' ? 'UPI ID' : 'Bank account') },
    {
      header: 'Details',
      cell: (account) =>
        account.type === 'upi' ? (
          <Mono>{account.vpa}</Mono>
        ) : (
          <Mono>
            ••••{account.account_number_last4} · {account.ifsc}
          </Mono>
        ),
    },
    { header: 'Name shown to customers', cell: (account) => account.payee_name },
    {
      header: 'Actions',
      align: 'right',
      cell: (account) => (
        <span className="flex justify-end gap-1">
          {!account.is_default && (
            <Button
              variant="link"
              disabled={action.busy}
              onClick={() =>
                change(() => api(`/receiving-accounts/${account.id}/default`, { method: 'POST' }))
              }
            >
              Make default
            </Button>
          )}
          <Button
            variant="link"
            disabled={action.busy}
            onClick={() => {
              if (window.confirm(`Stop receiving payments into ${account.label}?`)) {
                void change(() => api(`/receiving-accounts/${account.id}`, { method: 'DELETE' }));
              }
            }}
          >
            Remove
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Receiving accounts"
        description="Where your customers’ money goes: your own UPI ID or bank account. Live payments need one. Test payments never use them."
      />
      <AddAccount onAdded={accounts.reload} />
      <div className="mb-3">
        <ErrorNote>{action.error}</ErrorNote>
      </div>
      <DataTable
        columns={columns}
        rows={accounts.data?.items ?? []}
        loading={accounts.loading}
        error={accounts.error}
        empty="No receiving accounts yet. Add one above to accept live payments."
      />
    </>
  );
}

function AddAccount({ onAdded }: { onAdded: () => void }) {
  const { busy, error, run } = useAction();
  const [type, setType] = useState<'upi' | 'bank_account'>('upi');
  const [payeeName, setPayeeName] = useState('');
  const [vpa, setVpa] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const body =
      type === 'upi'
        ? { type, payee_name: payeeName, vpa }
        : { type, payee_name: payeeName, account_number: accountNumber, ifsc };
    const added = await run(() => api('/receiving-accounts', { method: 'POST', body }));
    if (added) {
      setVpa('');
      setAccountNumber('');
      setIfsc('');
      onAdded();
    }
  }

  return (
    <Card className="mb-6 p-4">
      <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField
          label="Type"
          value={type}
          onChange={(event) => setType(event.target.value as 'upi' | 'bank_account')}
        >
          <option value="upi">UPI ID</option>
          <option value="bank_account">Bank account</option>
        </SelectField>
        <Field
          label="Account holder name"
          value={payeeName}
          onChange={(event) => setPayeeName(event.target.value)}
          required
          maxLength={100}
        />
        {type === 'upi' ? (
          <Field
            label="UPI ID"
            value={vpa}
            onChange={(event) => setVpa(event.target.value)}
            placeholder="yourshop@okhdfcbank"
            required
          />
        ) : (
          <>
            <Field
              label="Account number"
              value={accountNumber}
              onChange={(event) => setAccountNumber(event.target.value)}
              inputMode="numeric"
              autoComplete="off"
              required
            />
            <Field
              label="IFSC"
              value={ifsc}
              onChange={(event) => setIfsc(event.target.value)}
              placeholder="HDFC0001234"
              required
            />
          </>
        )}
        <Button type="submit" disabled={busy}>
          Add account
        </Button>
      </form>
      <div className="mt-2">
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Card>
  );
}
