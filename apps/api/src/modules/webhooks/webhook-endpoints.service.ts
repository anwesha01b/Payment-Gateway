import { Inject, Injectable } from '@nestjs/common';
import { generateId, IdPrefix, randomToken } from '@paygate/shared';
import { EncryptionService } from '../../common/crypto/encryption.service.js';
import { ApiError } from '../../common/errors/api-error.js';
import { pageArgs, type PageQuery } from '../../common/pagination/pagination.js';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.js';
import {
  Mode,
  type WebhookDelivery,
  WebhookDeliveryStatus,
  type WebhookEndpoint,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { looksPrivate } from './address-guard.js';
import type {
  CreateWebhookEndpointInput,
  UpdateWebhookEndpointInput,
} from './webhook-endpoints.schemas.js';

export interface CreatedWebhookEndpoint {
  endpoint: WebhookEndpoint;
  /** The signing secret. Returned only when the endpoint is created. */
  secret: string;
}

export type DeliveryWithEvent = WebhookDelivery & { event: { type: string } };

const MAX_ENDPOINTS_PER_MODE = 5;
const SECRET_PREFIX = 'whsec_';
const SECRET_LENGTH = 32;

@Injectable()
export class WebhookEndpointsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(
    merchantId: string,
    input: CreateWebhookEndpointInput,
  ): Promise<CreatedWebhookEndpoint> {
    this.assertUrlAllowed(input.url, input.mode);
    const existing = await this.prisma.webhookEndpoint.count({
      where: { merchantId, mode: input.mode },
    });
    if (existing >= MAX_ENDPOINTS_PER_MODE) {
      throw ApiError.conflict(
        `You can have at most ${MAX_ENDPOINTS_PER_MODE} ${input.mode} webhook endpoints. Delete one first.`,
      );
    }

    const secret = `${SECRET_PREFIX}${randomToken(SECRET_LENGTH)}`;
    const endpoint = await this.prisma.webhookEndpoint.create({
      data: {
        id: generateId(IdPrefix.WebhookEndpoint),
        merchantId,
        mode: input.mode,
        url: input.url,
        events: input.events,
        // Encrypted, not hashed: the secret must be readable to sign each delivery.
        secretEncrypted: this.encryption.encrypt(secret),
      },
    });
    return { endpoint, secret };
  }

  list(merchantId: string): Promise<WebhookEndpoint[]> {
    return this.prisma.webhookEndpoint.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async update(
    merchantId: string,
    id: string,
    input: UpdateWebhookEndpointInput,
  ): Promise<WebhookEndpoint> {
    const endpoint = await this.get(merchantId, id);
    if (input.url !== undefined) {
      this.assertUrlAllowed(input.url, endpoint.mode);
    }
    return this.prisma.webhookEndpoint.update({
      where: { id },
      data: { url: input.url, events: input.events, enabled: input.enabled },
    });
  }

  async remove(merchantId: string, id: string): Promise<void> {
    await this.get(merchantId, id);
    // Its delivery log goes with it; the events themselves are kept.
    await this.prisma.$transaction([
      this.prisma.webhookDelivery.deleteMany({ where: { endpointId: id } }),
      this.prisma.webhookEndpoint.delete({ where: { id } }),
    ]);
  }

  /** Returns one row more than `query.limit` when another page exists. */
  async listDeliveries(
    merchantId: string,
    endpointId: string,
    query: PageQuery,
  ): Promise<DeliveryWithEvent[]> {
    await this.get(merchantId, endpointId);
    if (query.starting_after) {
      const cursor = await this.prisma.webhookDelivery.count({
        where: { id: query.starting_after, endpointId },
      });
      if (cursor === 0) {
        throw ApiError.badRequest(
          'starting_after is not a delivery of this endpoint',
          'starting_after',
        );
      }
    }
    return this.prisma.webhookDelivery.findMany({
      where: { endpointId },
      include: { event: { select: { type: true } } },
      ...pageArgs(query),
    });
  }

  /** Queues a delivery to be sent again now, whatever its current state. */
  async retryDelivery(merchantId: string, deliveryId: string): Promise<DeliveryWithEvent> {
    const delivery = await this.prisma.webhookDelivery.findFirst({
      where: { id: deliveryId, endpoint: { merchantId } },
    });
    if (!delivery) {
      throw ApiError.notFound('Webhook delivery not found');
    }
    return this.prisma.webhookDelivery.update({
      where: { id: deliveryId },
      data: { status: WebhookDeliveryStatus.pending, nextAttemptAt: new Date() },
      include: { event: { select: { type: true } } },
    });
  }

  private async get(merchantId: string, id: string): Promise<WebhookEndpoint> {
    const endpoint = await this.prisma.webhookEndpoint.findFirst({ where: { id, merchantId } });
    if (!endpoint) {
      throw ApiError.notFound('Webhook endpoint not found');
    }
    return endpoint;
  }

  private assertUrlAllowed(rawUrl: string, mode: Mode): void {
    const url = new URL(rawUrl);
    const allowedProtocols = mode === Mode.live ? ['https:'] : ['https:', 'http:'];
    if (!allowedProtocols.includes(url.protocol)) {
      throw ApiError.badRequest(
        mode === Mode.live
          ? 'Live webhook URLs must use https'
          : 'Webhook URLs must use http or https',
        'url',
      );
    }
    if (url.username || url.password) {
      throw ApiError.badRequest('Webhook URLs must not contain a username or password', 'url');
    }
    // An early, friendly refusal. The binding check happens when each delivery connects.
    if (!this.config.WEBHOOK_ALLOW_PRIVATE_ADDRESSES && looksPrivate(url)) {
      throw ApiError.badRequest('Webhook URLs must point to a public address', 'url');
    }
  }
}
