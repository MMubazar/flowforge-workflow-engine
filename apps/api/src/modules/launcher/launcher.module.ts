import { Module } from '@nestjs/common';
import { ExecutionsModule } from '../executions/executions.module';
import { QueueModule } from '../queue/queue.module';
import { WorkflowsRepositoryModule } from '../workflows/workflows-repository.module';
import { ExecutionLauncherService } from './execution-launcher.service';

/**
 * No controllers: the launcher is infrastructure shared by the run endpoint, the
 * webhook endpoints and the schedule processor.
 */
@Module({
  imports: [WorkflowsRepositoryModule, ExecutionsModule, QueueModule],
  providers: [ExecutionLauncherService],
  exports: [ExecutionLauncherService],
})
export class LauncherModule {}
