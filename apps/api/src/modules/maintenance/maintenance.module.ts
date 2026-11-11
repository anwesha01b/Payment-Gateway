import { Module } from '@nestjs/common';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { BackgroundWorker } from './background-worker.js';
import { ExpiryService } from './expiry.service.js';

@Module({
  imports: [WebhooksModule],
  providers: [ExpiryService, BackgroundWorker],
  exports: [ExpiryService],
})
export class MaintenanceModule {}
