import { Injectable, Logger } from '@nestjs/common';
import {
  NODE_TYPES,
  scheduleTriggerConfigSchema,
  type ScheduleStatusDto,
  type WorkflowNode,
} from '@repo/shared';
import { CronService } from './cron.service';
import { ScheduleQueueService } from './schedule-queue.service';

/**
 * Reconciles a workflow's Schedule Triggers with the queue's registrations.
 *
 * Reconciliation (rather than "add on activate, remove on deactivate") is what makes
 * this correct under editing: a node can be deleted, deactivated, renamed, have its
 * cron changed, or be added — and a single save converges the queue to whatever the
 * saved graph says. Nothing is left firing for a node that no longer exists.
 *
 * Called on every workflow create/update, so it must be cheap and idempotent.
 */
@Injectable()
export class ScheduleSyncService {
  private readonly logger = new Logger(ScheduleSyncService.name);

  constructor(
    private readonly queue: ScheduleQueueService,
    private readonly cron: CronService,
  ) {}

  async sync(
    workflowId: string,
    organizationId: string,
    nodes: WorkflowNode[],
  ): Promise<void> {
    const desired = this.desiredSchedules(nodes);
    const existing = await this.queue.listForWorkflow(workflowId);

    const desiredIds = new Set(desired.map((schedule) => schedule.nodeId));

    for (const entry of existing) {
      if (!desiredIds.has(entry.nodeId)) {
        await this.queue.remove(workflowId, entry.nodeId);
      }
    }

    for (const schedule of desired) {
      await this.queue.upsert({
        workflowId,
        organizationId,
        nodeId: schedule.nodeId,
        cron: schedule.cron,
        timezone: schedule.timezone,
      });
    }
  }

  /** Removes every registration for a workflow (used when it is deleted). */
  async removeAll(workflowId: string): Promise<void> {
    const existing = await this.queue.listForWorkflow(workflowId);
    for (const entry of existing) {
      await this.queue.remove(workflowId, entry.nodeId);
    }
  }

  /** Config + live queue state, for the editor's schedule panel. */
  async status(workflowId: string, nodes: WorkflowNode[]): Promise<ScheduleStatusDto[]> {
    const registrations = await this.queue.listForWorkflow(workflowId);
    const byNodeId = new Map(registrations.map((entry) => [entry.nodeId, entry]));

    return nodes
      .filter((node) => node.type === NODE_TYPES.SCHEDULE_TRIGGER)
      .map((node) => {
        const parsed = scheduleTriggerConfigSchema.safeParse(node.data.config ?? {});
        const config = parsed.success
          ? parsed.data
          : { cron: '', timezone: 'UTC', active: false };

        return {
          workflowId,
          nodeId: node.id,
          nodeName: node.data.label,
          cron: config.cron,
          timezone: config.timezone,
          active: config.active,
          nextRunAt: byNodeId.get(node.id)?.nextRunAt ?? null,
        };
      });
  }

  private desiredSchedules(
    nodes: WorkflowNode[],
  ): Array<{ nodeId: string; cron: string; timezone: string }> {
    const schedules: Array<{ nodeId: string; cron: string; timezone: string }> = [];

    for (const node of nodes) {
      if (node.type !== NODE_TYPES.SCHEDULE_TRIGGER) continue;

      const parsed = scheduleTriggerConfigSchema.safeParse(node.data.config ?? {});
      if (!parsed.success || !parsed.data.active) continue;

      const { cron, timezone } = parsed.data;

      // An invalid expression must not take the save down: skip it, and let the node's
      // own validation surface the problem in the editor.
      if (!this.cron.isValid(cron, timezone)) {
        this.logger.warn(
          `Skipping schedule for node ${node.id}: "${cron}" (${timezone}) is not valid`,
        );
        continue;
      }

      schedules.push({ nodeId: node.id, cron, timezone });
    }

    return schedules;
  }
}
