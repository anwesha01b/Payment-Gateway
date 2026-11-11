import {
  Body,
  Controller,
  Get,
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
import { ApiKeyGuard, CurrentApiCaller } from '../api-keys/api-key.guard.js';
import {
  type PaymentDetailResponse,
  type PaymentResponse,
  presentPayment,
} from './payment.presenter.js';
import { PaymentInstructionsService } from './payment-instructions.service.js';
import {
  type CreatePaymentInput,
  createPaymentSchema,
  type ListPaymentsQuery,
  listPaymentsSchema,
} from './payments.schemas.js';
import { type PaymentWithOrder, PaymentsService } from './payments.service.js';

@Controller()
@UseGuards(ApiKeyGuard)
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly instructions: PaymentInstructionsService,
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

  private async presentDetail(payment: PaymentWithOrder): Promise<PaymentDetailResponse> {
    return {
      ...presentPayment(payment),
      instructions: await this.instructions.build(payment, payment.order),
    };
  }
}
