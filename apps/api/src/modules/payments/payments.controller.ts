import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { ApiCaller } from '../../common/http/request-auth.js';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor.js';
import { type Page, toPage } from '../../common/pagination/pagination.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import { MerchantApiGuard, CurrentApiCaller } from '../api-keys/merchant-api.guard.js';
import {
  type PaymentDetailResponse,
  type PaymentResponse,
  presentPayment,
} from './payment.presenter.js';
import { PaymentInstructionsService } from './payment-instructions.service.js';
import { PaymentVerificationService } from './payment-verification.service.js';
import {
  type ConfirmPaymentInput,
  confirmPaymentSchema,
  type CreatePaymentInput,
  createPaymentSchema,
  type RejectPaymentInput,
  rejectPaymentSchema,
  type SimulatePaymentInput,
  simulatePaymentSchema,
  type SubmitUtrInput,
  submitUtrSchema,
  type ListPaymentsQuery,
  listPaymentsSchema,
} from './payments.schemas.js';
import { type PaymentWithOrder, PaymentsService } from './payments.service.js';

@Controller()
@UseGuards(MerchantApiGuard)
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly instructions: PaymentInstructionsService,
    private readonly verification: PaymentVerificationService,
  ) {}

  /** Starts a payment attempt and returns how the customer pays the merchant. */
  @Post('orders/:orderId/payments')
  @UseInterceptors(IdempotencyInterceptor)
  async create(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('orderId') orderId: string,
    @Body(new ZodPipe(createPaymentSchema)) body: CreatePaymentInput,
  ): Promise<PaymentDetailResponse> {
    return this.presentDetail(await this.payments.create(caller, orderId, body.method));
  }

  @Get('payments')
  async list(
    @CurrentApiCaller() caller: ApiCaller,
    @Query(new ZodPipe(listPaymentsSchema)) query: ListPaymentsQuery,
  ): Promise<Page<PaymentResponse>> {
    return toPage(await this.payments.list(caller, query), query.limit, presentPayment);
  }

  @Get('payments/:id')
  async get(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
  ): Promise<PaymentDetailResponse> {
    return this.presentDetail(await this.payments.get(caller, id));
  }

  /** The customer's claim that they paid, with their bank reference. Does not mark the order paid. */
  @Post('payments/:id/utr')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyInterceptor)
  async submitUtr(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
    @Body(new ZodPipe(submitUtrSchema)) body: SubmitUtrInput,
  ): Promise<PaymentDetailResponse> {
    return this.presentDetail(await this.verification.submitUtr(caller, id, body.utr));
  }

  /** The merchant confirms the money reached their account. Marks the order paid. */
  @Post('payments/:id/confirm')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyInterceptor)
  async confirm(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
    @Body(new ZodPipe(confirmPaymentSchema)) body: ConfirmPaymentInput,
  ): Promise<PaymentDetailResponse> {
    return this.presentDetail(await this.verification.confirm(caller, id, body.utr));
  }

  /** The merchant checked and the money did not arrive. */
  @Post('payments/:id/reject')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyInterceptor)
  async reject(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
    @Body(new ZodPipe(rejectPaymentSchema)) body: RejectPaymentInput,
  ): Promise<PaymentDetailResponse> {
    return this.presentDetail(await this.verification.reject(caller, id, body.reason));
  }

  /** Test keys only: make a test payment succeed or fail. */
  @Post('payments/:id/simulate')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyInterceptor)
  async simulate(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
    @Body(new ZodPipe(simulatePaymentSchema)) body: SimulatePaymentInput,
  ): Promise<PaymentDetailResponse> {
    return this.presentDetail(await this.verification.simulate(caller, id, body.outcome));
  }

  private async presentDetail(payment: PaymentWithOrder): Promise<PaymentDetailResponse> {
    return {
      ...presentPayment(payment),
      instructions: await this.instructions.build(payment, payment.order),
    };
  }
}
