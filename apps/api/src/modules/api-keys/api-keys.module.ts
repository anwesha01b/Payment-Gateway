import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { AccountController } from './account.controller.js';
import { MerchantApiGuard } from './merchant-api.guard.js';
import { ApiKeysController } from './api-keys.controller.js';
import { ApiKeysService } from './api-keys.service.js';

@Module({
  imports: [AuthModule, MerchantsModule],
  controllers: [ApiKeysController, AccountController],
  providers: [ApiKeysService, MerchantApiGuard],
  // Every merchant-facing module protects its endpoints with MerchantApiGuard.
  // AuthModule is re-exported because the guard is built inside each of those
  // modules, and needs the session service there to recognise dashboard sessions.
  exports: [ApiKeysService, MerchantApiGuard, AuthModule],
})
export class ApiKeysModule {}
