import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { WebhookDeliveryService } from './webhook-delivery.service.js';
import { WebhookDispatcherService } from './webhook-dispatcher.service.js';
import { WebhookEndpointsController } from './webhook-endpoints.controller.js';
import { WebhookEndpointsService } from './webhook-endpoints.service.js';
import { WebhookHttpClient } from './webhook-http-client.js';

@Module({
  imports: [AuthModule],
  controllers: [WebhookEndpointsController],
  providers: [
    WebhookEndpointsService,
    WebhookDispatcherService,
    WebhookDeliveryService,
    WebhookHttpClient,
  ],
  exports: [WebhookDispatcherService, WebhookDeliveryService],
})
export class WebhooksModule {}
