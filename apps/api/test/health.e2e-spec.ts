import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { RedisService } from '../src/infra/redis/redis.service.js';

// Runs against the real Postgres and Redis from docker-compose.yml.
describe('Health and error handling (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health reports the process is alive', async () => {
    const response = await request(app.getHttpServer()).get('/health').expect(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /health/ready reports database and redis are reachable', async () => {
    const response = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(response.body).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('GET /health/ready returns 503 when a dependency is down', async () => {
    const redis = app.get(RedisService);
    const spy = vi.spyOn(redis, 'isHealthy').mockResolvedValue(false);
    try {
      const response = await request(app.getHttpServer()).get('/health/ready').expect(503);
      expect(response.body).toEqual({
        status: 'unavailable',
        checks: { database: 'up', redis: 'down' },
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('returns the standard error shape with a request id for an unknown route', async () => {
    const response = await request(app.getHttpServer()).get('/v1/does-not-exist').expect(404);
    expect(response.body.error.code).toBe('NOT_FOUND_ERROR');
    expect(response.body.error.request_id).toBe(response.headers['x-request-id']);
  });

  it('reuses a well-formed request id from the caller and replaces a malformed one', async () => {
    const reused = await request(app.getHttpServer())
      .get('/health')
      .set('x-request-id', 'client-trace-0001');
    expect(reused.headers['x-request-id']).toBe('client-trace-0001');

    const replaced = await request(app.getHttpServer())
      .get('/health')
      .set('x-request-id', 'bad id with spaces');
    expect(replaced.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sends security headers', async () => {
    const response = await request(app.getHttpServer()).get('/health');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
