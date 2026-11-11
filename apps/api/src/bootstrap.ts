import { type INestApplication, RequestMethod } from '@nestjs/common';
import helmet from 'helmet';

export const API_PREFIX = 'v1';

/**
 * HTTP-level setup shared by the real server and the end-to-end tests, so the
 * tests exercise the app exactly as it is served.
 */
export function configureApp(app: INestApplication): void {
  app.use(helmet());
  app.setGlobalPrefix(API_PREFIX, {
    // Health probes are infrastructure endpoints, not part of the versioned API.
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.enableShutdownHooks();
}
