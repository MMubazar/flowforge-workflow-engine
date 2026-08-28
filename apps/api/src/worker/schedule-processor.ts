import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  SCHEDULE_QUEUE_NAME,
  TRIGGER_SOURCES,
  scheduleJobDataSchema,
  type ScheduleJobData,
} from '@repo/shared';
import { Worker, type Job } from 'bullmq';
import { ResourceNotFoundException } from '../common/exceptions/resource-not-found.exception';
import { runWithContext } from '../common/logging/request-context';
import { WorkflowValidationException } from '../common/exceptions/workflow-validation.exception';
import { AppConfigService } from '../config/app-config.service';
import { ExecutionLauncherService } from '../modules/launcher/execution-launcher.service';
import { ScheduleQueueService } from '../modules/schedules/schedule-queue.service';
import { RedisService } from '../redis/redis.service';

/**
 * Consumes fired Schedule Triggers.
 *
 * A firing scheduler does not execute anything itself — it launches an execution
 * through the same ExecutionLauncherService the Run button and the webhooks use, naming
 * the schedule node as the trigger. So a scheduled run is indistinguishable from a
 * manual one downstream, which is exactly the property that keeps the engine simple.
 *
 * Failure handling is deliberately different from the execution queue: a schedule that
 * cannot launch must not be retried into a storm. A deleted workflow removes its own
 * registration; an invalid graph is logged and dropped until the next tick.
 */
@Injectable()
export class ScheduleProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScheduleProcessor.name);
  private worker: Worker<ScheduleJobData> | undefined;

  constructor(
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
    private readonly launcher: ExecutionLauncherService,
    private readonly schedules: ScheduleQueueService,
  ) {}

  onModuleInit(): void {
    this.worker = new Worker<ScheduleJobData>(
      SCHEDULE_QUEUE_NAME,
      (job) =>
        runWithContext(
          {
            requestId: `schedule:${job.id ?? job.data.nodeId}`,
            workflowId: job.data.workflowId,
            nodeId: job.data.nodeId,
            organizationId: job.data.organizationId,
          },
          () => this.process(job),
        ),
      {
        connection: this.redis.createQueueConnection(),
        // Schedules are cheap (they only enqueue) so a small concurrency is plenty.
        concurrency: Math.min(this.config.queue.concurrency, 5),
      },
    );

    this.worker.on('error', (error: Error) => {
      this.logger.error(`Schedule worker error: ${error.message}`);
    });

    this.logger.log(`Consuming "${SCHEDULE_QUEUE_NAME}"`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  private async process(job: Job<ScheduleJobData>): Promise<{ executionId: string | null }> {
    const data = scheduleJobDataSchema.parse(job.data);
    const firedAt = new Date().toISOString();

    try {
      const execution = await this.launcher.launch({
        workflowId: data.workflowId,
        organizationId: data.organizationId,
        input: { firedAt },
        source: TRIGGER_SOURCES.SCHEDULE,
        triggerNodeId: data.nodeId,
      });

      this.logger.log(
        `Schedule ${data.workflowId}/${data.nodeId} fired -> execution ${execution.id}`,
      );
      return { executionId: execution.id };
    } catch (error) {
      if (error instanceof ResourceNotFoundException) {
        // The workflow is gone; stop the schedule rather than firing forever.
        this.logger.warn(
          `Workflow ${data.workflowId} no longer exists; removing its schedule`,
        );
        await this.schedules.remove(data.workflowId, data.nodeId).catch(() => undefined);
        return { executionId: null };
      }

      if (error instanceof WorkflowValidationException) {
        // Retrying cannot fix a broken graph, and the next tick will try again anyway.
        this.logger.warn(
          `Schedule ${data.workflowId}/${data.nodeId} skipped: the workflow is not executable ` +
            `(${error.issues[0]?.message ?? 'validation failed'})`,
        );
        return { executionId: null };
      }

      throw error;
    }
  }
}
