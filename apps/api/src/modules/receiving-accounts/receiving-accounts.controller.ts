import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { MerchantSession } from '../../common/http/request-auth.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import type { ReceivingAccount, ReceivingAccountType } from '../../generated/prisma/client.js';
import { CurrentSession, SessionGuard } from '../auth/session.guard.js';
import {
  type CreateReceivingAccountInput,
  createReceivingAccountSchema,
} from './receiving-accounts.schemas.js';
import { ReceivingAccountsService } from './receiving-accounts.service.js';

interface ReceivingAccountResponse {
  id: string;
  type: ReceivingAccountType;
  label: string;
  payee_name: string;
  vpa: string | null;
  /** Bank account numbers are only ever shown masked here. */
  account_number_last4: string | null;
  ifsc: string | null;
  is_default: boolean;
  created_at: string;
}

/** Dashboard endpoints where a merchant registers where their customers' money should go. */
@Controller('receiving-accounts')
@UseGuards(SessionGuard)
export class ReceivingAccountsController {
  constructor(private readonly accounts: ReceivingAccountsService) {}

  @Post()
  async create(
    @CurrentSession() session: MerchantSession,
    @Body(new ZodPipe(createReceivingAccountSchema)) body: CreateReceivingAccountInput,
  ): Promise<ReceivingAccountResponse> {
    return present(await this.accounts.create(session.merchantId, body));
  }

  @Get()
  async list(
    @CurrentSession() session: MerchantSession,
  ): Promise<{ items: ReceivingAccountResponse[] }> {
    const accounts = await this.accounts.list(session.merchantId);
    return { items: accounts.map(present) };
  }

  @Post(':id/default')
  @HttpCode(HttpStatus.OK)
  async makeDefault(
    @CurrentSession() session: MerchantSession,
    @Param('id') id: string,
  ): Promise<ReceivingAccountResponse> {
    return present(await this.accounts.makeDefault(session.merchantId, id));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentSession() session: MerchantSession, @Param('id') id: string): Promise<void> {
    await this.accounts.remove(session.merchantId, id);
  }
}

function present(account: ReceivingAccount): ReceivingAccountResponse {
  return {
    id: account.id,
    type: account.type,
    label: account.label,
    payee_name: account.payeeName,
    vpa: account.vpa,
    account_number_last4: account.accountNumberLast4,
    ifsc: account.ifsc,
    is_default: account.isDefault,
    created_at: account.createdAt.toISOString(),
  };
}
