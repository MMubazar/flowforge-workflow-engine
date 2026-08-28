import type { ExecutionEvent } from '@repo/shared';

/**
 * How the engine tells the outside world what it is doing.
 *
 * Deliberately fire-and-forget and transport-free: the engine must not slow down
 * or fail because an event could not be delivered, and it must not know whether
 * events end up in Redis, Socket.IO, a log or nowhere at all.
 */
export interface ExecutionEventPublisher {
  publish(event: ExecutionEvent): void;
}

export const EXECUTION_EVENT_PUBLISHER = 'EXECUTION_EVENT_PUBLISHER';

/** Used where events are irrelevant (unit tests, one-off scripts). */
export class NoopExecutionEventPublisher implements ExecutionEventPublisher {
  publish(): void {
    // intentionally empty
  }
}
