import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors/api-error.js';
import { IdempotencyStatus, type Prisma } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infra/prisma/errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { ApiCaller } from '../http/request-auth.js';

export type IdempotencyOutcome =
  /** First time this key is seen: run the request. */
  | { kind: 'proceed' }
  /** The request already ran: answer with what it returned. */
  | { kind: 'replay'; body: unknown };

/** A request that has held its key this long without finishing is assumed to have crashed. */
const ABANDONED_AFTER_MS = 5 * 60_000;

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async begin(caller: ApiCaller, key: string, requestHash: string): Promise<IdempotencyOutcome> {
    const id = identify(caller, key);
    try {
      // The primary key makes this insert the lock: of two simultaneous requests
      // with the same key, exactly one succeeds here.
      await this.prisma.idempotencyKey.create({ data: { ...id, requestHash } });
      return { kind: 'proceed' };
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }

    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { merchantId_mode_key: id },
    });
    if (!existing) {
      // The other request failed and released the key between our two queries.
      return this.begin(caller, key, requestHash);
    }
    if (existing.requestHash !== requestHash) {
      throw ApiError.conflict(
        'This Idempotency-Key was already used for a different request. Use a new key.',
      );
    }
    if (existing.status === IdempotencyStatus.completed) {
      return { kind: 'replay', body: existing.responseBody };
    }
    if (Date.now() - existing.createdAt.getTime() > ABANDONED_AFTER_MS) {
      await this.release(caller, key);
      return this.begin(caller, key, requestHash);
    }
    throw ApiError.conflict(
      'A request with this Idempotency-Key is still being processed. Retry shortly.',
    );
  }

  async complete(caller: ApiCaller, key: string, responseBody: unknown): Promise<void> {
    await this.prisma.idempotencyKey.update({
      where: { merchantId_mode_key: identify(caller, key) },
      data: {
        status: IdempotencyStatus.completed,
        responseBody: responseBody as Prisma.InputJsonValue,
      },
    });
  }

  /** Frees the key after a failed request, so the merchant can retry with it. */
  async release(caller: ApiCaller, key: string): Promise<void> {
    await this.prisma.idempotencyKey.deleteMany({
      where: { ...identify(caller, key), status: IdempotencyStatus.in_progress },
    });
  }
}

function identify(caller: ApiCaller, key: string) {
  return { merchantId: caller.merchantId, mode: caller.mode, key };
}
