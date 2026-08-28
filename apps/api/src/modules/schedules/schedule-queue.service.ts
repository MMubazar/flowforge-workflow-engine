import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  SCHEDULE_JOB_NAME,
  SCHEDULE_QUEUE_NAME,
  scheduleJobSchedulerId,
  type ScheduleJobData,
} from '@repo/shared';
import { Queue } from 'bullmq';
import { RedisService } from '../../redis/redis.service';

export interface ScheduleEntry {
  schedulerId: string;
  workflowId: string;
  nodeId: string;
  cron: string | null;
  timezone: string | null;
  nextRunAt: string | null;
}

/**
 * Owns the BullMQ *job scheduler* registrations for Schedule Triggers.
 *
 * A job scheduler is a persistent repeatable registration living in Redis: it survives
 * restarts and fires on its own. That is exactly the semantics a cron trigger needs —
 * and the reason schedules are reconciled on save rather than held in process memory.
 *
 * The scheduler id is deterministic (`workflowId:nodeId`), so re-saving a workflow
 * updates the existing registration instead of accumulating duplicates.
 */
@Injectable()
export class ScheduleQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(ScheduleQueueService.name);
  private readonly queue: Queue<ScheduleJobData>;

  constructor(redis: RedisService) {
    this.queue = new Queue<ScheduleJobData>(SCHEDULE_QUEUE_NAME, {
      connection: redis.createQueueConnection(),
    });
  }

  async upsert(params: {
    workflowId: string;
    nodeId: string;
    organizationId: string;
    cron: string;
    timezone: string;
  }): Promise<void> {
    const schedulerId = scheduleJobSchedulerId(params.workflowId, params.nodeId);

    await this.queue.upsertJobScheduler(
      schedulerId,
      { pattern: params.cron, tz: params.timezone },
      {
        name: SCHEDULE_JOB_NAME,
        data: {
          workflowId: params.workflowId,
          nodeId: params.nodeId,
          organizationId: params.organizationId,
        },
        opts: {
          // A missed window must not pile up: the next tick is enough.
          removeOnComplete: { count: 20 },
          removeOnFail: { count: 50 },
        },
      },
    );

    this.logger.log(
      `Scheduled ${schedulerId}: "${params.cron}" (${params.timezone})`,
    );
  }

  async remove(workflowId: string, nodeId: string): Promise<void> {
    const schedulerId = scheduleJobSchedulerId(workflowId, nodeId);
    const removed = await this.queue.removeJobScheduler(schedulerId);
    if (removed) this.logger.log(`Removed schedule ${schedulerId}`);
  }

  /** Every registration currently in Redis for one workflow. */
  async listForWorkflow(workflowId: string): Promise<ScheduleEntry[]> {
    const prefix = `${workflowId}:`;
    const schedulers = await this.queue.getJobSchedulers(0, 1_000);

    return schedulers
      .filter((scheduler) => scheduler.key.startsWith(prefix))
      .map((scheduler) => ({
        schedulerId: scheduler.key,
        workflowId,
        nodeId: scheduler.key.slice(prefix.length),
        cron: scheduler.pattern ?? null,
        timezone: scheduler.tz ?? null,
        nextRunAt: scheduler.next ? new Date(scheduler.next).toISOString() : null,
      }));
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}
