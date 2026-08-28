import { Injectable, Scope, type LoggerService } from '@nestjs/common';
import pino, { type Logger as PinoInstance } from 'pino';
import { redactSecrets } from '../utils/redact';
import { getRequestContext } from './request-context';

/**
 * Structured logging (Phase 5).
 *
 * JSON in production, human-readable in development. Every line automatically carries the
 * correlation fields from the async context — requestId, and executionId/nodeId inside a
 * run — so a failed workflow can be traced across the API and the worker with one grep.
 *
 * Two safety properties are enforced here rather than left to callers:
 *  - `redact` scrubs known-sensitive paths at the pino level, so even a careless
 *    `logger.log({ headers })` cannot print an Authorization header;
 *  - structured metadata additionally goes through `redactSecrets`, which walks the whole
 *    object rather than a fixed path list.
 */
@Injectable({ scope: Scope.DEFAULT })
export class PinoLoggerService implements LoggerService {
  private readonly root: PinoInstance;

  constructor() {
    const level = process.env.LOG_LEVEL ?? 'info';
    const pretty = process.env.NODE_ENV !== 'production' && process.env.LOG_FORMAT !== 'json';

    this.root = pino({
      level: normaliseLevel(level),
      base: {
        service: process.env.SERVICE_NAME ?? 'api',
        env: process.env.NODE_ENV ?? 'development',
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'headers.authorization',
          'password',
          'passwordHash',
          'token',
          'accessToken',
          'refreshToken',
          'apiKey',
          '*.password',
          '*.token',
          '*.accessToken',
          '*.refreshToken',
        ],
        censor: '[REDACTED]',
      },
      ...(pretty
        ? {
            transport: {
              target: 'pino-pretty',
              options: {
                colorize: true,
                translateTime: 'HH:MM:ss.l',
                ignore: 'pid,hostname,service,env',
                messageFormat: '{context}{if requestId} [{requestId}]{end} {msg}',
              },
            },
          }
        : {}),
    });
  }

  /** Child logger for a subsystem, e.g. `logger.child('WorkflowExecutor')`. */
  child(context: string): PinoInstance {
    return this.root.child({ context });
  }

  log(message: unknown, ...optional: unknown[]): void {
    this.write('info', message, optional);
  }

  error(message: unknown, ...optional: unknown[]): void {
    this.write('error', message, optional);
  }

  warn(message: unknown, ...optional: unknown[]): void {
    this.write('warn', message, optional);
  }

  debug(message: unknown, ...optional: unknown[]): void {
    this.write('debug', message, optional);
  }

  verbose(message: unknown, ...optional: unknown[]): void {
    this.write('trace', message, optional);
  }

  fatal(message: unknown, ...optional: unknown[]): void {
    this.write('fatal', message, optional);
  }

  /**
   * Nest passes the calling class as the last argument and sometimes a stack trace as the
   * second, so the arguments are interpreted rather than blindly spread.
   */
  private write(level: pino.Level, message: unknown, optional: unknown[]): void {
    const context = typeof optional.at(-1) === 'string' ? (optional.at(-1) as string) : undefined;
    const rest = context ? optional.slice(0, -1) : optional;
    const stack = rest.find((value): value is string => typeof value === 'string');
    const meta = rest.find(
      (value): value is Record<string, unknown> =>
        value !== null && typeof value === 'object' && !Array.isArray(value),
    );

    const correlation = getRequestContext();

    this.root[level](
      {
        ...(context ? { context } : {}),
        ...(correlation ? redactSecrets(correlation) : {}),
        ...(meta ? { meta: redactSecrets(meta) } : {}),
        ...(stack ? { stack } : {}),
      },
      typeof message === 'string' ? message : JSON.stringify(redactSecrets(message)),
    );
  }
}

/**
 * Maps Nest's log levels onto pino's, so LOG_LEVEL keeps working across phases.
 *
 * The return type includes 'silent' — pino accepts it as a level string even though it is
 * not one of the six emitting levels.
 */
function normaliseLevel(level: string): pino.LevelWithSilent {
  switch (level.toLowerCase()) {
    case 'verbose':
      return 'trace';
    case 'log':
      return 'info';
    case 'debug':
      return 'debug';
    case 'warn':
      return 'warn';
    case 'error':
      return 'error';
    case 'fatal':
      return 'fatal';
    case 'silent':
      return 'silent';
    default:
      return (['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as string[]).includes(
        level.toLowerCase(),
      )
        ? (level.toLowerCase() as pino.Level)
        : 'info';
  }
}
