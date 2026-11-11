import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ApiError } from '../errors/api-error.js';

/**
 * Validates and types a request body, query or param against a Zod schema.
 * Usage: `@Body(new ZodPipe(signupSchema)) body: SignupInput`.
 */
export class ZodPipe<Schema extends z.ZodType> implements PipeTransform<unknown, z.output<Schema>> {
  constructor(private readonly schema: Schema) {}

  transform(value: unknown): z.output<Schema> {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) {
      return result.data;
    }
    // Report one problem at a time, with the field it belongs to.
    const issue = result.error.issues[0];
    const field = issue?.path.join('.');
    throw ApiError.badRequest(issue?.message ?? 'Invalid request', field || undefined);
  }
}
