import { Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type NodeExecutionResult,
  type ScheduleTriggerConfig,
} from '@repo/shared';
import type { INodeExecutor, NodeExecutionContext } from '../interfaces/node-executor.interface';

/**
 * Entry point for scheduled runs.
 *
 * Same boundary as the Webhook Trigger (§9): this executor owns no scheduler. BullMQ's
 * job scheduler fires, the worker's schedule processor launches an execution naming this
 * node as the trigger, and the executor simply emits the run's starting data — here, the
 * fire time, which is what a scheduled workflow almost always wants
 * (`{{ $node["Schedule Trigger"].json.firedAt }}`).
 */
@Injectable()
export class ScheduleTriggerExecutor implements INodeExecutor<ScheduleTriggerConfig> {
  readonly type = NODE_TYPES.SCHEDULE_TRIGGER;

  execute(context: NodeExecutionContext<ScheduleTriggerConfig>): Promise<NodeExecutionResult> {
    const { cron, timezone } = context.node.data.config;

    context.logger.info('Schedule fired', { cron, timezone });

    return Promise.resolve({
      output: createNodeData({
        // The launcher passes the fire time as runtime input; fall back to now for a
        // manual run of a scheduled workflow.
        firedAt:
          typeof context.input.json.firedAt === 'string'
            ? context.input.json.firedAt
            : new Date().toISOString(),
        cron,
        timezone,
        ...context.input.json,
      }),
    });
  }
}
