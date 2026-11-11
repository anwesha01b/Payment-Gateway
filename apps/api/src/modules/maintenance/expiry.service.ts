import { Injectable } from '@nestjs/common';
import { EventType } from '@paygate/shared';
import { OrderStatus, PaymentStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { EventsService } from '../events/events.service.js';
import { presentOrder } from '../orders/order.presenter.js';
import { presentPayment } from '../payments/payment.presenter.js';

const BATCH_SIZE = 100;
const IDEMPOTENCY_KEY_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Housekeeping that time, not a request, triggers. */
@Injectable()
export class ExpiryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  /**
   * Closes orders whose deadline has passed unpaid, and tells the merchant.
   * Returns the number of orders expired.
   *
   * A payment the customer has reported as paid is left pending: the merchant
   * may still confirm it, which marks the order paid after all.
   */
  expireOrders(now = new Date()): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      // The row lock taken here is the same one every payment change takes, so
      // an order cannot be expired while it is being paid. SKIP LOCKED leaves
      // such an order for the next run.
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM orders
        WHERE status IN ('created', 'attempted') AND expires_at <= ${now}
        ORDER BY expires_at
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED`;

      for (const { id } of due) {
        const order = await tx.order.update({
          where: { id },
          data: { status: OrderStatus.expired },
        });
        await this.events.record(tx, {
          merchantId: order.merchantId,
          mode: order.mode,
          type: EventType.OrderExpired,
          payload: presentOrder(order),
        });

        const unpaid = await tx.payment.findMany({
          where: { orderId: id, status: PaymentStatus.created },
        });
        for (const payment of unpaid) {
          const expired = await tx.payment.update({
            where: { id: payment.id },
            data: { status: PaymentStatus.expired },
          });
          await this.events.record(tx, {
            merchantId: expired.merchantId,
            mode: expired.mode,
            type: EventType.PaymentExpired,
            payload: presentPayment(expired),
          });
        }
      }
      return due.length;
    });
  }

  /** Forgets idempotency keys old enough that no sensible retry would still use them. */
  async purgeIdempotencyKeys(now = new Date()): Promise<number> {
    const { count } = await this.prisma.idempotencyKey.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - IDEMPOTENCY_KEY_LIFETIME_MS) } },
    });
    return count;
  }
}
