import { Injectable } from '@nestjs/common';
import { EventType, generateId, IdPrefix } from '@paygate/shared';
import { ApiError } from '../../common/errors/api-error.js';
import type { ApiCaller } from '../../common/http/request-auth.js';
import { pageArgs } from '../../common/pagination/pagination.js';
import {
  PaymentStatus,
  type Prisma,
  type Refund,
  RefundStatus,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { EventsService } from '../events/events.service.js';
import { lockOrder } from '../orders/order-lock.js';
import { presentRefund } from './refund.presenter.js';
import type { CreateRefundInput, ListRefundsQuery } from './refunds.schemas.js';

type Transaction = Prisma.TransactionClient;

/**
 * Tracks refunds. The gateway holds no money, so it cannot send one: the
 * merchant returns the money from their own bank, and the gateway records the
 * refund, guards against refunding more than was paid, and notifies by webhook.
 */
@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  async create(caller: ApiCaller, paymentId: string, input: CreateRefundInput): Promise<Refund> {
    const found = await this.prisma.payment.findFirst({
      where: { id: paymentId, ...scope(caller) },
      select: { orderId: true },
    });
    if (!found) {
      throw ApiError.notFound('Payment not found');
    }

    return this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, found.orderId);
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (payment.status !== PaymentStatus.captured) {
        throw ApiError.badRequest('Only a captured payment can be refunded');
      }
      const refundable = payment.amount - payment.amountRefunded;
      if (refundable === 0) {
        throw ApiError.badRequest('This payment has already been refunded in full');
      }
      const amount = input.amount ?? refundable;
      if (amount > refundable) {
        throw ApiError.badRequest(
          `amount exceeds the ${refundable} paise still refundable on this payment`,
          'amount',
        );
      }

      // Already sent by the merchant if they supply the transfer's reference.
      const alreadySent = input.utr !== undefined;
      const refund = await tx.refund.create({
        data: {
          id: generateId(IdPrefix.Refund),
          paymentId,
          merchantId: payment.merchantId,
          mode: payment.mode,
          amount,
          currency: payment.currency,
          status: alreadySent ? RefundStatus.processed : RefundStatus.pending,
          utr: input.utr,
          notes: input.notes,
        },
      });
      // Reserved at once, pending or not, so concurrent refunds cannot overdraw the payment.
      await tx.payment.update({
        where: { id: paymentId },
        data: { amountRefunded: { increment: amount } },
      });

      await this.record(tx, EventType.RefundCreated, refund);
      if (alreadySent) {
        await this.record(tx, EventType.RefundProcessed, refund);
      }
      return refund;
    });
  }

  /** The merchant has sent the money back. */
  markProcessed(caller: ApiCaller, id: string, utr: string): Promise<Refund> {
    return this.settle(caller, id, async (tx, refund) => {
      const processed = await tx.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.processed, utr },
      });
      await this.record(tx, EventType.RefundProcessed, processed);
      return processed;
    });
  }

  /** The refund will not be sent. Its amount becomes refundable again. */
  cancel(caller: ApiCaller, id: string): Promise<Refund> {
    return this.settle(caller, id, async (tx, refund) => {
      const failed = await tx.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.failed },
      });
      await tx.payment.update({
        where: { id: refund.paymentId },
        data: { amountRefunded: { decrement: refund.amount } },
      });
      await this.record(tx, EventType.RefundFailed, failed);
      return failed;
    });
  }

  async get(caller: ApiCaller, id: string): Promise<Refund> {
    const refund = await this.prisma.refund.findFirst({ where: { id, ...scope(caller) } });
    if (!refund) {
      throw ApiError.notFound('Refund not found');
    }
    return refund;
  }

  /** Returns one row more than `query.limit` when another page exists. */
  async list(caller: ApiCaller, query: ListRefundsQuery): Promise<Refund[]> {
    if (query.starting_after) {
      const cursor = await this.prisma.refund.findFirst({
        where: { id: query.starting_after, ...scope(caller) },
        select: { id: true },
      });
      if (!cursor) {
        throw ApiError.badRequest('starting_after is not one of your refunds', 'starting_after');
      }
    }
    return this.prisma.refund.findMany({
      where: { ...scope(caller), paymentId: query.payment_id },
      ...pageArgs(query),
    });
  }

  /** Runs the final step of a pending refund, under the lock of its order. */
  private async settle(
    caller: ApiCaller,
    id: string,
    work: (tx: Transaction, refund: Refund) => Promise<Refund>,
  ): Promise<Refund> {
    const found = await this.prisma.refund.findFirst({
      where: { id, ...scope(caller) },
      select: { payment: { select: { orderId: true } } },
    });
    if (!found) {
      throw ApiError.notFound('Refund not found');
    }
    return this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, found.payment.orderId);
      const refund = await tx.refund.findUniqueOrThrow({ where: { id } });
      if (refund.status !== RefundStatus.pending) {
        throw ApiError.conflict(`This refund is already ${refund.status}`);
      }
      return work(tx, refund);
    });
  }

  private record(tx: Transaction, type: EventType, refund: Refund): Promise<void> {
    return this.events.record(tx, {
      merchantId: refund.merchantId,
      mode: refund.mode,
      type,
      payload: presentRefund(refund),
    });
  }
}

function scope(caller: ApiCaller) {
  return { merchantId: caller.merchantId, mode: caller.mode };
}
