import { HttpStatus } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Lets any website's JavaScript call the routes this is mounted on.
 *
 * Mounted only on the checkout routes. That is safe because they are public by
 * design: they take no cookie, session or API key, so a page on another origin
 * gains nothing it could not get by calling them directly. The rest of the API
 * stays unreachable from browsers on other origins.
 */
export function publicCors(request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Access-Control-Allow-Origin', '*');
  // Overrides the same-origin default set for the rest of the API.
  response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  if (request.method === 'OPTIONS') {
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    response.setHeader('Access-Control-Allow-Headers', 'content-type');
    response.setHeader('Access-Control-Max-Age', '86400');
    response.status(HttpStatus.NO_CONTENT).end();
    return;
  }
  next();
}
