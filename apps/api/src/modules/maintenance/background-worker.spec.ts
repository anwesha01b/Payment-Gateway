import type { AppConfig } from '../../config/env.js';
import type { WebhookDeliveryService } from '../webhooks/webhook-delivery.service.js';
import type { WebhookDispatcherService } from '../webhooks/webhook-dispatcher.service.js';
import { BackgroundWorker } from './background-worker.js';
import type { ExpiryService } from './expiry.service.js';

function createWorker(enabled: boolean) {
  const dispatcher = { runOnce: vi.fn().mockResolvedValue(0) };
  const delivery = { runOnce: vi.fn().mockResolvedValue(0) };
  const expiry = {
    expireOrders: vi.fn().mockResolvedValue(0),
    purgeIdempotencyKeys: vi.fn().mockResolvedValue(0),
  };
  const worker = new BackgroundWorker(
    { WORKERS_ENABLED: enabled, WORKER_POLL_INTERVAL_MS: 5 } as AppConfig,
    dispatcher as unknown as WebhookDispatcherService,
    delivery as unknown as WebhookDeliveryService,
    expiry as unknown as ExpiryService,
  );
  return { worker, dispatcher, delivery, expiry };
}

describe('BackgroundWorker', () => {
  it('runs every job at start-up and keeps repeating the frequent ones', async () => {
    const { worker, dispatcher, delivery, expiry } = createWorker(true);
    worker.onApplicationBootstrap();
    try {
      await vi.waitFor(() => expect(dispatcher.runOnce.mock.calls.length).toBeGreaterThan(2));
      expect(delivery.runOnce).toHaveBeenCalled();
      expect(expiry.expireOrders).toHaveBeenCalled();
      expect(expiry.purgeIdempotencyKeys).toHaveBeenCalledTimes(1);
    } finally {
      await worker.onApplicationShutdown();
    }
  });

  it('keeps going after a job throws', async () => {
    const { worker, dispatcher } = createWorker(true);
    dispatcher.runOnce.mockRejectedValueOnce(new Error('database unavailable'));
    worker.onApplicationBootstrap();
    try {
      await vi.waitFor(() => expect(dispatcher.runOnce.mock.calls.length).toBeGreaterThan(2));
    } finally {
      await worker.onApplicationShutdown();
    }
  });

  it('stops for good on shutdown, after letting a running job finish', async () => {
    const { worker, dispatcher } = createWorker(true);
    let finish: () => void = () => undefined;
    let finished = false;
    dispatcher.runOnce.mockImplementationOnce(
      () =>
        new Promise<number>((resolve) => {
          finish = () => {
            finished = true;
            resolve(0);
          };
        }),
    );
    worker.onApplicationBootstrap();
    await vi.waitFor(() => expect(dispatcher.runOnce).toHaveBeenCalledTimes(1));

    const shutdown = worker.onApplicationShutdown();
    finish();
    await shutdown;

    expect(finished).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(dispatcher.runOnce).toHaveBeenCalledTimes(1);
  });

  it('does nothing when workers are disabled', async () => {
    const { worker, dispatcher } = createWorker(false);
    worker.onApplicationBootstrap();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(dispatcher.runOnce).not.toHaveBeenCalled();
    await worker.onApplicationShutdown();
  });
});
