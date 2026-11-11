import { DEVELOPMENT_ENCRYPTION_KEY, parseEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db',
  REDIS_URL: 'redis://localhost:6379',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('parseEnv', () => {
  it('applies defaults and coerces the port to a number', () => {
    expect(parseEnv({ ...valid, PORT: '4000' })).toEqual({
      ...valid,
      NODE_ENV: 'development',
      PORT: 4000,
      SESSION_TTL_SECONDS: 86_400,
      TRUST_PROXY_HOPS: 0,
    });
    expect(parseEnv(valid).PORT).toBe(3000);
  });

  it('names every missing variable', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it('rejects a database url of the wrong kind', () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejects an encryption key that is not 32 bytes', () => {
    expect(() => parseEnv({ ...valid, DATA_ENCRYPTION_KEY: 'c2hvcnQ=' })).toThrow(
      /DATA_ENCRYPTION_KEY/,
    );
  });

  it('refuses to start in production with the public development key', () => {
    const withDevKey = { ...valid, DATA_ENCRYPTION_KEY: DEVELOPMENT_ENCRYPTION_KEY };
    expect(parseEnv(withDevKey).DATA_ENCRYPTION_KEY).toBe(DEVELOPMENT_ENCRYPTION_KEY);
    expect(() => parseEnv({ ...withDevKey, NODE_ENV: 'production' })).toThrow(
      /DATA_ENCRYPTION_KEY/,
    );
  });

  it.each(['0', '70000', 'abc'])('rejects port %s', (port) => {
    expect(() => parseEnv({ ...valid, PORT: port })).toThrow(/PORT/);
  });
});
