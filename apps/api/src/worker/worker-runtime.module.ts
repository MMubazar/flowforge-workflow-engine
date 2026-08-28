import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { LoggingModule } from '../common/logging/logging.module';
import { AppConfigModule } from '../config/config.module';
import { AuthModule } from '../modules/auth/auth.module';
import { CredentialsCoreModule } from '../modules/credentials/credentials-core.module';
import { ExecutionEngineModule } from '../modules/execution-engine/execution-engine.module';
import { ExecutionsModule } from '../modules/executions/executions.module';
import { LauncherModule } from '../modules/launcher/launcher.module';
import { SchedulesCoreModule } from '../modules/schedules/schedules-core.module';
import { WorkflowsRepositoryModule } from '../modules/workflows/workflows-repository.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RedisModule } from '../redis/redis.module';
import { ExecutionProcessor } from './execution-processor';
import { ScheduleProcessor } from './schedule-processor';

/**
 * The worker process's root module.
 *
 * It shares the engine, persistence, repository, credential store and launcher with the
 * API but binds none of the HTTP surface: no controllers, no Socket.IO gateway, and no
 * route that could return a credential. The only process-specific piece is the Code
 * node's sandbox, injected here by apps/worker.
 *
 * Two consumers run here: the execution queue and (Phase 3) the schedule queue.
 */
@Module({})
export class WorkerRuntimeModule {
  static forRoot(options: { codeRunner?: Provider } = {}): DynamicModule {
    return {
      module: WorkerRuntimeModule,
      imports: [
        AppConfigModule,
        LoggingModule,
        AuthModule,
        PrismaModule,
        RedisModule,
        ExecutionsModule,
        WorkflowsRepositoryModule,
        CredentialsCoreModule,
        LauncherModule,
        SchedulesCoreModule,
        ExecutionEngineModule.forRoot(
          options.codeRunner ? { codeRunner: options.codeRunner } : {},
        ),
      ],
      providers: [ExecutionProcessor, ScheduleProcessor],
    };
  }
}
