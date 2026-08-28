import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { CredentialsCoreModule } from '../credentials/credentials-core.module';
import { ExecutionEventPublisherModule } from '../events/execution-event-publisher.module';
import { ExecutionsModule } from '../executions/executions.module';
import { AnthropicProviderService } from './ai/anthropic-provider.service';
import { GoogleApiService } from './google/google-api.service';
import { SafeHttpService } from './http/safe-http.service';
import { SsrfGuardService } from './http/ssrf-guard.service';
import { CODE_RUNNER } from './interfaces/code-runner.interface';
import { NODE_EXECUTORS } from './interfaces/node-executor.interface';
import { AiModelExecutor } from './nodes/ai-model.executor';
import { CodeExecutor } from './nodes/code.executor';
import { GmailSendExecutor } from './nodes/gmail-send.executor';
import { GoogleSheetsAppendRowExecutor } from './nodes/google-sheets-append.executor';
import { HttpRequestExecutor } from './nodes/http-request.executor';
import { ScheduleTriggerExecutor } from './nodes/schedule-trigger.executor';
import { LogOutputExecutor } from './nodes/log-output.executor';
import { SetDataExecutor } from './nodes/set-data.executor';
import { WebhookTriggerExecutor } from './nodes/webhook-trigger.executor';
import { UnavailableCodeRunner } from './sandbox/unavailable-code-runner';
import { ExpressionResolverService } from './services/expression-resolver.service';
import { GraphValidatorService } from './services/graph-validator.service';
import { InputResolverService } from './services/input-resolver.service';
import { NodeLoggerFactory } from './services/node-logger.factory';
import { NodeRegistryService } from './services/node-registry.service';
import { TopologicalSorterService } from './services/topological-sorter.service';
import { WorkflowExecutorService } from './services/workflow-executor.service';

/**
 * ---------------------------------------------------------------------------
 * THE registration point for node types.
 *
 * To add an integration (Lead Research, AI Reply Classifier, CRM Update, ...):
 *   1. add the type + Zod config schema + node definition in @repo/shared
 *   2. write one executor class implementing INodeExecutor
 *   3. add it to this array
 * No change to the engine, the validator, the API or the canvas is required.
 * ---------------------------------------------------------------------------
 */
const nodeExecutors = [
  WebhookTriggerExecutor,
  ScheduleTriggerExecutor,
  HttpRequestExecutor,
  SetDataExecutor,
  LogOutputExecutor,
  AiModelExecutor,
  CodeExecutor,
  GmailSendExecutor,
  GoogleSheetsAppendRowExecutor,
];

/**
 * Registered once per process, as a *global* dynamic module.
 *
 * Why dynamic: the Code node's sandbox implementation differs by process. The
 * worker passes the isolated-vm runner (the only process allowed to execute user
 * JavaScript); the API leaves the default, which always refuses. Why global: the
 * engine is infrastructure for the whole process, and making it global means
 * feature modules inject GraphValidatorService or WorkflowExecutorService without
 * re-importing — and, importantly, without the engine ever being instantiated twice.
 */
@Module({})
export class ExecutionEngineModule {
  static forRoot(options: { codeRunner?: Provider } = {}): DynamicModule {
    const codeRunner: Provider =
      options.codeRunner ?? { provide: CODE_RUNNER, useClass: UnavailableCodeRunner };

    return {
      module: ExecutionEngineModule,
      global: true,
      imports: [ExecutionsModule, ExecutionEventPublisherModule, CredentialsCoreModule],
      providers: [
        ...nodeExecutors,
        {
          provide: NODE_EXECUTORS,
          useFactory: (...executors: unknown[]) => executors,
          inject: nodeExecutors,
        },
        UnavailableCodeRunner,
        codeRunner,
        NodeRegistryService,
        TopologicalSorterService,
        GraphValidatorService,
        ExpressionResolverService,
        InputResolverService,
        NodeLoggerFactory,
        SsrfGuardService,
        SafeHttpService,
        GoogleApiService,
        AnthropicProviderService,
        WorkflowExecutorService,
      ],
      exports: [
        WorkflowExecutorService,
        GraphValidatorService,
        NodeRegistryService,
        AnthropicProviderService,
      ],
    };
  }
}
