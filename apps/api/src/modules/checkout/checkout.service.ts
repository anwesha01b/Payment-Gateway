import { Injectable } from '@nestjs/common';
import { hasIdPrefix, IdPrefix } from '@paygate/shared';
import { ApiError } from '../../common/errors/api-error.js';
import {
  Mode,
  type Order,
  OrderStatus,
  type Payment,
  PaymentMethod,
  PaymentStatus,
  ReceivingAccountType,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { hasExpired } from '../orders/order.presenter.js';
import {
  type PaymentInstructions,
  PaymentInstructionsService,
} from '../payments/payment-instructions.service.js';
import { PaymentVerificationService } from '../payments/payment-verification.service.js';
import type { CreatablePaymentMethod } from '../payments/payments.schemas.js';
import { type PaymentScope, PaymentsService } from '../payments/payments.service.js';
import { ReceivingAccountsService } from '../receiving-accounts/receiving-accounts.service.js';

/** What the customer's browser is shown. Deliberately less than the merchant's API returns. */
export interface CheckoutSession {
  order: {
    id: string;
    amount: number;
    currency: string;
    receipt: string | null;
    status: OrderStatus;
    expires_at: string;
    callback_url: string | null;
  };
  merchant: { name: string };
  mode: Mode;
  /** Ways the customer can pay this order right now. */
  methods: PaymentMethod[];
  /** The customer's most recent payment attempt, if any. */
  payment: CheckoutPayment | null;
}

export interface CheckoutPayment {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  utr: string | null;
  failure_reason: string | null;
  instructions: PaymentInstructions | null;
}

type OrderWithMerchant = Order & { merchant: { name: string } };

const ACCOUNT_TYPE_FOR: Record<PaymentMethod, ReceivingAccountType> = {
  [PaymentMethod.upi]: ReceivingAccountType.upi,
  [PaymentMethod.bank_transfer]: ReceivingAccountType.bank_account,
};

/**
 * The customer-facing side of a payment. These operations take no API key: the
 * customer's browser cannot hold a secret. Knowing the order id is what grants
 * access, and an id is 16 random characters, so it cannot be guessed.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly instructions: PaymentInstructionsService,
    private readonly verification: PaymentVerificationService,
    private readonly accounts: ReceivingAccountsService,
  ) {}

  /**
   * @param paymentId The attempt the page is currently showing. Without it, the
   *   customer's most recent attempt is returned.
   */
  async getSession(orderId: string, paymentId?: string): Promise<CheckoutSession> {
    const order = await this.findOrder(orderId);
    const latest = await this.prisma.payment.findFirst({
      where: { orderId },
      orderBy: [{ capturedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    });
    // A captured payment always wins: it is what the customer needs to see.
    if (!paymentId || latest?.status === PaymentStatus.captured) {
      return this.present(order, latest);
    }
    const requested = await this.prisma.payment.findFirst({ where: { id: paymentId, orderId } });
    return this.present(order, requested ?? latest);
  }

  /**
   * Starts paying by the chosen method. Reloading the page or switching back to
   * a method reuses the open attempt, so the customer keeps the same reference.
   */
  async startPayment(orderId: string, method: CreatablePaymentMethod): Promise<CheckoutSession> {
    const order = await this.findOrder(orderId);
    const open = hasExpired(order)
      ? null
      : await this.prisma.payment.findFirst({
          where: { orderId, method, status: PaymentStatus.created },
          orderBy: { createdAt: 'desc' },
        });
    if (open) {
      return this.present(order, open);
    }
    const created = await this.payments.create(scopeOf(order), orderId, method);
    return this.present({ ...created.order, merchant: order.merchant }, created);
  }

  async submitUtr(orderId: string, paymentId: string, utr: string): Promise<CheckoutSession> {
    const order = await this.findOrderOfPayment(orderId, paymentId);
    const updated = await this.verification.submitUtr(scopeOf(order), paymentId, utr);
    return this.present({ ...updated.order, merchant: order.merchant }, updated);
  }

  /** Test mode only: lets someone trying out a test checkout complete or fail it. */
  async simulate(
    orderId: string,
    paymentId: string,
    outcome: 'success' | 'failure',
  ): Promise<CheckoutSession> {
    const order = await this.findOrderOfPayment(orderId, paymentId);
    if (order.mode !== Mode.test) {
      // Same answer as a missing payment: a live checkout has no such feature.
      throw ApiError.notFound('Payment not found');
    }
    const updated = await this.verification.simulate(scopeOf(order), paymentId, outcome);
    return this.present({ ...updated.order, merchant: order.merchant }, updated);
  }

  private async findOrder(orderId: string): Promise<OrderWithMerchant> {
    const order = hasIdPrefix(orderId, IdPrefix.Order)
      ? await this.prisma.order.findUnique({
          where: { id: orderId },
          include: { merchant: { select: { name: true } } },
        })
      : null;
    if (!order) {
      throw ApiError.notFound('This payment link is not valid');
    }
    return order;
  }

  /** The payment must belong to the order in the URL; its id alone grants nothing. */
  private async findOrderOfPayment(orderId: string, paymentId: string): Promise<OrderWithMerchant> {
    const order = await this.findOrder(orderId);
    const belongs = await this.prisma.payment.count({ where: { id: paymentId, orderId } });
    if (belongs === 0) {
      throw ApiError.notFound('Payment not found');
    }
    return order;
  }

  private async present(
    order: OrderWithMerchant,
    payment: Payment | null,
  ): Promise<CheckoutSession> {
    return {
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        receipt: order.receipt,
        status: hasExpired(order) ? OrderStatus.expired : order.status,
        expires_at: order.expiresAt.toISOString(),
        callback_url: order.callbackUrl,
      },
      merchant: { name: order.merchant.name },
      mode: order.mode,
      methods: await this.availableMethods(order),
      payment: payment && {
        id: payment.id,
        method: payment.method,
        status: payment.status,
        utr: payment.utr,
        failure_reason: payment.failureReason,
        instructions: await this.instructions.build(payment, order),
      },
    };
  }

  /** Test orders offer every method; live orders only those the merchant can be paid by. */
  private async availableMethods(order: Order): Promise<PaymentMethod[]> {
    const all = Object.values(PaymentMethod);
    if (order.mode === Mode.test) {
      return all;
    }
    const available = await Promise.all(
      all.map((method) => this.accounts.findForPayment(order.merchantId, ACCOUNT_TYPE_FOR[method])),
    );
    return all.filter((_method, index) => available[index] !== null);
  }
}

function scopeOf(order: Order): PaymentScope {
  return { merchantId: order.merchantId, mode: order.mode };
}
