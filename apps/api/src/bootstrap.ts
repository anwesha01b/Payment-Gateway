import { RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { APP_CONFIG } from './config/config.module.js';
import { publicCors } from './common/http/public-cors.middleware.js';
import type { AppConfig } from './config/env.js';

export const API_PREFIX = 'v1';

/**
 * HTTP-level setup shared by the real server and the end-to-end tests, so the
 * tests exercise the app exactly as it is served.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);

  // Decides what `request.ip` is, which rate limiting keys on.
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet());
  app.use(`/${API_PREFIX}/checkout`, publicCors);
  app.setGlobalPrefix(API_PREFIX, {
    // Health probes are infrastructure endpoints, not part of the versioned API.
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.enableShutdownHooks();
}
