import { Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';

@Module({
  imports: [MerchantsModule],
  controllers: [AuthController],
  providers: [AuthService, PasswordHasher, SessionService, SessionGuard],
  // Other modules protect their dashboard endpoints with SessionGuard.
  exports: [SessionService, SessionGuard],
})
export class AuthModule {}
