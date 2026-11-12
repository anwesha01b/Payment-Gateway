'use client';

import { type FormEvent, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  type Column,
  DataTable,
  ErrorNote,
  Field,
  LoadMore,
  Mono,
  PageHeader,
  SecretReveal,
} from '@/components/ui';
import { api } from '@/lib/api';
import { describeDeliveryStatus, formatDateTime } from '@/lib/format';
import { useAction, useMode, usePagedList, useResource } from '@/lib/hooks';
import type { WebhookDelivery, WebhookEndpoint } from '@/lib/types';

type CreatedEndpoint = WebhookEndpoint & { secret: string };

export default function WebhooksPage() {
  const { mode } = useMode();
  const endpoints = useResource<{ items: WebhookEndpoint[] }>('/webhook-endpoints');
  const action = useAction();
  const [created, setCreated] = useState<CreatedEndpoint | null>(null);
  const [inspecting, setInspecting] = useState<string | null>(null);

  // What was opened or revealed for one mode must not linger in the other.
  useEffect(() => {
    setCreated(null);
    setInspecting(null);
  }, [mode]);

  const visible = (endpoints.data?.items ?? []).filter((endpoint) => endpoint.mode === mode);
  const change = async (request: () => Promise<unknown>) => {
    await action.run(request);
    endpoints.reload();
  };

  const columns: Column<WebhookEndpoint>[] = [
    {
      header: 'URL',
      cell: (endpoint) => (
        <span className="block max-w-72 truncate" title={endpoint.url}>
          {endpoint.url}
        </span>
      ),
    },
    {
      header: 'Status',
      cell: (endpoint) =>
        endpoint.enabled ? <Badge tone="good">On</Badge> : <Badge tone="neutral">Off</Badge>,
    },
    {
      header: 'Events',
      cell: (endpoint) =>
        endpoint.events.includes('*') ? 'All events' : endpoint.events.join(', '),
    },
    {
      header: 'Actions',
      align: 'right',
      cell: (endpoint) => (
        <span className="flex justify-end gap-1">
          <Button
            variant="link"
            onClick={() => setInspecting(inspecting === endpoint.id ? null : endpoint.id)}
          >
            {inspecting === endpoint.id ? 'Hide log' : 'Delivery log'}
          </Button>
          <Button
            variant="link"
            disabled={action.busy}
            onClick={() =>
              change(() =>
                api(`/webhook-endpoints/${endpoint.id}`, {
                  method: 'PATCH',
                  body: { enabled: !endpoint.enabled },
                }),
              )
            }
          >
            Turn {endpoint.enabled ? 'off' : 'on'}
          </Button>
          <Button
            variant="link"
            disabled={action.busy}
            onClick={() => {
              if (window.confirm('Delete this endpoint and its delivery log?')) {
                void change(() => api(`/webhook-endpoints/${endpoint.id}`, { method: 'DELETE' }));
              }
            }}
          >
            Delete
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Webhooks"
        description={`PayGate calls these addresses on your server whenever something happens, such as a payment being received. These are your ${mode} endpoints.`}
      />
      <AddEndpoint
        onAdded={(endpoint) => {
          setCreated(endpoint);
          endpoints.reload();
        }}
      />
      {created && (
        <div className="mb-6">
          <SecretReveal label="signing secret" value={created.secret} />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Your server uses it to check that a webhook really came from PayGate.
          </p>
        </div>
      )}
      <div className="mb-3">
        <ErrorNote>{action.error}</ErrorNote>
      </div>
      <DataTable
        columns={columns}
        rows={visible}
        loading={endpoints.loading}
        error={endpoints.error}
        empty={`No ${mode} webhook endpoints yet.`}
      />
      {inspecting && <DeliveryLog endpointId={inspecting} />}
    </>
  );
}

function AddEndpoint({ onAdded }: { onAdded: (endpoint: CreatedEndpoint) => void }) {
  const { mode } = useMode();
  const { busy, error, run } = useAction();
  const [url, setUrl] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const endpoint = await run(() =>
      api<CreatedEndpoint>('/webhook-endpoints', { method: 'POST', body: { mode, url } }),
    );
    if (endpoint) {
      setUrl('');
      onAdded(endpoint);
    }
  }

  return (
    <Card className="mb-6 p-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <Field
            label="Address on your server"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://yourshop.example/paygate/webhook"
            required
            hint={mode === 'live' ? 'Must start with https://' : undefined}
          />
        </div>
        <Button type="submit" disabled={busy} className={mode === 'live' ? 'mb-5' : ''}>
          Add endpoint
        </Button>
      </form>
      <div className="mt-2">
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Card>
  );
}

function DeliveryLog({ endpointId }: { endpointId: string }) {
  const deliveries = usePagedList<WebhookDelivery>(`/webhook-endpoints/${endpointId}/deliveries`);
  const retry = useAction();

  const columns: Column<WebhookDelivery>[] = [
    { header: 'Event', cell: (delivery) => <Mono>{delivery.event_type}</Mono> },
    {
      header: 'Status',
      cell: (delivery) => {
        const status = describeDeliveryStatus(delivery.status);
        return <Badge tone={status.tone}>{status.label}</Badge>;
      },
    },
    { header: 'Attempts', align: 'right', cell: (delivery) => delivery.attempts },
    {
      header: 'Last answer',
      cell: (delivery) =>
        delivery.last_error ??
        (delivery.last_response_code ? `Status ${delivery.last_response_code}` : '—'),
    },
    { header: 'Last tried', cell: (delivery) => formatDateTime(delivery.last_attempt_at) },
    {
      header: 'Next try',
      cell: (delivery) =>
        delivery.next_attempt_at ? formatDateTime(delivery.next_attempt_at) : '—',
    },
    {
      header: 'Actions',
      align: 'right',
      cell: (delivery) =>
        delivery.status === 'succeeded' ? (
          '—'
        ) : (
          <Button
            variant="link"
            disabled={retry.busy}
            onClick={async () => {
              await retry.run(() =>
                api(`/webhook-deliveries/${delivery.id}/retry`, { method: 'POST' }),
              );
              deliveries.reload();
            }}
          >
            Send again
          </Button>
        ),
    },
  ];

  return (
    <div className="mt-6">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Delivery log</h2>
        <Button variant="link" onClick={deliveries.reload}>
          Refresh
        </Button>
      </div>
      <div className="mb-3">
        <ErrorNote>{retry.error}</ErrorNote>
      </div>
      <DataTable
        columns={columns}
        rows={deliveries.items}
        loading={deliveries.loading}
        error={deliveries.error}
        empty="Nothing has been sent to this endpoint yet."
        footer={
          deliveries.hasMore && (
            <LoadMore
              hasMore={deliveries.hasMore}
              loading={deliveries.loading}
              onClick={deliveries.loadMore}
            />
          )
        }
      />
    </div>
  );
}
