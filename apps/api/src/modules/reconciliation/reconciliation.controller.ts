import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { isValidAmount } from '@paygate/shared';
import { z } from 'zod';
import type { ApiCaller } from '../../common/http/request-auth.js';
import { ZodPipe } from '../../common/validation/zod.pipe.js';
import { MerchantApiGuard, CurrentApiCaller } from '../api-keys/merchant-api.guard.js';
import { utrField } from '../payments/payments.schemas.js';
import {
  type MatchOutcome,
  type MatchResult,
  ReconciliationService,
} from './reconciliation.service.js';

const MAX_ENTRIES = 500;

const entrySchema = z
  .strictObject({
    amount: z
      .number('amount is required and must be a number')
      .refine(isValidAmount, 'amount must be a whole number of paise'),
    utr: utrField.optional(),
    description: z.string().max(500, 'description must be at most 500 characters').optional(),
  })
  .refine((entry) => entry.utr !== undefined || entry.description !== undefined, {
    message: 'each entry needs a utr or a description',
  });

export const matchSchema = z.strictObject({
  entries: z
    .array(entrySchema, 'entries must be a list of statement lines')
    .min(1, 'entries must contain at least one statement line')
    .max(MAX_ENTRIES, `entries can contain at most ${MAX_ENTRIES} statement lines`),
});
type MatchInput = z.output<typeof matchSchema>;

interface MatchResponse {
  results: MatchResult[];
  summary: Record<MatchOutcome, number>;
}

@Controller('reconciliation')
@UseGuards(MerchantApiGuard)
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  /**
   * Takes credit lines from the merchant's bank statement and captures the
   * payments they prove. Safe to send the same statement twice.
   */
  @Post('match')
  @HttpCode(HttpStatus.OK)
  async match(
    @CurrentApiCaller() caller: ApiCaller,
    @Body(new ZodPipe(matchSchema)) body: MatchInput,
  ): Promise<MatchResponse> {
    const results = await this.reconciliation.match(caller, body.entries);
    const summary: MatchResponse['summary'] = {
      matched: 0,
      already_captured: 0,
      amount_mismatch: 0,
      ambiguous: 0,
      conflict: 0,
      unmatched: 0,
    };
    for (const result of results) {
      summary[result.outcome] += 1;
    }
    return { results, summary };
  }
}
