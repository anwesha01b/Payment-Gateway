import { Injectable, Logger } from '@nestjs/common';
import { EncryptionService } from '../../common/crypto/encryption.service.js';
import {
  type Event,
  type WebhookDelivery,
  WebhookDeliveryStatus,
  type WebhookEndpoint,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { MAX_DELIVERY_ATTEMPTS, nextAttemptAt } from './retry-schedule.js';
import { WebhookHttpClient } from './webhook-http-client.js';
import { SIGNATURE_HEADER, signWebhook } from './webhook-signature.js';

type ClaimedDelivery = WebhookDelivery & { event: Event; endpoint: WebhookEndpoint };

const BATCH_SIZE = 20;
/**
 * A claimed delivery is hidden from other workers for this long. If the worker
 * dies mid-request, the delivery becomes visible again afterwards and is retried.
 */
const LEASE_MS = 60_000;
const MAX_ERROR_LENGTH = 300;

/** Second half of webhook delivery: sends pending deliveries and schedules retries. */
@Injectable()
export class WebhookDeliveryService {
  private readonly logger = new Logger(WebhookDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly http: WebhookHttpClient,
  ) {}

  /** Returns the number of deliveries attempted. */
  async runOnce(now = new Date()): Promise<number> {
    const deliveries = await this.claimDue(now);
    await Promise.all(deliveries.map((delivery) => this.attempt(delivery)));
    return deliveries.length;
  }

  /**
   * Takes due deliveries for this worker. The claim is a short transaction of
   * its own: holding a database transaction open across slow HTTP calls would
   * tie up connections, so the claim is recorded as a lease instead.
   */
  private claimDue(now: Date): Promise<ClaimedDelivery[]> {
    return this.prisma.$transaction(async (tx) => {
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM webhook_deliveries
        WHERE status = 'pending' AND next_attempt_at <= ${now}
        ORDER BY next_attempt_at
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED`;
      if (due.length === 0) {
        return [];
      }
      const ids = due.map((row) => row.id);
      await tx.webhookDelivery.updateMany({
        where: { id: { in: ids } },
        data: {
          attempts: { increment: 1 },
          lastAttemptAt: now,
          nextAttemptAt: new Date(now.getTime() + LEASE_MS),
        },
      });
      return tx.webhookDelivery.findMany({
        where: { id: { in: ids } },
        include: { event: true, endpoint: true },
      });
    });
  }

  private async attempt(delivery: ClaimedDelivery): Promise<void> {
    const { event, endpoint } = delivery;
    if (!endpoint.enabled) {
      await this.finish(delivery, { failure: 'The endpoint is disabled', final: true });
      return;
    }

    const body = JSON.stringify({
      id: event.id,
      type: event.type,
      mode: event.mode,
      created_at: event.createdAt.toISOString(),
      data: event.payload,
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const secret = this.encryption.decrypt(endpoint.secretEncrypted);

    try {
      const response = await this.http.post(endpoint.url, body, {
        'content-type': 'application/json',
        'user-agent': 'PayGate-Webhooks/1.0',
        [SIGNATURE_HEADER]: signWebhook(secret, body, timestamp),
        // The same event id on every retry lets the receiver ignore duplicates.
        'paygate-event-id': event.id,
        'paygate-event-type': event.type,
        'paygate-delivery-id': delivery.id,
      });
      const succeeded = response.status >= 200 && response.status < 300;
      await this.finish(delivery, {
        responseCode: response.status,
        failure: succeeded ? undefined : `The endpoint answered with status ${response.status}`,
      });
    } catch (error) {
      await this.finish(delivery, { failure: describe(error) });
    }
  }

  private async finish(
    delivery: ClaimedDelivery,
    result: { responseCode?: number; failure?: string; final?: boolean },
  ): Promise<void> {
    const retryAt = result.final ? null : nextAttemptAt(delivery.attempts, new Date());
    const status =
      result.failure === undefined
        ? WebhookDeliveryStatus.succeeded
        : retryAt
          ? WebhookDeliveryStatus.pending
          : WebhookDeliveryStatus.failed;

    if (status === WebhookDeliveryStatus.failed) {
      this.logger.warn(
        `Gave up on webhook delivery ${delivery.id} after ${delivery.attempts} of ${MAX_DELIVERY_ATTEMPTS} attempts: ${result.failure}`,
      );
    }
    await this.prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status,
        nextAttemptAt: status === WebhookDeliveryStatus.pending ? retryAt : null,
        lastResponseCode: result.responseCode ?? null,
        lastError: result.failure?.slice(0, MAX_ERROR_LENGTH) ?? null,
      },
    });
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    return error.name === 'TimeoutError' ? 'The endpoint did not answer in time' : error.message;
  }
  return String(error);
}
