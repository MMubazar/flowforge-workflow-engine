import { Logger, Module, type NestModule, type MiddlewareConsumer } from '@nestjs/common';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { EXECUTION_QUEUE_NAME, SCHEDULE_QUEUE_NAME } from '@repo/shared';
import { Queue } from 'bullmq';
import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppConfigService } from '../../config/app-config.service';
import { RedisService } from '../../redis/redis.service';

const BASE_PATH = '/admin/queues';

/**
 * Bull Board (Phase 5): inspect, retry and drain queue jobs.
 *
 * **Disabled unless `BULL_BOARD_USER` and `BULL_BOARD_PASSWORD` are both set.** The
 * dashboard can retry and delete jobs, so an open one is a remote-control panel for the
 * platform. Secure-by-default here means "not mounted at all".
 *
 * It authenticates with HTTP Basic rather than the app's session token, because it is a
 * server-rendered page navigated to directly — a browser cannot attach an Authorization
 * bearer to a top-level navigation. Comparison is constant-time.
 */
@Module({})
export class QueueDashboardModule implements NestModule {
  private readonly logger = new Logger(QueueDashboardModule.name);

  constructor(
    private readonly config: AppConfigService,
    private readonly redis: RedisService,
  ) {}

  configure(consumer: MiddlewareConsumer): void {
    const credentials = this.config.bullBoard;

    if (!credentials) {
      this.logger.log(
        'Queue dashboard disabled (set BULL_BOARD_USER and BULL_BOARD_PASSWORD to enable)',
      );
      return;
    }

    const serverAdapter = new ExpressAdapter();
    serverAdapter.setBasePath(BASE_PATH);

    const connection = this.redis.createQueueConnection();
    createBullBoard({
      queues: [
        new BullMQAdapter(new Queue(EXECUTION_QUEUE_NAME, { connection })),
        new BullMQAdapter(new Queue(SCHEDULE_QUEUE_NAME, { connection })),
      ],
      serverAdapter,
    });

    consumer
      .apply(basicAuth(credentials), serverAdapter.getRouter() as never)
      .forRoutes(BASE_PATH, `${BASE_PATH}/*`);

    this.logger.log(`Queue dashboard mounted at ${BASE_PATH} (basic auth)`);
  }
}

function basicAuth(credentials: { user: string; password: string }) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const header = request.headers.authorization ?? '';
    const [scheme, encoded] = header.split(' ');

    if (scheme?.toLowerCase() === 'basic' && encoded) {
      const [user, ...rest] = Buffer.from(encoded, 'base64').toString('utf8').split(':');
      const password = rest.join(':');

      if (
        user !== undefined &&
        safeEquals(user, credentials.user) &&
        safeEquals(password, credentials.password)
      ) {
        next();
        return;
      }
    }

    response
      .status(401)
      .setHeader('www-authenticate', 'Basic realm="FlowForge queues", charset="UTF-8"')
      .end('Authentication required');
  };
}

function safeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
