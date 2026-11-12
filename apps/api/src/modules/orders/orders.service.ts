import { Injectable } from '@nestjs/common';
import { generateId, IdPrefix } from '@paygate/shared';
import { ApiError } from '../../common/errors/api-error.js';
import type { ApiCaller } from '../../common/http/request-auth.js';
import { pageArgs } from '../../common/pagination/pagination.js';
import type { Order } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { CreateOrderInput, ListOrdersQuery } from './orders.schemas.js';

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  create(caller: ApiCaller, input: CreateOrderInput): Promise<Order> {
    return this.prisma.order.create({
      data: {
        id: generateId(IdPrefix.Order),
        merchantId: caller.merchantId,
        mode: caller.mode,
        amount: input.amount,
        currency: input.currency,
        receipt: input.receipt,
        callbackUrl: input.callback_url,
        notes: input.notes,
        expiresAt: new Date(Date.now() + input.expires_in * 1000),
      },
    });
  }

  async get(caller: ApiCaller, id: string): Promise<Order> {
    // Scoped by merchant and mode: a test key cannot see live orders, and another
    // merchant's order id looks exactly like a missing one.
    const order = await this.prisma.order.findFirst({ where: { id, ...scope(caller) } });
    if (!order) {
      throw ApiError.notFound('Order not found');
    }
    return order;
  }

  /** Returns one row more than `query.limit` when another page exists. */
  async list(caller: ApiCaller, query: ListOrdersQuery): Promise<Order[]> {
    if (query.starting_after) {
      const cursor = await this.prisma.order.findFirst({
        where: { id: query.starting_after, ...scope(caller) },
        select: { id: true },
      });
      if (!cursor) {
        throw ApiError.badRequest('starting_after is not one of your orders', 'starting_after');
      }
    }
    return this.prisma.order.findMany({
      where: { ...scope(caller), receipt: query.receipt },
      ...pageArgs(query),
    });
  }
}

function scope(caller: ApiCaller) {
  return { merchantId: caller.merchantId, mode: caller.mode };
}
