import { z } from 'zod';
import { ApiError } from '../errors/api-error.js';
import { ZodPipe } from './zod.pipe.js';

const pipe = new ZodPipe(
  z.strictObject({
    name: z.string('name is required').trim().min(1, 'name is required'),
    address: z.object({ pincode: z.string().length(6, 'pincode must be 6 digits') }).optional(),
  }),
);

function failure(value: unknown): ApiError {
  try {
    pipe.transform(value);
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }
  }
  throw new Error('expected the pipe to reject the value');
}

describe('ZodPipe', () => {
  it('returns the parsed value, with transformations applied', () => {
    expect(pipe.transform({ name: '  Asha  ' })).toEqual({ name: 'Asha' });
  });

  it('reports the message and the field of the first problem', () => {
    expect(failure({ name: '' })).toMatchObject({
      status: 400,
      message: 'name is required',
      field: 'name',
    });
  });

  it('uses a dotted path for a nested field', () => {
    expect(failure({ name: 'Asha', address: { pincode: '12' } }).field).toBe('address.pincode');
  });

  it('treats a missing body as an empty object', () => {
    expect(failure(undefined).field).toBe('name');
  });

  it('rejects unknown fields', () => {
    expect(failure({ name: 'Asha', role: 'admin' }).status).toBe(400);
  });
});
