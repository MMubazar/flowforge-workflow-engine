import type { ExecutionStatus, NodeExecutionStatus } from '../constants/execution';
import type { NodeData } from './common';

export interface ExecutionErrorInfo {
  message: string;
  /** Node that caused the failure, when the failure is node-scoped. */
  nodeId?: string;
  nodeName?: string;
  code?: string;
}

/**
 * Persisted, UI-facing record of one node run. Timestamps are ISO strings so the
 * shape is identical in the database JSON column, over the wire, and in the client.
 */
export interface NodeExecutionRecord {
  status: NodeExecutionStatus;
  input: NodeData | null;
  output: NodeData | null;
  error: ExecutionErrorInfo | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  /** How many attempts this node needed (1 unless node-level retries fired). */
  attempts: number;
}

export type NodeExecutionRecordMap = Record<string, NodeExecutionRecord>;

export interface Execution {
  id: string;
  workflowId: string;
  status: ExecutionStatus;
  nodeResults: NodeExecutionRecordMap;
  error: ExecutionErrorInfo | null;
  /** When the run was accepted and enqueued. */
  queuedAt: Date;
  /** When a worker picked it up. Null while the job is still queued. */
  startedAt: Date | null;
  finishedAt: Date | null;
  /** Queue-level delivery attempts (infrastructure retries). */
  attempts: number;
}

/**
 * What a node executor returns. Deliberately narrower than NodeExecutionRecord:
 * executors produce data, the engine owns status and timing.
 */
export interface NodeExecutionResult {
  output: NodeData;
}
