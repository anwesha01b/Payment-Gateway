import { z } from 'zod';
import { paginationFields } from '../../common/pagination/pagination.js';
import { utrField } from '../payments/payments.schemas.js';

export const createRefundSchema = z.strictObject({
  /** Paise to refund. Omit to refund everything not yet refunded. */
  amount: z
    .number('amount must be a number')
    .int('amount must be a whole number of paise')
    .min(1, 'amount must be at least 1 paise')
    .optional(),
  /** Bank reference of the refund transfer, if the merchant has already sent it. */
  utr: utrField.optional(),
  notes: z
    .record(z.string().min(1).max(40), z.string().max(256), 'notes must be an object of strings')
    .refine((notes) => Object.keys(notes).length <= 15, 'notes can have at most 15 keys')
    .optional(),
});

export const markRefundProcessedSchema = z.strictObject({ utr: utrField });

export const listRefundsSchema = z.strictObject({
  ...paginationFields,
  payment_id: z.string().max(64).optional(),
});

export type CreateRefundInput = z.output<typeof createRefundSchema>;
export type MarkRefundProcessedInput = z.output<typeof markRefundProcessedSchema>;
export type ListRefundsQuery = z.output<typeof listRefundsSchema>;
