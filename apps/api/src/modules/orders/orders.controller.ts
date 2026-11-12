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
import { MerchantApiGuard, CurrentApiCaller } from '../api-keys/merchant-api.guard.js';
import { type OrderResponse, presentOrder } from './order.presenter.js';
import {
  type CreateOrderInput,
  createOrderSchema,
  type ListOrdersQuery,
  listOrdersSchema,
} from './orders.schemas.js';
import { OrdersService } from './orders.service.js';

/** An order is the merchant's request to be paid a fixed amount. Called from the merchant's server. */
@Controller('orders')
@UseGuards(MerchantApiGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @UseInterceptors(IdempotencyInterceptor)
  async create(
    @CurrentApiCaller() caller: ApiCaller,
    @Body(new ZodPipe(createOrderSchema)) body: CreateOrderInput,
  ): Promise<OrderResponse> {
    return presentOrder(await this.orders.create(caller, body));
  }

  @Get()
  async list(
    @CurrentApiCaller() caller: ApiCaller,
    @Query(new ZodPipe(listOrdersSchema)) query: ListOrdersQuery,
  ): Promise<Page<OrderResponse>> {
    return toPage(await this.orders.list(caller, query), query.limit, presentOrder);
  }

  @Get(':id')
  async get(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
  ): Promise<OrderResponse> {
    return presentOrder(await this.orders.get(caller, id));
  }
}
