import { isValidVpa } from '@paygate/shared';
import { z } from 'zod';
import { ReceivingAccountType } from '../../generated/prisma/client.js';

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_NUMBER = /^\d{9,18}$/;

const common = {
  /** A name for the merchant's own reference, e.g. "Main current account". */
  label: z.string().trim().min(1).max(60, 'label must be at most 60 characters').optional(),
  /** The account holder's name, shown to the customer when they pay. */
  payee_name: z
    .string('payee_name is required')
    .trim()
    .min(1, 'payee_name is required')
    .max(100, 'payee_name must be at most 100 characters'),
  make_default: z.boolean('make_default must be true or false').default(false),
};

const upiAccount = z.strictObject({
  ...common,
  type: z.literal(ReceivingAccountType.upi),
  vpa: z
    .string('vpa is required')
    .trim()
    .toLowerCase()
    .refine(isValidVpa, 'vpa must be a valid UPI id, like yourname@bank'),
});

const bankAccount = z.strictObject({
  ...common,
  type: z.literal(ReceivingAccountType.bank_account),
  account_number: z
    .string('account_number is required')
    .trim()
    .regex(ACCOUNT_NUMBER, 'account_number must be 9 to 18 digits'),
  ifsc: z
    .string('ifsc is required')
    .trim()
    .toUpperCase()
    .regex(IFSC, 'ifsc must be a valid 11-character IFSC code'),
});

export const createReceivingAccountSchema = z.discriminatedUnion(
  'type',
  [upiAccount, bankAccount],
  'type must be "upi" or "bank_account"',
);

export type CreateReceivingAccountInput = z.output<typeof createReceivingAccountSchema>;
