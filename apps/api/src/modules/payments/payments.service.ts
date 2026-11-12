import { Injectable } from '@nestjs/common';
import { generateId, IdPrefix } from '@paygate/shared';
import { ApiError } from '../../common/errors/api-error.js';
import type { ApiCaller } from '../../common/http/request-auth.js';
import { pageArgs } from '../../common/pagination/pagination.js';
import {
  Mode,
  type Order,
  OrderStatus,
  type Payment,
  PaymentMethod,
  ReceivingAccountType,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { hasExpired } from '../orders/order.presenter.js';
import { lockOrder } from '../orders/order-lock.js';
import { ReceivingAccountsService } from '../receiving-accounts/receiving-accounts.service.js';
import type { CreatablePaymentMethod, ListPaymentsQuery } from './payments.schemas.js';

/** Whose data an operation may touch: one merchant, in one mode. */
export interface PaymentScope {
  merchantId: string;
  mode: Mode;
}

export type PaymentWithOrder = Payment & { order: Order };

/** Stops a runaway integration from creating attempts without end. */
const MAX_PAYMENTS_PER_ORDER = 20;

const ACCOUNT_TYPE_FOR: Record<CreatablePaymentMethod, ReceivingAccountType> = {
  [PaymentMethod.upi]: ReceivingAccountType.upi,
  [PaymentMethod.bank_transfer]: ReceivingAccountType.bank_account,
};

const ACCOUNT_NAME: Record<ReceivingAccountType, string> = {
  [ReceivingAccountType.upi]: 'UPI id',
  [ReceivingAccountType.bank_account]: 'bank account',
};

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: ReceivingAccountsService,
  ) {}

  /** Starts a payment attempt for an order. The customer then pays the merchant directly. */
  async create(
    caller: PaymentScope,
    orderId: string,
    method: CreatablePaymentMethod,
  ): Promise<PaymentWithOrder> {
    // Checked before anything else, so a caller who cannot see the order learns
    // nothing more than "not found". Checked again under the lock below.
    const visible = await this.prisma.order.count({ where: { id: orderId, ...scope(caller) } });
    if (visible === 0) {
      throw ApiError.notFound('Order not found');
    }
    const receivingAccountId = await this.chooseReceivingAccount(caller, method);

    return this.prisma.$transaction(async (tx) => {
      // Lock the order so that two simultaneous attempts, or an attempt racing a
      // payment confirmation, see the order one at a time.
      await lockOrder(tx, orderId);
      const order = await tx.order.findFirst({ where: { id: orderId, ...scope(caller) } });
      if (!order) {
        throw ApiError.notFound('Order not found');
      }
      if (order.status === OrderStatus.paid) {
        throw ApiError.conflict('This order is already paid');
      }
      if (hasExpired(order)) {
        throw ApiError.conflict('This order has expired. Create a new order.');
      }
      const attempts = await tx.payment.count({ where: { orderId } });
      if (attempts >= MAX_PAYMENTS_PER_ORDER) {
        throw ApiError.conflict('This order has too many payment attempts. Create a new order.');
      }

      const payment = await tx.payment.create({
        data: {
          id: generateId(IdPrefix.Payment),
          orderId,
          merchantId: caller.merchantId,
          mode: caller.mode,
          receivingAccountId,
          // An order is always paid in full, in one payment.
          amount: order.amount,
          currency: order.currency,
          method,
        },
      });
      const attempted =
        order.status === OrderStatus.created
          ? await tx.order.update({
              where: { id: orderId },
              data: { status: OrderStatus.attempted },
            })
          : order;
      return { ...payment, order: attempted };
    });
  }

  async get(caller: ApiCaller, id: string): Promise<PaymentWithOrder> {
    const payment = await this.prisma.payment.findFirst({
      where: { id, ...scope(caller) },
      include: { order: true },
    });
    if (!payment) {
      throw ApiError.notFound('Payment not found');
    }
    return payment;
  }

  /** Returns one row more than `query.limit` when another page exists. */
  async list(caller: ApiCaller, query: ListPaymentsQuery): Promise<Payment[]> {
    if (query.starting_after) {
      const cursor = await this.prisma.payment.findFirst({
        where: { id: query.starting_after, ...scope(caller) },
        select: { id: true },
      });
      if (!cursor) {
        throw ApiError.badRequest('starting_after is not one of your payments', 'starting_after');
      }
    }
    return this.prisma.payment.findMany({
      where: { ...scope(caller), orderId: query.order_id, status: query.status },
      ...pageArgs(query),
    });
  }

  /**
   * Live payments go to one of the merchant's own accounts, so one must exist.
   * Test payments move no money and need no setup: they use the sandbox payee.
   */
  private async chooseReceivingAccount(
    caller: PaymentScope,
    method: CreatablePaymentMethod,
  ): Promise<string | null> {
    if (caller.mode === Mode.test) {
      return null;
    }
    const type = ACCOUNT_TYPE_FOR[method];
    const account = await this.accounts.findForPayment(caller.merchantId, type);
    if (!account) {
      throw ApiError.badRequest(
        `Add a ${ACCOUNT_NAME[type]} as a receiving account in the dashboard before accepting live payments by this method`,
        'method',
      );
    }
    return account.id;
  }
}

function scope(caller: PaymentScope) {
  return { merchantId: caller.merchantId, mode: caller.mode };
}
