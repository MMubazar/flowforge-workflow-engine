import { Module } from '@nestjs/common';
import { ExecutionsModule } from '../executions/executions.module';
import { LauncherModule } from '../launcher/launcher.module';
import { SchedulesCoreModule } from '../schedules/schedules-core.module';
import { WorkflowsController } from './workflows.controller';
import { WorkflowsRepositoryModule } from './workflows-repository.module';
import { WorkflowsService } from './workflows.service';

/**
 * The engine is a global module (ExecutionEngineModule.forRoot), so GraphValidator
 * is injectable here without importing it.
 */
@Module({
  imports: [WorkflowsRepositoryModule, ExecutionsModule, LauncherModule, SchedulesCoreModule],
  controllers: [WorkflowsController],
  providers: [WorkflowsService],
  exports: [WorkflowsService],
})
export class WorkflowsModule {}
