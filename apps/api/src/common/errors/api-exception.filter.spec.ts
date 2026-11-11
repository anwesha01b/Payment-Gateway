import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ErrorCode } from '@paygate/shared';
import { ApiError } from './api-error.js';
import { normalize } from './api-exception.filter.js';

describe('normalize', () => {
  it('passes an ApiError through with its field', () => {
    expect(normalize(ApiError.badRequest('amount must be an integer', 'amount'))).toEqual({
      status: 400,
      code: ErrorCode.BadRequest,
      description: 'amount must be an integer',
      field: 'amount',
    });
  });

  it('maps a framework client error to the matching code', () => {
    expect(normalize(new NotFoundException('Cannot GET /nope'))).toEqual({
      status: 404,
      code: ErrorCode.NotFound,
      description: 'Cannot GET /nope',
    });
  });

  it('hides the message of a framework server error', () => {
    expect(normalize(new ServiceUnavailableException('pool exhausted at 10.0.0.4'))).toEqual({
      status: 503,
      code: ErrorCode.ServiceUnavailable,
      description: 'Something went wrong on our side',
    });
  });

  it('hides the details of an unexpected error', () => {
    expect(normalize(new Error('connect ECONNREFUSED 10.0.0.4:5432'))).toEqual({
      status: 500,
      code: ErrorCode.Server,
      description: 'Something went wrong on our side',
    });
  });
});
