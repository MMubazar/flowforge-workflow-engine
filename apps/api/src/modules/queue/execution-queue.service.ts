import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  EXECUTION_JOB_NAME,
  EXECUTION_QUEUE_NAME,
  type ExecutionJobData,
} from '@repo/shared';
import { Queue } from 'bullmq';
import { AppConfigService } from '../../config/app-config.service';
import { RedisService } from '../../redis/redis.service';

/**
 * Producer side of the execution queue. The API owns this; the worker owns the
 * consumer. Nothing else in the API knows BullMQ exists.
 */
@Injectable()
export class ExecutionQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(ExecutionQueueService.name);
  private readonly queue: Queue<ExecutionJobData>;

  constructor(
    redis: RedisService,
    private readonly config: AppConfigService,
  ) {
    this.queue = new Queue<ExecutionJobData>(EXECUTION_QUEUE_NAME, {
      connection: redis.createQueueConnection(),
    });
  }

  async enqueue(data: ExecutionJobData): Promise<string> {
    const { attempts, backoffMs, keepCompleted, keepFailed } = this.config.queue;

    const job = await this.queue.add(EXECUTION_JOB_NAME, data, {
      // Deterministic id: a duplicate enqueue for the same execution is a no-op
      // rather than a second run of the same workflow.
      jobId: data.executionId,
      attempts,
      backoff: { type: 'exponential', delay: backoffMs },
      removeOnComplete: { count: keepCompleted },
      removeOnFail: { count: keepFailed },
    });

    this.logger.log(`Enqueued execution ${data.executionId} (job ${job.id ?? 'unknown'})`);
    return job.id ?? data.executionId;
  }

  /** Health/metrics surface; also used by the API's /health endpoint. */
  async counts(): Promise<Record<string, number>> {
    return this.queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed');
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}
