import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ReceivingAccountsController } from './receiving-accounts.controller.js';
import { ReceivingAccountsService } from './receiving-accounts.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ReceivingAccountsController],
  providers: [ReceivingAccountsService],
  exports: [ReceivingAccountsService],
})
export class ReceivingAccountsModule {}
