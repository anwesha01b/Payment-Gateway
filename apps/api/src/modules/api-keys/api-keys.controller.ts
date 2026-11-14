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
import { z } from 'zod';
import type { MerchantSession } from '../../common/http/request-auth.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import { type ApiKey, Mode } from '../../generated/prisma/client.js';
import { CurrentSession, SessionGuard } from '../auth/session.guard.js';
import { ApiKeysService } from './api-keys.service.js';

export const createApiKeySchema = z.strictObject({
  mode: z.enum(Mode, 'mode must be "test" or "live"').default(Mode.test),
});
type CreateApiKeyInput = z.output<typeof createApiKeySchema>;

interface ApiKeyResponse {
  id: string;
  key_id: string;
  mode: Mode;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

/** Key management for the dashboard. The keys themselves authenticate the merchant API. */
@Controller('api-keys')
@UseGuards(SessionGuard)
export class ApiKeysController {
  constructor(private readonly apiKeys: ApiKeysService) {}

  /** The only response that ever contains the secret. */
  @Post()
  async create(
    @CurrentSession() session: MerchantSession,
    @Body(new ZodPipe(createApiKeySchema)) body: CreateApiKeyInput,
  ): Promise<ApiKeyResponse & { key_secret: string }> {
    const { apiKey, secret } = await this.apiKeys.create(session.merchantId, body.mode);
    return { ...present(apiKey), key_secret: secret };
  }

  @Get()
  async list(@CurrentSession() session: MerchantSession): Promise<{ items: ApiKeyResponse[] }> {
    const apiKeys = await this.apiKeys.list(session.merchantId);
    return { items: apiKeys.map(present) };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(@CurrentSession() session: MerchantSession, @Param('id') id: string): Promise<void> {
    await this.apiKeys.revoke(session.merchantId, id);
  }
}

function present(apiKey: ApiKey): ApiKeyResponse {
  return {
    id: apiKey.id,
    key_id: apiKey.keyId,
    mode: apiKey.mode,
    created_at: apiKey.createdAt.toISOString(),
    last_used_at: apiKey.lastUsedAt?.toISOString() ?? null,
    revoked_at: apiKey.revokedAt?.toISOString() ?? null,
  };
}
