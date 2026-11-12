import { Module } from '@nestjs/common';
import { ApiKeysModule } from '../api-keys/api-keys.module.js';
import { ReceivingAccountsModule } from '../receiving-accounts/receiving-accounts.module.js';
import { PaymentInstructionsService } from './payment-instructions.service.js';
import { PaymentVerificationService } from './payment-verification.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [ApiKeysModule, ReceivingAccountsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, PaymentInstructionsService, PaymentVerificationService],
  exports: [PaymentsService, PaymentVerificationService, PaymentInstructionsService],
})
export class PaymentsModule {}
