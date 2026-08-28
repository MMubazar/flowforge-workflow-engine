import { Injectable, Logger } from '@nestjs/common';
import { EXECUTION_EVENT_CHANNEL, type ExecutionEvent } from '@repo/shared';
import { RedisService } from '../../redis/redis.service';
import type { ExecutionEventPublisher } from '../execution-engine/interfaces/execution-event-publisher.interface';

/**
 * Publishes engine events onto a Redis pub/sub channel.
 *
 * This is what lets the worker emit events without knowing about WebSockets: the
 * API's gateway subscribes to the same channel and fans out to Socket.IO rooms.
 * Delivery is best-effort by design (see ExecutionEventPublisher) — a Redis hiccup
 * must never fail a workflow run.
 */
@Injectable()
export class RedisExecutionEventPublisher implements ExecutionEventPublisher {
  private readonly logger = new Logger(RedisExecutionEventPublisher.name);

  constructor(private readonly redis: RedisService) {}

  publish(event: ExecutionEvent): void {
    void this.redis.publisher
      .publish(EXECUTION_EVENT_CHANNEL, JSON.stringify(event))
      .catch((error: unknown) => {
        this.logger.warn(
          `Could not publish ${event.type} for execution ${event.executionId}: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      });
  }
}
