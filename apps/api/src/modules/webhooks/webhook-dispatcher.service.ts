import { Injectable } from '@nestjs/common';
import { generateId, IdPrefix } from '@paygate/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ALL_EVENTS } from './webhook-endpoints.schemas.js';

const BATCH_SIZE = 100;

/**
 * First half of webhook delivery: turns each new event into one pending delivery
 * per endpoint that subscribes to it.
 *
 * Events are written by the code that changes payments (the outbox); this job
 * is the only reader. Reading them here, instead of sending from the request
 * that made the change, means a slow or broken merchant server can never slow
 * down or fail a payment.
 */
@Injectable()
export class WebhookDispatcherService {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns the number of events processed, so the caller knows whether more may be waiting. */
  runOnce(now = new Date()): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      // SKIP LOCKED lets several API instances run this job at once without
      // ever picking up the same event.
      const claimed = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM events
        WHERE dispatched_at IS NULL
        ORDER BY created_at
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED`;
      if (claimed.length === 0) {
        return 0;
      }
      const ids = claimed.map((row) => row.id);
      const events = await tx.event.findMany({ where: { id: { in: ids } } });

      for (const event of events) {
        const endpoints = await tx.webhookEndpoint.findMany({
          where: {
            merchantId: event.merchantId,
            mode: event.mode,
            enabled: true,
            OR: [{ events: { has: event.type } }, { events: { has: ALL_EVENTS } }],
          },
          select: { id: true },
        });
        await tx.webhookDelivery.createMany({
          data: endpoints.map((endpoint) => ({
            id: generateId(IdPrefix.WebhookDelivery),
            eventId: event.id,
            endpointId: endpoint.id,
            nextAttemptAt: now,
          })),
        });
      }

      await tx.event.updateMany({ where: { id: { in: ids } }, data: { dispatchedAt: now } });
      return events.length;
    });
  }
}
