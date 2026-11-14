import { z } from 'zod';
import { listOf, pageOf, RESOURCES } from './resources.js';
import { type Access, type DocumentedRoute, ROUTES } from './routes.js';

type Json = Record<string, unknown>;

const PAGE = /^Page<(\w+)>$/;
const LIST = /^List<(\w+)>$/;

const SECURITY: Record<Access, Json[]> = {
  merchant: [{ apiKey: [] }, { session: [] }],
  session: [{ session: [] }],
  order: [],
  none: [],
};

const ACCESS_NOTE: Record<Access, string> = {
  merchant: 'Requires an API key, or a dashboard session with the `X-PayGate-Mode` header.',
  session: 'Requires a dashboard session.',
  order: 'No credentials: knowing the order id grants access. Callable from any website.',
  none: 'No credentials needed.',
};

/** Turns a validation schema into the JSON Schema of what a caller may send. */
function describeInput(schema: z.ZodType): Json {
  const { $schema: _dialect, ...jsonSchema } = z.toJSONSchema(schema, {
    io: 'input',
    // A few rules (custom checks) have no JSON Schema equivalent; they still
    // apply, and the API explains them when a request breaks one.
    unrepresentable: 'any',
  }) as Json;
  return jsonSchema;
}

function responseSchema(returns: string): Json {
  const paged = PAGE.exec(returns)?.[1];
  if (paged) {
    return pageOf(paged);
  }
  const whole = LIST.exec(returns)?.[1];
  return whole ? listOf(whole) : { $ref: `#/components/schemas/${returns}` };
}

function parameters(route: DocumentedRoute): Json[] {
  const fromPath = [...route.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));

  const query = route.query ? describeInput(route.query) : undefined;
  const fromQuery = Object.entries((query?.properties ?? {}) as Record<string, Json>).map(
    ([name, schema]) => ({ name, in: 'query', required: false, schema }),
  );

  const idempotency = route.idempotent
    ? [
        {
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          schema: { type: 'string', maxLength: 255 },
          description:
            'Makes the request safe to repeat: the same key returns the first response instead of acting twice.',
        },
      ]
    : [];
  return [...fromPath, ...fromQuery, ...idempotency];
}

function operation(route: DocumentedRoute): Json {
  const status = String(route.status ?? 200);
  const error = (description: string): Json => ({
    description,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  });

  return {
    tags: [route.group],
    summary: route.summary,
    description: ACCESS_NOTE[route.access],
    security: SECURITY[route.access],
    parameters: parameters(route),
    ...(route.body
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: describeInput(route.body) } },
          },
        }
      : {}),
    responses: {
      [status]: route.returns
        ? {
            description: 'Success',
            content: { 'application/json': { schema: responseSchema(route.returns) } },
          }
        : { description: 'Success, with no content' },
      '4XX': error('The request was refused. See `error.code` and `error.description`.'),
      '5XX': error('Something went wrong on the server. Safe to retry.'),
    },
  };
}

/** The whole API as an OpenAPI 3.1 document, built from the route list. */
export function buildOpenApiDocument(): Json {
  const paths: Record<string, Json> = {};
  for (const route of ROUTES) {
    (paths[route.path] ??= {})[route.method.toLowerCase()] = operation(route);
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'PayGate API',
      version: '1.0.0',
      description:
        'Payments that go directly into the merchant’s own bank account. ' +
        'Amounts are integers in paise. Lists are newest first and paged with `limit` and `starting_after`.',
    },
    tags: [...new Set(ROUTES.map((route) => route.group))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        apiKey: {
          type: 'http',
          scheme: 'basic',
          description:
            'Key id as the username, key secret as the password. The key decides the mode.',
        },
        session: {
          type: 'http',
          scheme: 'bearer',
          description:
            'The token from signing in. Send `X-PayGate-Mode: test` or `live` to choose the mode.',
        },
      },
      schemas: RESOURCES,
    },
  };
}
