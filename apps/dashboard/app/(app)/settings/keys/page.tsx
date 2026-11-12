'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  type Column,
  DataTable,
  ErrorNote,
  Mono,
  PageHeader,
  SecretReveal,
} from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useAction, useMode, useResource } from '@/lib/hooks';
import type { ApiKey } from '@/lib/types';

type CreatedKey = ApiKey & { key_secret: string };

export default function ApiKeysPage() {
  const { mode } = useMode();
  const keys = useResource<{ items: ApiKey[] }>('/api-keys');
  const action = useAction();
  const [created, setCreated] = useState<CreatedKey | null>(null);

  // A secret shown for one mode must not linger after switching to the other.
  useEffect(() => setCreated(null), [mode]);

  // The list holds keys of both modes; show the ones for the mode on screen.
  const visible = (keys.data?.items ?? []).filter((key) => key.mode === mode);

  async function create() {
    const key = await action.run(() =>
      api<CreatedKey>('/api-keys', { method: 'POST', body: { mode } }),
    );
    if (key) {
      setCreated(key);
      keys.reload();
    }
  }

  const columns: Column<ApiKey>[] = [
    { header: 'Key ID', cell: (key) => <Mono>{key.key_id}</Mono> },
    {
      header: 'Status',
      cell: (key) =>
        key.revoked_at ? <Badge tone="neutral">Revoked</Badge> : <Badge tone="good">Active</Badge>,
    },
    { header: 'Created', cell: (key) => formatDateTime(key.created_at) },
    {
      header: 'Last used',
      cell: (key) => (key.last_used_at ? formatDateTime(key.last_used_at) : 'Never'),
    },
    {
      header: 'Actions',
      align: 'right',
      cell: (key) =>
        key.revoked_at ? (
          '—'
        ) : (
          <Button
            variant="link"
            disabled={action.busy}
            onClick={async () => {
              if (
                window.confirm(
                  'Revoke this key? Anything still using it will stop working at once.',
                )
              ) {
                await action.run(() => api(`/api-keys/${key.id}`, { method: 'DELETE' }));
                keys.reload();
              }
            }}
          >
            Revoke
          </Button>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="API keys"
        description={`Your website’s server uses a key to create orders and read payments. These are your ${mode} keys. Keep the secret on your server; never put it in a web page or app.`}
        action={
          <Button onClick={create} disabled={action.busy}>
            Create {mode} key
          </Button>
        }
      />
      {created && (
        <div className="mb-6 space-y-2">
          <p className="text-sm">
            Key ID: <Mono>{created.key_id}</Mono>
          </p>
          <SecretReveal label="key secret" value={created.key_secret} />
        </div>
      )}
      <div className="mb-3">
        <ErrorNote>{action.error}</ErrorNote>
      </div>
      <DataTable
        columns={columns}
        rows={visible}
        loading={keys.loading}
        error={keys.error}
        empty={`No ${mode} keys yet.`}
      />
    </>
  );
}
