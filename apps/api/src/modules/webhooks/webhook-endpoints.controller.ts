import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { MerchantSession } from '../../common/http/request-auth.js';
import { type Page, toPage } from '../../common/pagination/pagination.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import type {
  Mode,
  WebhookDeliveryStatus,
  WebhookEndpoint,
} from '../../generated/prisma/client.js';
import { CurrentSession, SessionGuard } from '../auth/session.guard.js';
import {
  type CreateWebhookEndpointInput,
  createWebhookEndpointSchema,
  type ListDeliveriesQuery,
  listDeliveriesSchema,
  type UpdateWebhookEndpointInput,
  updateWebhookEndpointSchema,
} from './webhook-endpoints.schemas.js';
import { type DeliveryWithEvent, WebhookEndpointsService } from './webhook-endpoints.service.js';

interface WebhookEndpointResponse {
  id: string;
  mode: Mode;
  url: string;
  events: string[];
  enabled: boolean;
  created_at: string;
}

interface DeliveryResponse {
  id: string;
  event_id: string;
  event_type: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  last_response_code: number | null;
  last_error: string | null;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  created_at: string;
}

/** Dashboard endpoints where a merchant sets up where to be notified, and checks the log. */
@Controller()
@UseGuards(SessionGuard)
export class WebhookEndpointsController {
  constructor(private readonly endpoints: WebhookEndpointsService) {}

  /** The only response that contains the signing secret. */
  @Post('webhook-endpoints')
  async create(
    @CurrentSession() session: MerchantSession,
    @Body(new ZodPipe(createWebhookEndpointSchema)) body: CreateWebhookEndpointInput,
  ): Promise<WebhookEndpointResponse & { secret: string }> {
    const { endpoint, secret } = await this.endpoints.create(session.merchantId, body);
    return { ...presentEndpoint(endpoint), secret };
  }

  @Get('webhook-endpoints')
  async list(
    @CurrentSession() session: MerchantSession,
  ): Promise<{ items: WebhookEndpointResponse[] }> {
    const endpoints = await this.endpoints.list(session.merchantId);
    return { items: endpoints.map(presentEndpoint) };
  }

  @Patch('webhook-endpoints/:id')
  async update(
    @CurrentSession() session: MerchantSession,
    @Param('id') id: string,
    @Body(new ZodPipe(updateWebhookEndpointSchema)) body: UpdateWebhookEndpointInput,
  ): Promise<WebhookEndpointResponse> {
    return presentEndpoint(await this.endpoints.update(session.merchantId, id, body));
  }

  @Delete('webhook-endpoints/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentSession() session: MerchantSession, @Param('id') id: string): Promise<void> {
    await this.endpoints.remove(session.merchantId, id);
  }

  @Get('webhook-endpoints/:id/deliveries')
  async listDeliveries(
    @CurrentSession() session: MerchantSession,
    @Param('id') id: string,
    @Query(new ZodPipe(listDeliveriesSchema)) query: ListDeliveriesQuery,
  ): Promise<Page<DeliveryResponse>> {
    const deliveries = await this.endpoints.listDeliveries(session.merchantId, id, query);
    return toPage(deliveries, query.limit, presentDelivery);
  }

  /** Sends a delivery again now, e.g. after the merchant has fixed their server. */
  @Post('webhook-deliveries/:id/retry')
  @HttpCode(HttpStatus.OK)
  async retry(
    @CurrentSession() session: MerchantSession,
    @Param('id') id: string,
  ): Promise<DeliveryResponse> {
    return presentDelivery(await this.endpoints.retryDelivery(session.merchantId, id));
  }
}

function presentEndpoint(endpoint: WebhookEndpoint): WebhookEndpointResponse {
  return {
    id: endpoint.id,
    mode: endpoint.mode,
    url: endpoint.url,
    events: endpoint.events,
    enabled: endpoint.enabled,
    created_at: endpoint.createdAt.toISOString(),
  };
}

function presentDelivery(delivery: DeliveryWithEvent): DeliveryResponse {
  return {
    id: delivery.id,
    event_id: delivery.eventId,
    event_type: delivery.event.type,
    status: delivery.status,
    attempts: delivery.attempts,
    last_response_code: delivery.lastResponseCode,
    last_error: delivery.lastError,
    last_attempt_at: delivery.lastAttemptAt?.toISOString() ?? null,
    // Meaningful only while the delivery is still waiting to be sent.
    next_attempt_at:
      delivery.status === 'pending' ? (delivery.nextAttemptAt?.toISOString() ?? null) : null,
    created_at: delivery.createdAt.toISOString(),
  };
}
