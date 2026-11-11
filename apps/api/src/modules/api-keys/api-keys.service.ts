import { Injectable } from '@nestjs/common';
import { generateId, IdPrefix, randomToken } from '@paygate/shared';
import { constantTimeEqual, sha256 } from '../../common/crypto/hash.js';
import { ApiError } from '../../common/errors/api-error.js';
import type { ApiKey, Mode } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

export interface CreatedApiKey {
  apiKey: ApiKey;
  /** The plain secret. Exists only in this return value; it is never stored. */
  secret: string;
}

const KEY_ID_RANDOM_LENGTH = 16;
const SECRET_LENGTH = 32;
const MAX_ACTIVE_KEYS_PER_MODE = 10;
/** `last_used_at` is refreshed at most this often, to avoid a write on every request. */
const LAST_USED_RESOLUTION_MS = 60_000;

@Injectable()
export class ApiKeysService {
  constructor(private readonly prisma: PrismaService) {}

  async create(merchantId: string, mode: Mode): Promise<CreatedApiKey> {
    const active = await this.prisma.apiKey.count({
      where: { merchantId, mode, revokedAt: null },
    });
    if (active >= MAX_ACTIVE_KEYS_PER_MODE) {
      throw ApiError.conflict(
        `You can have at most ${MAX_ACTIVE_KEYS_PER_MODE} active ${mode} keys. Revoke one first.`,
      );
    }

    const secret = randomToken(SECRET_LENGTH);
    const apiKey = await this.prisma.apiKey.create({
      data: {
        id: generateId(IdPrefix.ApiKey),
        merchantId,
        mode,
        // The mode is visible in the key id so a live key is never used by mistake.
        keyId: `pg_${mode}_${randomToken(KEY_ID_RANDOM_LENGTH)}`,
        secretHash: sha256(secret),
      },
    });
    return { apiKey, secret };
  }

  list(merchantId: string): Promise<ApiKey[]> {
    return this.prisma.apiKey.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revoke(merchantId: string, id: string): Promise<void> {
    // Scoped by merchant: another merchant's key id behaves exactly like a missing one.
    const { count } = await this.prisma.apiKey.updateMany({
      where: { id, merchantId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      throw ApiError.notFound('API key not found');
    }
  }

  /** The active key matching these credentials, or null. */
  async authenticate(keyId: string, secret: string): Promise<ApiKey | null> {
    const apiKey = await this.prisma.apiKey.findUnique({ where: { keyId } });
    // Hash and compare even when the key id is unknown, so both cases take the same time.
    const secretMatches = constantTimeEqual(sha256(secret), apiKey?.secretHash ?? sha256(''));
    if (!apiKey || apiKey.revokedAt || !secretMatches) {
      return null;
    }
    return apiKey;
  }

  async recordUse(apiKey: ApiKey): Promise<void> {
    const now = Date.now();
    if (apiKey.lastUsedAt && now - apiKey.lastUsedAt.getTime() < LAST_USED_RESOLUTION_MS) {
      return;
    }
    await this.prisma.apiKey.update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date(now) },
    });
  }
}
