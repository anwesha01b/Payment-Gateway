import { z } from 'zod';

const email = z
  .string('email is required')
  .trim()
  .toLowerCase()
  .pipe(z.email('email must be a valid email address').max(254, 'email is too long'));

export const signupSchema = z.strictObject({
  name: z
    .string('name is required')
    .trim()
    .min(1, 'name is required')
    .max(120, 'name must be at most 120 characters'),
  email,
  password: z
    .string('password is required')
    .min(10, 'password must be at least 10 characters')
    .max(128, 'password must be at most 128 characters'),
});

export const loginSchema = z.strictObject({
  email,
  // No length rules here: the response must not reveal anything about the stored password.
  password: z.string('password is required').min(1, 'password is required').max(128),
});

export type SignupInput = z.output<typeof signupSchema>;
export type LoginInput = z.output<typeof loginSchema>;
