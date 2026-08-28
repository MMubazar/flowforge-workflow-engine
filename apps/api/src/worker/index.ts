/**
 * Public entry point for the worker process (`apps/worker` imports this).
 *
 * The worker app stays deliberately thin: it supplies the isolated-vm sandbox — the
 * only piece that must not exist in the API process — and starts this runtime.
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Provider } from '@nestjs/common';
import { PinoLoggerService } from '../common/logging/pino-logger.service';
import { WorkerRuntimeModule } from './worker-runtime.module';

export { WorkerRuntimeModule } from './worker-runtime.module';
export { ExecutionProcessor } from './execution-processor';
export { ScheduleProcessor } from './schedule-processor';
export {
  CODE_RUNNER,
  type CodeRunner,
  type CodeRunnerParams,
} from '../modules/execution-engine/interfaces/code-runner.interface';
export { NodeExecutionError } from '../modules/execution-engine/errors/node-execution.error';

export interface BootstrapWorkerOptions {
  /** Provider for the CODE_RUNNER token. Omit to disable the Code node. */
  codeRunner?: Provider;
}

export async function bootstrapWorker(options: BootstrapWorkerOptions = {}): Promise<void> {
  const logger = new Logger('Worker');

  const app = await NestFactory.createApplicationContext(
    WorkerRuntimeModule.forRoot(options.codeRunner ? { codeRunner: options.codeRunner } : {}),
    { bufferLogs: true },
  );

  // Same structured output as the API, so one log pipeline covers both processes.
  app.useLogger(app.get(PinoLoggerService));
  app.flushLogs();

  app.enableShutdownHooks();

  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`Received ${signal}; draining in-flight executions…`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  logger.log('Worker ready');
}
