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
import { presentRefund, type RefundResponse } from './refund.presenter.js';
import {
  type CreateRefundInput,
  createRefundSchema,
  type ListRefundsQuery,
  listRefundsSchema,
  type MarkRefundProcessedInput,
  markRefundProcessedSchema,
} from './refunds.schemas.js';
import { RefundsService } from './refunds.service.js';

@Controller()
@UseGuards(MerchantApiGuard)
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  /** Records a full or partial refund of a captured payment. */
  @Post('payments/:paymentId/refunds')
  @UseInterceptors(IdempotencyInterceptor)
  async create(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('paymentId') paymentId: string,
    @Body(new ZodPipe(createRefundSchema)) body: CreateRefundInput,
  ): Promise<RefundResponse> {
    return presentRefund(await this.refunds.create(caller, paymentId, body));
  }

  /** The merchant has sent the money back from their bank. */
  @Post('refunds/:id/processed')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyInterceptor)
  async markProcessed(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
    @Body(new ZodPipe(markRefundProcessedSchema)) body: MarkRefundProcessedInput,
  ): Promise<RefundResponse> {
    return presentRefund(await this.refunds.markProcessed(caller, id, body.utr));
  }

  /** Withdraws a pending refund that will not be sent. */
  @Post('refunds/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(IdempotencyInterceptor)
  async cancel(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
  ): Promise<RefundResponse> {
    return presentRefund(await this.refunds.cancel(caller, id));
  }

  @Get('refunds')
  async list(
    @CurrentApiCaller() caller: ApiCaller,
    @Query(new ZodPipe(listRefundsSchema)) query: ListRefundsQuery,
  ): Promise<Page<RefundResponse>> {
    return toPage(await this.refunds.list(caller, query), query.limit, presentRefund);
  }

  @Get('refunds/:id')
  async get(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
  ): Promise<RefundResponse> {
    return presentRefund(await this.refunds.get(caller, id));
  }
}
