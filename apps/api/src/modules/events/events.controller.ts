import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { EventType } from '@paygate/shared';
import { z } from 'zod';
import { ApiError } from '../../common/errors/api-error.js';
import type { ApiCaller } from '../../common/http/request-auth.js';
import {
  pageArgs,
  paginationFields,
  type Page,
  toPage,
} from '../../common/pagination/pagination.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import type { Event } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { MerchantApiGuard, CurrentApiCaller } from '../api-keys/merchant-api.guard.js';

export const listEventsSchema = z.strictObject({
  ...paginationFields,
  type: z.enum(EventType, 'type is not an event type').optional(),
});
type ListEventsQuery = z.output<typeof listEventsSchema>;

interface EventResponse {
  id: string;
  type: string;
  created_at: string;
  data: unknown;
}

/**
 * Everything that has happened on the merchant's account, whether or not a
 * webhook reached them. A merchant can read this to catch up after downtime.
 */
@Controller('events')
@UseGuards(MerchantApiGuard)
export class EventsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(
    @CurrentApiCaller() caller: ApiCaller,
    @Query(new ZodPipe(listEventsSchema)) query: ListEventsQuery,
  ): Promise<Page<EventResponse>> {
    const scope = { merchantId: caller.merchantId, mode: caller.mode };
    if (query.starting_after) {
      const cursor = await this.prisma.event.count({
        where: { id: query.starting_after, ...scope },
      });
      if (cursor === 0) {
        throw ApiError.badRequest('starting_after is not one of your events', 'starting_after');
      }
    }
    const events = await this.prisma.event.findMany({
      where: { ...scope, type: query.type },
      ...pageArgs(query),
    });
    return toPage(events, query.limit, present);
  }

  @Get(':id')
  async get(
    @CurrentApiCaller() caller: ApiCaller,
    @Param('id') id: string,
  ): Promise<EventResponse> {
    const event = await this.prisma.event.findFirst({
      where: { id, merchantId: caller.merchantId, mode: caller.mode },
    });
    if (!event) {
      throw ApiError.notFound('Event not found');
    }
    return present(event);
  }
}

function present(event: Event): EventResponse {
  return {
    id: event.id,
    type: event.type,
    created_at: event.createdAt.toISOString(),
    data: event.payload,
  };
}
