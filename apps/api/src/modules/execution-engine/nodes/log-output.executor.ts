import { Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type LogOutputConfig,
  type NodeExecutionResult,
} from '@repo/shared';
import type {
  INodeExecutor,
  NodeExecutionContext,
} from '../interfaces/node-executor.interface';

/**
 * Terminal node: surfaces whatever reached it in the execution result so the user
 * can inspect it in the UI, and writes one redacted line to the server log.
 *
 * The logger it receives already redacts sensitive keys (§17), so this node cannot
 * be used to exfiltrate an API key into the log stream.
 */
@Injectable()
export class LogOutputExecutor implements INodeExecutor<LogOutputConfig> {
  readonly type = NODE_TYPES.LOG_OUTPUT;

  execute(context: NodeExecutionContext<LogOutputConfig>): Promise<NodeExecutionResult> {
    const { level, message } = context.node.data.config;

    const resolvedMessage =
      message.length > 0 ? context.expressions.resolveString(message) : 'Workflow output';

    context.logger[level](resolvedMessage, { data: context.input.json });

    // Passing the data through keeps the node inspectable in the UI while still
    // being terminal in the graph (it has no output port).
    return Promise.resolve({ output: createNodeData({ ...context.input.json }) });
  }
}
