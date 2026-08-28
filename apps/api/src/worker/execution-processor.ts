import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  EXECUTION_QUEUE_NAME,
  executionJobDataSchema,
  type ExecutionJobData,
} from '@repo/shared';
import { Worker, type Job } from 'bullmq';
import { ResourceNotFoundException } from '../common/exceptions/resource-not-found.exception';
import { runWithContext } from '../common/logging/request-context';
import { AppConfigService } from '../config/app-config.service';
import { WorkflowExecutorService } from '../modules/execution-engine/services/workflow-executor.service';
import { ExecutionsService } from '../modules/executions/executions.service';
import { WorkflowsRepository } from '../modules/workflows/workflows.repository';
import { RedisService } from '../redis/redis.service';

/**
 * Consumer side of the execution queue.
 *
 * The retry model is the part worth reading carefully, because two different kinds
 * of retry are in play and conflating them would be a bug:
 *
 *  - A **node** failing (bad expression, 4xx from an API, model refusal) is a
 *    *successful job*. The engine records an ERROR execution and this handler
 *    returns normally. BullMQ must NOT retry it: the same input would fail the same
 *    way, and for send-email/append-row nodes a retry could duplicate side effects.
 *
 *  - An **infrastructure** failure (database unreachable, worker killed mid-run)
 *    throws out of this handler. BullMQ then retries with exponential backoff, and
 *    `markRunning` resets the execution so a retry does not mix results from two
 *    attempts. Once attempts are exhausted, the `failed` listener records the
 *    terminal error so no execution is left RUNNING forever.
 */
@Injectable()
export class ExecutionProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExecutionProcessor.name);
  private worker: Worker<ExecutionJobData> | undefined;

  constructor(
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
    private readonly workflows: WorkflowsRepository,
    private readonly executor: WorkflowExecutorService,
    private readonly executions: ExecutionsService,
  ) {}

  onModuleInit(): void {
    const { concurrency } = this.config.queue;

    this.worker = new Worker<ExecutionJobData>(
      EXECUTION_QUEUE_NAME,
      /*
       * Each job runs inside its own correlation context, so every log line the engine and
       * the executors emit during that run carries the execution and workflow ids — the
       * worker's equivalent of an HTTP request id.
       */
      (job) =>
        runWithContext(
          {
            requestId: `job:${job.id ?? job.data.executionId}`,
            executionId: job.data.executionId,
            workflowId: job.data.workflowId,
            organizationId: job.data.organizationId,
          },
          () => this.process(job),
        ),
      {
        connection: this.redis.createQueueConnection(),
        concurrency,
      },
    );

    this.worker.on('failed', (job, error) => {
      void this.handleTerminalFailure(job, error);
    });

    this.worker.on('error', (error: Error) => {
      this.logger.error(`Queue worker error: ${error.message}`);
    });

    this.logger.log(
      `Consuming "${EXECUTION_QUEUE_NAME}" with concurrency ${concurrency}`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    // Let in-flight jobs finish so an execution is not left RUNNING on deploy.
    await this.worker?.close();
  }

  private async process(job: Job<ExecutionJobData>): Promise<{ executionId: string; status: string }> {
    // The payload crossed a process boundary: parse it, never cast it.
    const data = executionJobDataSchema.parse(job.data);
    const attempt = job.attemptsMade + 1;

    this.logger.log(
      `Processing execution ${data.executionId} (workflow ${data.workflowId}, attempt ${attempt})`,
    );

    let workflow;
    try {
      workflow = await this.workflows.findByIdOrThrow(data.workflowId, data.organizationId);
    } catch (error) {
      if (error instanceof ResourceNotFoundException) {
        // The workflow was deleted after the run was queued. Retrying cannot help.
        await this.executions.failWith(data.executionId, {
          message: 'The workflow was deleted before this execution ran',
          code: 'WORKFLOW_DELETED',
        });
        return { executionId: data.executionId, status: 'ERROR' };
      }
      throw error;
    }

    const { nodes, edges } = this.workflows.parseGraph(workflow);

    const execution = await this.executor.execute({
      executionId: data.executionId,
      workflow: {
        id: workflow.id,
        name: workflow.name,
        organizationId: workflow.organizationId,
        nodes,
        edges,
      },
      input: data.input,
      attempt,
      // Carried from the job so a webhook or schedule activates only its own trigger.
      triggerNodeId: data.triggerNodeId,
    });

    return { executionId: execution.id, status: execution.status };
  }

  /** Runs only after BullMQ has exhausted every delivery attempt. */
  private async handleTerminalFailure(
    job: Job<ExecutionJobData> | undefined,
    error: Error,
  ): Promise<void> {
    if (!job) {
      this.logger.error(`Job failed without a payload: ${error.message}`);
      return;
    }

    const attemptsAllowed = job.opts.attempts ?? 1;
    if (job.attemptsMade < attemptsAllowed) {
      this.logger.warn(
        `Execution ${job.data.executionId} attempt ${job.attemptsMade}/${attemptsAllowed} ` +
          `failed: ${error.message} (will retry)`,
      );
      return;
    }

    this.logger.error(
      `Execution ${job.data.executionId} failed permanently: ${error.message}`,
    );

    try {
      await this.executions.failWith(job.data.executionId, {
        message: `The execution could not be completed: ${error.message}`,
        code: 'EXECUTION_ABANDONED',
      });
    } catch (updateError) {
      this.logger.error(
        `Could not record the terminal failure for ${job.data.executionId}: ${
          updateError instanceof Error ? updateError.message : 'unknown error'
        }`,
      );
    }
  }
}
