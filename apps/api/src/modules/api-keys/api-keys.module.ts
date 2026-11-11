import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { AccountController } from './account.controller.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { ApiKeysController } from './api-keys.controller.js';
import { ApiKeysService } from './api-keys.service.js';

@Module({
  imports: [AuthModule, MerchantsModule],
  controllers: [ApiKeysController, AccountController],
  providers: [ApiKeysService, ApiKeyGuard],
  // Every merchant-facing module protects its endpoints with ApiKeyGuard.
  exports: [ApiKeysService, ApiKeyGuard],
})
export class ApiKeysModule {}
