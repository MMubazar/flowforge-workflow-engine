import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { NODE_CONFIG_SCHEMAS, type NodeType } from '@repo/shared';
import type { ZodType } from 'zod';
import { NODE_EXECUTORS, type INodeExecutor } from '../interfaces/node-executor.interface';

/**
 * node.type -> executor.
 *
 * This is the extensibility seam of the whole platform (§7): the engine resolves
 * executors here and contains no `switch (node.type)` anywhere. Adding "Gmail Send"
 * or "AI Email Writer" later means adding a config schema in @repo/shared, writing
 * one executor class, and listing it in the module's executor array.
 */
@Injectable()
export class NodeRegistryService implements OnModuleInit {
  private readonly logger = new Logger(NodeRegistryService.name);
  private readonly executors = new Map<NodeType, INodeExecutor>();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- executors are heterogeneous in TConfig; the map is read back through get<TConfig>()
  constructor(@Inject(NODE_EXECUTORS) executors: INodeExecutor<any>[]) {
    for (const executor of executors) {
      if (this.executors.has(executor.type)) {
        throw new Error(
          `Duplicate node executor registered for type "${executor.type}". ` +
            'Each node type must have exactly one executor.',
        );
      }
      this.executors.set(executor.type, executor as INodeExecutor);
    }
  }

  onModuleInit(): void {
    this.logger.log(
      `Registered ${this.executors.size} node executors: ${[...this.executors.keys()].join(', ')}`,
    );
  }

  has(type: string): type is NodeType {
    return this.executors.has(type as NodeType);
  }

  get<TConfig>(type: NodeType): INodeExecutor<TConfig> {
    const executor = this.executors.get(type);
    if (!executor) {
      // Unreachable for validated graphs; guards against a missing registration.
      throw new Error(`No executor registered for node type "${type}"`);
    }
    return executor as INodeExecutor<TConfig>;
  }

  /** Config schema for a type, used by the graph validator before execution. */
  getConfigSchema(type: NodeType): ZodType<unknown> {
    return NODE_CONFIG_SCHEMAS[type] as ZodType<unknown>;
  }

  registeredTypes(): NodeType[] {
    return [...this.executors.keys()];
  }
}
