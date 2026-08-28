import type {
  NodeData,
  NormalizedWorkflowNode,
  WorkflowEdge,
  WorkflowValidationIssue,
} from '@repo/shared';

// The expression scope type now lives in @repo/shared alongside the resolver itself.
export type { ExpressionScope } from '@repo/shared';

export interface ValidatedGraph {
  nodes: NormalizedWorkflowNode[];
  edges: WorkflowEdge[];
  /** Execution order produced by the topological sort. */
  order: string[];
  nodesById: Map<string, NormalizedWorkflowNode>;
  incomingEdges: Map<string, WorkflowEdge[]>;
}

export type GraphValidationOutcome =
  | { valid: true; graph: ValidatedGraph }
  | { valid: false; issues: WorkflowValidationIssue[] };

/**
 * What each node produced, per output port: `nodeId -> handleId -> data`.
 *
 * Phase 3 made this handle-aware. A node normally emits on `main`; a node that failed
 * under the `errorBranch` policy emits on `error` instead. Downstream activation is
 * decided by whether an incoming edge's `sourceHandle` has data — which is what makes
 * a branch "not taken" rather than "failed".
 */
export type OutputStore = Map<string, Map<string, NodeData>>;

export function readOutput(
  outputs: OutputStore,
  nodeId: string,
  handleId: string,
): NodeData | undefined {
  return outputs.get(nodeId)?.get(handleId);
}

export function writeOutput(
  outputs: OutputStore,
  nodeId: string,
  handleId: string,
  data: NodeData,
): void {
  const existing = outputs.get(nodeId);
  if (existing) {
    existing.set(handleId, data);
    return;
  }
  outputs.set(nodeId, new Map([[handleId, data]]));
}
