import { RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { APP_CONFIG } from './config/config.module.js';
import { publicCors } from './common/http/public-cors.middleware.js';
import type { AppConfig } from './config/env.js';

export const API_PREFIX = 'v1';

const MAX_REQUEST_BODY = '1mb';

/**
 * HTTP-level setup shared by the real server and the end-to-end tests, so the
 * tests exercise the app exactly as it is served.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);

  // Decides what `request.ip` is, which rate limiting keys on.
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet());
  // Room for the largest legitimate request, a 500-line bank statement (about
  // 250 KB), and no more. The default of 100 KB rejected those statements.
  app.useBodyParser('json', { limit: MAX_REQUEST_BODY });
  app.use(`/${API_PREFIX}/checkout`, publicCors);
  app.setGlobalPrefix(API_PREFIX, {
    // Health probes are infrastructure endpoints, not part of the versioned API.
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      // The API reference describes every version, so it sits beside them.
      { path: 'openapi.json', method: RequestMethod.GET },
      { path: 'docs', method: RequestMethod.GET },
    ],
  });
  app.enableShutdownHooks();
}
