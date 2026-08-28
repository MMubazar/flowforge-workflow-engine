import { Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type NodeExecutionResult,
  type WebhookTriggerConfig,
} from '@repo/shared';
import type {
  INodeExecutor,
  NodeExecutionContext,
} from '../interfaces/node-executor.interface';

/**
 * Logical entry point of a workflow.
 *
 * Important boundary (§9): this executor does NOT own an HTTP server or a route.
 * Trigger *transport* and trigger *execution* are separate concerns. In Phase 1 the
 * runtime input comes from POST /workflows/:id/run and the executor simply emits it
 * as the workflow's first NodeData. Phase 3 adds the public /webhook/:workflowId/:nodeId
 * endpoint, which will feed this same executor without changing it.
 */
@Injectable()
export class WebhookTriggerExecutor implements INodeExecutor<WebhookTriggerConfig> {
  readonly type = NODE_TYPES.WEBHOOK_TRIGGER;

  execute(context: NodeExecutionContext<WebhookTriggerConfig>): Promise<NodeExecutionResult> {
    const keys = Object.keys(context.input.json);
    context.logger.info('Trigger received runtime input', { fields: keys });

    return Promise.resolve({ output: createNodeData({ ...context.input.json }) });
  }
}
