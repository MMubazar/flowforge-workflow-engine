import { Injectable, type NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { runWithContext } from './request-context';

/**
 * Establishes the correlation context for every request.
 *
 * An inbound `x-request-id` is honoured so a trace started by a proxy or a caller stays
 * one trace; otherwise a fresh id is generated. It is echoed back on the response, which
 * is what lets a user paste an id from a failed request into a support conversation.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const inbound = request.headers['x-request-id'];
    const requestId =
      (typeof inbound === 'string' && inbound.trim().length > 0 && inbound.trim().slice(0, 128)) ||
      randomUUID();

    response.setHeader('x-request-id', requestId);

    runWithContext({ requestId }, () => next());
  }
}
