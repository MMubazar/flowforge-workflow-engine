import { Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type NodeExecutionResult,
  type SetDataConfig,
} from '@repo/shared';
import { NodeExecutionError } from '../errors/node-execution.error';
import type {
  INodeExecutor,
  NodeExecutionContext,
} from '../interfaces/node-executor.interface';

/**
 * Builds a JSON object from key/value rows, resolving expressions in the values.
 * Row order is significant: a later row with the same key wins.
 */
@Injectable()
export class SetDataExecutor implements INodeExecutor<SetDataConfig> {
  readonly type = NODE_TYPES.SET_DATA;

  /*
   * `async` even though nothing is awaited: the interface promises a Promise, so throwing
   * synchronously would surprise any caller that chains `.catch()` instead of `await`ing.
   */
  async execute(context: NodeExecutionContext<SetDataConfig>): Promise<NodeExecutionResult> {
    const { fields, keepInputData } = context.node.data.config;

    const duplicates = findDuplicateKeys(fields.map((field) => field.key));
    if (duplicates.length > 0) {
      throw new NodeExecutionError(
        `Duplicate field keys: ${duplicates.map((key) => `"${key}"`).join(', ')}`,
        { code: 'SET_DATA_DUPLICATE_KEY' },
      );
    }

    const base = keepInputData ? { ...context.input.json } : {};
    const resolved = context.expressions.resolveRows(fields);

    const json = { ...base, ...resolved };
    context.logger.debug('Set data produced fields', { fields: Object.keys(json) });

    return { output: createNodeData(json) };
  }
}

function findDuplicateKeys(keys: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return [...duplicates];
}
