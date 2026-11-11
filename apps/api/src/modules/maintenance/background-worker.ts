import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.js';
import { WebhookDeliveryService } from '../webhooks/webhook-delivery.service.js';
import { WebhookDispatcherService } from '../webhooks/webhook-dispatcher.service.js';
import { ExpiryService } from './expiry.service.js';

interface Job {
  name: string;
  /** Wait between runs, in poll intervals. */
  every: number;
  /** Returns how many items it handled. */
  run: () => Promise<number>;
}

/** A job that handled this many items probably has more waiting, so it runs again at once. */
const BUSY_THRESHOLD = 20;

/**
 * Runs the background jobs in this process, on a timer.
 *
 * Each job claims its work from the database with row locks, so any number of
 * instances can run this safely; none needs to be "the" worker. Instances that
 * should only serve requests set WORKERS_ENABLED=false.
 */
@Injectable()
export class BackgroundWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(BackgroundWorker.name);
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly running = new Set<Promise<void>>();
  private stopped = false;

  private readonly jobs: Job[];

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    dispatcher: WebhookDispatcherService,
    delivery: WebhookDeliveryService,
    expiry: ExpiryService,
  ) {
    this.jobs = [
      { name: 'dispatch webhooks', every: 1, run: () => dispatcher.runOnce() },
      { name: 'deliver webhooks', every: 1, run: () => delivery.runOnce() },
      { name: 'expire orders', every: 15, run: () => expiry.expireOrders() },
      { name: 'purge idempotency keys', every: 3600, run: () => expiry.purgeIdempotencyKeys() },
    ];
  }

  onApplicationBootstrap(): void {
    if (!this.config.WORKERS_ENABLED) {
      this.logger.log('Background jobs are disabled in this process');
      return;
    }
    for (const job of this.jobs) {
      this.schedule(job, 0);
    }
  }

  /** Stops scheduling and waits for jobs already running, so none is cut off mid-write. */
  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    await Promise.all(this.running);
  }

  // Each job schedules its own next run only after finishing, so a slow run can
  // never overlap with the next one.
  private schedule(job: Job, delayMs: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      const run = this.runJob(job).finally(() => this.running.delete(run));
      this.running.add(run);
    }, delayMs);
    this.timers.add(timer);
  }

  private async runJob(job: Job): Promise<void> {
    let handled = 0;
    try {
      handled = await job.run();
    } catch (error) {
      // A failed run is logged and retried on the next tick; it must not stop the loop.
      this.logger.error(
        `Background job "${job.name}" failed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
    if (!this.stopped) {
      const idleDelay = job.every * this.config.WORKER_POLL_INTERVAL_MS;
      this.schedule(job, handled >= BUSY_THRESHOLD ? 0 : idleDelay);
    }
  }
}
