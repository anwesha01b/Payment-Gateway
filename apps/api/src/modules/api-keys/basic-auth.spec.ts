import { parseBasicAuth } from './basic-auth.js';

const encode = (value: string) => `Basic ${Buffer.from(value).toString('base64')}`;

describe('parseBasicAuth', () => {
  it('splits the key id and secret', () => {
    expect(parseBasicAuth(encode('pg_test_abc:s3cret'))).toEqual({
      username: 'pg_test_abc',
      password: 's3cret',
    });
  });

  it('keeps colons that are part of the password', () => {
    expect(parseBasicAuth(encode('id:pass:word'))?.password).toBe('pass:word');
  });

  it.each([
    ['no header', undefined],
    ['another scheme', 'Bearer abc'],
    ['no colon', encode('justonevalue')],
    ['an empty username', encode(':secret')],
    ['an empty password', encode('id:')],
    ['text that is not base64', 'Basic !!!'],
  ])('returns null for %s', (_name, header) => {
    expect(parseBasicAuth(header)).toBeNull();
  });
});
