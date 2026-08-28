import { Module } from '@nestjs/common';
import { WorkflowsRepositoryModule } from '../workflows/workflows-repository.module';
import { ExecutionEventsGateway } from './execution-events.gateway';

/**
 * API-process only: the worker must not open a WebSocket server.
 *
 * The repository is imported so the gateway can verify that a client asking to watch a
 * workflow actually belongs to that workflow's organization.
 */
@Module({
  imports: [WorkflowsRepositoryModule],
  providers: [ExecutionEventsGateway],
})
export class ExecutionEventsModule {}
