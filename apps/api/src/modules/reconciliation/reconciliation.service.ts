import { Injectable } from '@nestjs/common';
import { formatAmount, IdPrefix } from '@paygate/shared';
import { ApiError } from '../../common/errors/api-error.js';
import { type Payment, PaymentStatus, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { canTransition } from '../payments/payment-state.js';
import { PaymentVerificationService } from '../payments/payment-verification.service.js';
import type { PaymentScope } from '../payments/payments.service.js';
import { extractClues, type StatementEntry } from './statement-matcher.js';

export type MatchOutcome =
  /** The line matched one open payment, which is now captured. */
  | 'matched'
  /** The line belongs to a payment that was captured earlier. */
  | 'already_captured'
  /** A payment was identified but the amounts differ. Nothing was changed. */
  | 'amount_mismatch'
  /** The line fits more than one open payment. Nothing was changed. */
  | 'ambiguous'
  /** A payment was identified but could not be captured; see `detail`. */
  | 'conflict'
  /** No payment fits this line. */
  | 'unmatched';

export interface MatchResult {
  index: number;
  outcome: MatchOutcome;
  payment_id?: string;
  detail?: string;
}

/**
 * Confirms payments from the merchant's bank statement: the strongest evidence
 * available that money arrived, short of a direct bank connection. The same
 * endpoint serves an automated feed, such as a script reading a bank's API.
 */
@Injectable()
export class ReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly verification: PaymentVerificationService,
  ) {}

  async match(scope: PaymentScope, entries: StatementEntry[]): Promise<MatchResult[]> {
    const results: MatchResult[] = [];
    // One at a time: each line is its own transaction, and an earlier line can
    // change what a later line matches.
    for (const [index, entry] of entries.entries()) {
      results.push({ index, ...(await this.matchEntry(scope, entry)) });
    }
    return results;
  }

  private async matchEntry(
    scope: PaymentScope,
    entry: StatementEntry,
  ): Promise<Omit<MatchResult, 'index'>> {
    const candidates = await this.findCandidates(scope, entry);
    const open = candidates.filter((payment) =>
      canTransition(payment.status, PaymentStatus.captured),
    );

    if (open.length > 1) {
      return { outcome: 'ambiguous', detail: `Fits ${open.length} open payments` };
    }
    const [payment] = open;
    if (!payment) {
      const captured = candidates.find((candidate) => candidate.status === PaymentStatus.captured);
      return captured
        ? { outcome: 'already_captured', payment_id: captured.id }
        : { outcome: 'unmatched' };
    }
    if (payment.amount !== entry.amount) {
      return {
        outcome: 'amount_mismatch',
        payment_id: payment.id,
        detail: `The payment is for ${formatAmount(payment.amount)}, but the statement line is for ${formatAmount(entry.amount)}`,
      };
    }

    try {
      await this.verification.confirmFromStatement(scope, payment.id, entry.utr);
      return { outcome: 'matched', payment_id: payment.id };
    } catch (error) {
      if (error instanceof ApiError) {
        return { outcome: 'conflict', payment_id: payment.id, detail: error.message };
      }
      throw error;
    }
  }

  private findCandidates(scope: PaymentScope, entry: StatementEntry): Promise<Payment[]> {
    const { utrs, references } = extractClues(entry);
    const clues: Prisma.PaymentWhereInput[] = [
      { utr: { in: utrs } },
      // Banks often upper-case narrations, so the reference is compared without case.
      ...references.map((reference) => ({
        id: { equals: `${IdPrefix.Payment}_${reference}`, mode: 'insensitive' as const },
      })),
    ];
    return this.prisma.payment.findMany({
      where: { merchantId: scope.merchantId, mode: scope.mode, OR: clues },
      take: 10,
    });
  }
}
