import { Currency, isValidAmount, MAX_AMOUNT, MIN_AMOUNT } from '@paygate/shared';
import { z } from 'zod';
import { paginationFields } from '../../common/pagination/pagination.js';

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

export const DEFAULT_EXPIRY_SECONDS = 30 * MINUTE;
const MIN_EXPIRY_SECONDS = 5 * MINUTE;
const MAX_EXPIRY_SECONDS = 7 * DAY;

const MAX_NOTES = 15;

function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol, username, password } = new URL(value);
  return (protocol === 'https:' || protocol === 'http:') && !username && !password;
}

export const createOrderSchema = z.strictObject({
  amount: z
    .number('amount is required and must be a number')
    .refine(
      isValidAmount,
      `amount must be a whole number of paise between ${MIN_AMOUNT} and ${MAX_AMOUNT}`,
    ),
  currency: z.literal(Currency.INR, 'currency must be "INR"').default(Currency.INR),
  /** The merchant's own reference, e.g. their invoice or cart number. */
  receipt: z.string().trim().min(1).max(64, 'receipt must be at most 64 characters').optional(),
  /** Where the hosted checkout page sends the customer once the order is paid. */
  callback_url: z
    .string()
    .trim()
    .max(2048, 'callback_url must be at most 2048 characters')
    .refine(isHttpUrl, 'callback_url must be an http or https URL')
    .optional(),
  /** Free-form key-value data the merchant wants to attach. */
  notes: z
    .record(
      z.string().min(1).max(40, 'notes keys must be at most 40 characters'),
      z
        .string('notes values must be strings')
        .max(256, 'notes values must be at most 256 characters'),
      'notes must be an object of string values',
    )
    .refine(
      (notes) => Object.keys(notes).length <= MAX_NOTES,
      `notes can have at most ${MAX_NOTES} keys`,
    )
    .optional(),
  /** Seconds the customer has to pay before the order expires. */
  expires_in: z
    .number('expires_in must be a number of seconds')
    .int('expires_in must be a whole number of seconds')
    .min(MIN_EXPIRY_SECONDS, `expires_in must be at least ${MIN_EXPIRY_SECONDS} seconds`)
    .max(MAX_EXPIRY_SECONDS, `expires_in must be at most ${MAX_EXPIRY_SECONDS} seconds`)
    .default(DEFAULT_EXPIRY_SECONDS),
});

export const listOrdersSchema = z.strictObject({
  ...paginationFields,
  receipt: z.string().max(64).optional(),
});

export type CreateOrderInput = z.output<typeof createOrderSchema>;
export type ListOrdersQuery = z.output<typeof listOrdersSchema>;
