import type { WorkflowEdge } from './edge';
import type { WorkflowNode } from './node';

/** The persisted DAG. Nodes/edges are stored as JSON columns in Phase 1. */
export interface WorkflowGraph {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface Workflow extends WorkflowGraph {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}
