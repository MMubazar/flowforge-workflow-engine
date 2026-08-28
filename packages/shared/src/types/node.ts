import type { NodeType } from '../constants/node-types';

/**
 * A named connection point on a node. Phase 1 only ships a single `main` port per
 * side; `dataType` is already carried so typed ports can be enforced later.
 */
export interface NodePortDefinition {
  id: string;
  label: string;
  dataType: 'main';
}

export interface NodePosition {
  x: number;
  y: number;
}

/**
 * How the ENGINE runs a node — deliberately separate from `config`, which is what
 * the node *does*. Introduced in Phase 2 alongside async execution:
 *   - `timeoutMs`   hard per-node deadline (§Phase 2 "per-node timeout")
 *   - `maxAttempts` node-level retries for *retryable* failures only
 *   - `backoffMs`   base delay; the engine waits backoffMs * 2^(attempt-1)
 */
export interface NodeRuntimeOptions {
  timeoutMs: number;
  maxAttempts: number;
  backoffMs: number;
  /** What the engine does when this node fails. See NODE_ERROR_POLICIES. */
  onError: 'stop' | 'continue' | 'errorBranch';
}

export interface WorkflowNodeData<TConfig = unknown> {
  /** Human-readable, unique within a workflow — expressions reference nodes by it. */
  label: string;
  config: TConfig;
  /** Optional at rest; the graph validator fills in defaults before execution. */
  runtime?: NodeRuntimeOptions;
}

/** The persisted (definition-time) shape of a node. */
export interface WorkflowNode<TConfig = unknown> {
  id: string;
  type: NodeType;
  position: NodePosition;
  data: WorkflowNodeData<TConfig>;
}

/**
 * A node after the graph validator parsed its config with the type's Zod schema and
 * resolved its runtime options. The engine only ever executes normalized nodes, so
 * executors receive typed, defaulted values instead of `unknown`/`undefined`.
 */
export interface NormalizedWorkflowNode<TConfig = unknown> {
  id: string;
  type: NodeType;
  position: NodePosition;
  data: {
    label: string;
    config: TConfig;
    runtime: NodeRuntimeOptions;
  };
  readonly normalized: true;
}
