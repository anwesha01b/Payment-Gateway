import { Injectable } from '@nestjs/common';
import { EventType, randomToken } from '@paygate/shared';
import { ApiError } from '../../common/errors/api-error.js';
import {
  Mode,
  type Order,
  OrderStatus,
  type Payment,
  PaymentStatus,
  type Prisma,
  VerificationSource,
} from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infra/prisma/errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { EventsService } from '../events/events.service.js';
import { presentOrder } from '../orders/order.presenter.js';
import { lockOrder } from '../orders/order-lock.js';
import { presentPayment } from './payment.presenter.js';
import { assertTransition } from './payment-state.js';
import type { PaymentWithOrder } from './payments.service.js';

/** Whose data an operation may touch: one merchant, in one mode. */
export interface PaymentScope {
  merchantId: string;
  mode: Mode;
}

export const FailureCode = {
  RejectedByMerchant: 'rejected_by_merchant',
  Simulated: 'simulated_failure',
} as const;

type Transaction = Prisma.TransactionClient;

/**
 * Moves a payment through its life after it has been started.
 *
 * The gateway never sees the money move, so "paid" always rests on evidence:
 * a customer's claim only makes a payment pending, and it becomes captured when
 * the merchant confirms it, a bank statement line matches it, or (in test mode)
 * the simulator says so.
 */
@Injectable()
export class PaymentVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  /**
   * Records the bank reference a customer gives after paying. This is a claim,
   * not proof: the payment waits for verification and the order is not yet paid.
   */
  submitUtr(scope: PaymentScope, paymentId: string, utr: string): Promise<PaymentWithOrder> {
    return this.change(scope, paymentId, async (tx, payment, order) => {
      assertTransition(payment.status, PaymentStatus.pending_verification);
      if (order.status === OrderStatus.paid) {
        throw ApiError.conflict('This order is already paid');
      }
      const updated = await tx.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.pending_verification, utr },
      });
      await this.record(tx, EventType.PaymentPendingVerification, updated);
      return { ...updated, order };
    });
  }

  /** The merchant has seen the money in their account. */
  confirm(scope: PaymentScope, paymentId: string, utr?: string): Promise<PaymentWithOrder> {
    return this.change(scope, paymentId, (tx, payment, order) =>
      this.capture(tx, payment, order, VerificationSource.merchant_manual, utr),
    );
  }

  /** A line on the merchant's bank statement matches this payment. */
  confirmFromStatement(
    scope: PaymentScope,
    paymentId: string,
    utr?: string,
  ): Promise<PaymentWithOrder> {
    return this.change(scope, paymentId, (tx, payment, order) =>
      this.capture(tx, payment, order, VerificationSource.statement_match, utr),
    );
  }

  /** The merchant checked and the money did not arrive. */
  reject(scope: PaymentScope, paymentId: string, reason?: string): Promise<PaymentWithOrder> {
    return this.change(scope, paymentId, (tx, payment, order) =>
      this.fail(
        tx,
        payment,
        order,
        FailureCode.RejectedByMerchant,
        reason ?? 'The merchant could not find this payment in their account',
      ),
    );
  }

  /** Test mode only: decides the outcome of a payment that moves no real money. */
  simulate(
    scope: PaymentScope,
    paymentId: string,
    outcome: 'success' | 'failure',
  ): Promise<PaymentWithOrder> {
    if (scope.mode !== Mode.test) {
      throw ApiError.badRequest('Payments can only be simulated with a test key');
    }
    return this.change(scope, paymentId, (tx, payment, order) =>
      outcome === 'success'
        ? this.capture(
            tx,
            payment,
            order,
            VerificationSource.simulator,
            payment.utr ?? `SIM${randomToken(12).toUpperCase()}`,
          )
        : this.fail(tx, payment, order, FailureCode.Simulated, 'Simulated payment failure'),
    );
  }

  private async capture(
    tx: Transaction,
    payment: Payment,
    order: Order,
    source: VerificationSource,
    utr?: string,
  ): Promise<PaymentWithOrder> {
    assertTransition(payment.status, PaymentStatus.captured);
    if (order.status === OrderStatus.paid) {
      throw ApiError.conflict(
        'This order was already paid by another payment. If the customer paid twice, return the extra payment from your bank.',
      );
    }

    const captured = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.captured,
        utr: utr ?? payment.utr,
        verificationSource: source,
        capturedAt: new Date(),
        failureCode: null,
        failureReason: null,
      },
    });
    // The order is marked paid even if its deadline has passed: the money arrived.
    const paidOrder = await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.paid, amountPaid: order.amount },
    });

    await this.record(tx, EventType.PaymentCaptured, captured);
    await this.events.record(tx, {
      merchantId: paidOrder.merchantId,
      mode: paidOrder.mode,
      type: EventType.OrderPaid,
      payload: presentOrder(paidOrder),
    });
    return { ...captured, order: paidOrder };
  }

  private async fail(
    tx: Transaction,
    payment: Payment,
    order: Order,
    failureCode: string,
    failureReason: string,
  ): Promise<PaymentWithOrder> {
    assertTransition(payment.status, PaymentStatus.failed);
    const failed = await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.failed, failureCode, failureReason },
    });
    await this.record(tx, EventType.PaymentFailed, failed);
    // The order stays open: the customer can try again with a new payment.
    return { ...failed, order };
  }

  /**
   * Runs one change to a payment inside a transaction, holding the order's lock,
   * so two changes to the same order can never interleave.
   */
  private async change(
    scope: PaymentScope,
    paymentId: string,
    work: (tx: Transaction, payment: Payment, order: Order) => Promise<PaymentWithOrder>,
  ): Promise<PaymentWithOrder> {
    const found = await this.prisma.payment.findFirst({
      where: { id: paymentId, merchantId: scope.merchantId, mode: scope.mode },
      select: { orderId: true },
    });
    if (!found) {
      throw ApiError.notFound('Payment not found');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockOrder(tx, found.orderId);
        // Read after taking the lock, so the status checked is the current one.
        const { order, ...payment } = await tx.payment.findUniqueOrThrow({
          where: { id: paymentId },
          include: { order: true },
        });
        return work(tx, payment, order);
      });
    } catch (error) {
      // One bank transfer can pay for only one payment.
      if (isUniqueViolation(error)) {
        throw ApiError.conflict(
          'This bank reference number is already attached to another payment',
          'utr',
        );
      }
      throw error;
    }
  }

  private record(tx: Transaction, type: EventType, payment: Payment): Promise<void> {
    return this.events.record(tx, {
      merchantId: payment.merchantId,
      mode: payment.mode,
      type,
      payload: presentPayment(payment),
    });
  }
}
