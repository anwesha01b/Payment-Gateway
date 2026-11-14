import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  CHECKOUT_RATE_LIMIT,
  CHECKOUT_UTR_RATE_LIMIT,
  RateLimit,
} from '../../common/rate-limit/rate-limit.decorator.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import {
  type CreatePaymentInput,
  createPaymentSchema,
  type SimulatePaymentInput,
  simulatePaymentSchema,
  type SubmitUtrInput,
  submitUtrSchema,
} from '../payments/payments.schemas.js';
import { type CheckoutSession, CheckoutService } from './checkout.service.js';

export const sessionQuerySchema = z.strictObject({ payment_id: z.string().max(64).optional() });
type SessionQuery = z.output<typeof sessionQuerySchema>;

/**
 * Called by the hosted checkout page from the customer's browser, so there is
 * no API key. Access comes from knowing the order id; see {@link CheckoutService}.
 */
@Controller('checkout/orders/:orderId')
@RateLimit(CHECKOUT_RATE_LIMIT)
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  /** Also what the page polls to learn that the merchant has confirmed the payment. */
  @Get()
  getSession(
    @Param('orderId') orderId: string,
    @Query(new ZodPipe(sessionQuerySchema)) query: SessionQuery,
  ): Promise<CheckoutSession> {
    return this.checkout.getSession(orderId, query.payment_id);
  }

  @Post('payments')
  @HttpCode(HttpStatus.OK)
  startPayment(
    @Param('orderId') orderId: string,
    @Body(new ZodPipe(createPaymentSchema)) body: CreatePaymentInput,
  ): Promise<CheckoutSession> {
    return this.checkout.startPayment(orderId, body.method);
  }

  @Post('payments/:paymentId/utr')
  @HttpCode(HttpStatus.OK)
  @RateLimit(CHECKOUT_UTR_RATE_LIMIT)
  submitUtr(
    @Param('orderId') orderId: string,
    @Param('paymentId') paymentId: string,
    @Body(new ZodPipe(submitUtrSchema)) body: SubmitUtrInput,
  ): Promise<CheckoutSession> {
    return this.checkout.submitUtr(orderId, paymentId, body.utr);
  }

  @Post('payments/:paymentId/simulate')
  @HttpCode(HttpStatus.OK)
  simulate(
    @Param('orderId') orderId: string,
    @Param('paymentId') paymentId: string,
    @Body(new ZodPipe(simulatePaymentSchema)) body: SimulatePaymentInput,
  ): Promise<CheckoutSession> {
    return this.checkout.simulate(orderId, paymentId, body.outcome);
  }
}
