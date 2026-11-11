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
      WORKERS_ENABLED: true,
      WORKER_POLL_INTERVAL_MS: 1000,
      WEBHOOK_ALLOW_PRIVATE_ADDRESSES: true,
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

  it('allows webhooks to private addresses everywhere except production, unless told otherwise', () => {
    const production = { ...valid, NODE_ENV: 'production' };
    expect(parseEnv(valid).WEBHOOK_ALLOW_PRIVATE_ADDRESSES).toBe(true);
    expect(parseEnv(production).WEBHOOK_ALLOW_PRIVATE_ADDRESSES).toBe(false);
    expect(
      parseEnv({ ...valid, WEBHOOK_ALLOW_PRIVATE_ADDRESSES: 'false' })
        .WEBHOOK_ALLOW_PRIVATE_ADDRESSES,
    ).toBe(false);
  });

  it('reads boolean flags strictly', () => {
    expect(parseEnv({ ...valid, WORKERS_ENABLED: 'false' }).WORKERS_ENABLED).toBe(false);
    expect(() => parseEnv({ ...valid, WORKERS_ENABLED: 'yes' })).toThrow(/WORKERS_ENABLED/);
  });

  it.each(['0', '70000', 'abc'])('rejects port %s', (port) => {
    expect(() => parseEnv({ ...valid, PORT: port })).toThrow(/PORT/);
  });
});
