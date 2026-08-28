import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { tap } from 'rxjs';
import type { AuthenticatedRequest } from '../../modules/auth/decorators/current-auth.decorator';
import { PinoLoggerService } from './pino-logger.service';
import { enrichContext } from './request-context';

/**
 * One structured line per request: method, path, status, duration.
 *
 * It also enriches the correlation context with the authenticated user once the guards
 * have run, so every log line emitted *later* in the request names who caused it.
 *
 * Paths are logged as the matched route where possible, not the raw URL: a URL can contain
 * a workflow id, and a metrics label with unbounded cardinality is a liability.
 */
@Injectable()
export class HttpLoggingInterceptor implements NestInterceptor {
  private readonly logger;

  constructor(pinoLogger: PinoLoggerService) {
    this.logger = pinoLogger.child('HTTP');
  }

  intercept(context: ExecutionContext, next: CallHandler): ReturnType<CallHandler['handle']> {
    if (context.getType() !== 'http') return next.handle();

    const request = context.switchToHttp().getRequest<AuthenticatedRequest & Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const startedAt = process.hrtime.bigint();

    if (request.auth) {
      enrichContext({
        userId: request.auth.userId,
        organizationId: request.auth.organizationId,
      });
    }

    const finish = (error?: unknown): void => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const status = error ? errorStatus(error) : response.statusCode;

      const payload = {
        method: request.method,
        route: (request.route as { path?: string } | undefined)?.path ?? request.path,
        status,
        durationMs: Math.round(durationMs * 100) / 100,
      };

      if (status >= 500) this.logger.error(payload, 'request failed');
      else if (status >= 400) this.logger.warn(payload, 'request rejected');
      else this.logger.info(payload, 'request');
    };

    return next.handle().pipe(
      tap({
        next: () => finish(),
        error: (error: unknown) => finish(error),
      }),
    );
  }
}

function errorStatus(error: unknown): number {
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : 500;
}
