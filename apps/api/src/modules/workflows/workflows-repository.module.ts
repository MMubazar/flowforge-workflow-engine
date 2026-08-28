import { Module } from '@nestjs/common';
import { WorkflowsRepository } from './workflows.repository';

/**
 * Shared by the API (WorkflowsModule) and the worker runtime, so neither has to
 * import the other's controllers or queue wiring.
 */
@Module({
  providers: [WorkflowsRepository],
  exports: [WorkflowsRepository],
})
export class WorkflowsRepositoryModule {}
