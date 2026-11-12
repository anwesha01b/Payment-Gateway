import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import type { ApiCaller } from '../../common/http/request-auth.js';
import type { Mode } from '../../generated/prisma/client.js';
import { MerchantsService } from '../merchants/merchants.service.js';
import { MerchantApiGuard, CurrentApiCaller } from './merchant-api.guard.js';

interface AccountResponse {
  merchant_id: string;
  name: string;
  mode: Mode;
}

/** Lets an integration check that its API key works, and which mode it is in. */
@Controller('account')
@UseGuards(MerchantApiGuard)
export class AccountController {
  constructor(private readonly merchants: MerchantsService) {}

  @Get()
  async get(@CurrentApiCaller() caller: ApiCaller): Promise<AccountResponse> {
    const merchant = await this.merchants.findById(caller.merchantId);
    if (!merchant) {
      throw ApiError.unauthenticated('Invalid API key');
    }
    return { merchant_id: merchant.id, name: merchant.name, mode: caller.mode };
  }
}
