import type {
  CredentialResolver,
  KeyValueRow,
  NodeData,
  NodeExecutionResult,
  NodeType,
  NormalizedWorkflowNode,
} from '@repo/shared';

/**
 * Scoped logger handed to executors. Everything logged through it is redacted and
 * tagged with the execution/node it belongs to. Executors never touch the global
 * logger, so log hygiene (§17, §32) is enforced in one place.
 */
export interface NodeLogger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/**
 * Expression access, pre-bound to the current execution state. Executors cannot
 * reach other nodes' data except through this interface.
 */
export interface NodeExpressionResolver {
  /** Resolves a value, preserving type when the string is exactly one expression. */
  resolve(value: unknown): unknown;
  /** Resolves and coerces to string (for URLs, headers, body templates). */
  resolveString(value: string): string;
  /** Resolves an array of UI key/value rows into a plain object. */
  resolveRows(rows: KeyValueRow[]): Record<string, unknown>;
}

/**
 * Everything a node executor is allowed to know about the run.
 * Deliberately excludes: PrismaService, the HTTP request/response, the queue,
 * other executors, and raw credential values.
 */
export interface NodeExecutionContext<TConfig = unknown> {
  readonly executionId: string;
  readonly workflowId: string;
  readonly node: NormalizedWorkflowNode<TConfig>;
  /** Primary upstream data (for triggers: the runtime input). */
  readonly input: NodeData;
  /** Direct upstream outputs, keyed by upstream node id. */
  readonly upstreamOutputs: Record<string, NodeData>;
  readonly logger: NodeLogger;
  readonly expressions: NodeExpressionResolver;
  /** Phase 3 credential access. Phase 1 implementation always rejects. */
  readonly credentials: CredentialResolver;
  /** Cooperative cancellation. Phase 2 wires per-node timeouts into it. */
  readonly signal?: AbortSignal;
}

/**
 * The one contract every integration implements — from Set Data today to
 * "AI Email Writer" or "Gmail Send" later. The engine only knows this interface.
 */
export interface INodeExecutor<TConfig = unknown> {
  readonly type: NodeType;
  execute(context: NodeExecutionContext<TConfig>): Promise<NodeExecutionResult>;
}

/** DI token collecting every registered executor. */
export const NODE_EXECUTORS = 'NODE_EXECUTORS';
