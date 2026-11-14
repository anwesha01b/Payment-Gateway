import { RequestMethod } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { API_PREFIX } from '../src/bootstrap.js';
import { ROUTES } from '../src/modules/docs/routes.js';
import { createTestApp } from './support/test-app.js';

/** Routes served outside the versioned API. */
const UNVERSIONED = ['/health', '/health/ready', '/openapi.json', '/docs'];
/** The reference does not list itself. */
const UNDOCUMENTED = ['GET /openapi.json', 'GET /docs'];

/** Every route the running application has registered, as "METHOD /path/{param}". */
function registeredRoutes(app: NestExpressApplication): string[] {
  const routes: string[] = [];
  for (const controller of app.get(DiscoveryService, { strict: false }).getControllers()) {
    const prototype = Object.getPrototypeOf(controller.instance) as Record<string, unknown>;
    const base = Reflect.getMetadata('path', controller.metatype as object) as string;

    for (const name of Object.getOwnPropertyNames(prototype)) {
      const handler = prototype[name];
      const method =
        typeof handler === 'function'
          ? (Reflect.getMetadata('method', handler) as RequestMethod | undefined)
          : undefined;
      if (method === undefined) {
        continue;
      }
      const tail = Reflect.getMetadata('path', handler as object) as string;
      const path = `/${[base, tail].join('/')}`
        .replace(/\/+/g, '/')
        .replace(/\/$/, '')
        .replace(/:(\w+)/g, '{$1}');
      const served = UNVERSIONED.includes(path) ? path : `/${API_PREFIX}${path}`;
      routes.push(`${RequestMethod[method]} ${served}`);
    }
  }
  return routes;
}

describe('API reference (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('documents every route the application serves, and nothing it does not', () => {
    const registered = registeredRoutes(app)
      .filter((route) => !UNDOCUMENTED.includes(route))
      .sort();
    const documented = ROUTES.map((route) => `${route.method} ${route.path}`).sort();

    expect(registered.length).toBeGreaterThan(40);
    expect(documented).toEqual(registered);
  });

  it('serves a valid OpenAPI document', async () => {
    const response = await http().get('/openapi.json').expect(200);
    const document = response.body;

    expect(document.openapi).toBe('3.1.0');
    expect(Object.keys(document.paths)).toContain('/v1/orders');
    expect(document.components.securitySchemes).toHaveProperty('apiKey');

    // Every reference inside the document points at something that exists.
    const references = [...JSON.stringify(document).matchAll(/"#\/components\/schemas\/([^"]+)"/g)];
    expect(references.length).toBeGreaterThan(20);
    for (const [, name] of references) {
      expect(document.components.schemas).toHaveProperty(name!);
    }
  });

  it('describes request bodies from the real validation rules', async () => {
    const document = (await http().get('/openapi.json').expect(200)).body;
    const createOrder = document.paths['/v1/orders'].post;
    const body = createOrder.requestBody.content['application/json'].schema;

    expect(body.required).toEqual(['amount']);
    expect(body.additionalProperties).toBe(false);
    expect(body.properties.expires_in).toMatchObject({ minimum: 300, maximum: 604800 });
    expect(body.properties.currency.default).toBe('INR');
    expect(createOrder.parameters).toContainEqual(
      expect.objectContaining({ name: 'Idempotency-Key', in: 'header' }),
    );
    expect(createOrder.security).toEqual([{ apiKey: [] }, { session: [] }]);
  });

  it('describes path, query and paging parameters', async () => {
    const document = (await http().get('/openapi.json').expect(200)).body;
    const list = document.paths['/v1/payments'].get;
    const names = list.parameters.map((parameter: { name: string }) => parameter.name);
    expect(names).toEqual(
      expect.arrayContaining(['limit', 'starting_after', 'order_id', 'status']),
    );

    const fetch = document.paths['/v1/payments/{id}'].get;
    expect(fetch.parameters).toContainEqual(
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    );
    expect(document.paths['/v1/checkout/orders/{orderId}'].get.security).toEqual([]);
  });

  it('serves a readable reference page that needs no scripts', async () => {
    const response = await http().get('/docs').expect(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('PayGate API reference');
    expect(response.text).toContain('/v1/orders/{orderId}/payments');
    expect(response.text).not.toContain('<script');
  });
});
