import { Module } from '@nestjs/common';
import { EXECUTION_EVENT_PUBLISHER } from '../execution-engine/interfaces/execution-event-publisher.interface';
import { RedisExecutionEventPublisher } from './redis-execution-event-publisher';

/**
 * Publisher only — no gateway, no Socket.IO. The engine (and therefore the worker
 * process) depends on this module; only the API process loads the gateway module.
 */
@Module({
  providers: [
    RedisExecutionEventPublisher,
    { provide: EXECUTION_EVENT_PUBLISHER, useExisting: RedisExecutionEventPublisher },
  ],
  exports: [EXECUTION_EVENT_PUBLISHER],
})
export class ExecutionEventPublisherModule {}
