import type { ExecutionStatus } from '../constants/execution';
import type { WorkflowEdge } from './edge';
import type { ExecutionErrorInfo, NodeExecutionRecordMap } from './execution';
import type { WorkflowNode } from './node';
import type { WorkflowValidationIssue } from './validation';

/** Wire representation of a workflow (dates serialized to ISO strings). */
export interface WorkflowDto {
  id: string;
  name: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowSummaryDto {
  id: string;
  name: string;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionDto {
  id: string;
  workflowId: string;
  status: ExecutionStatus;
  nodeResults: NodeExecutionRecordMap;
  error: ExecutionErrorInfo | null;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  attempts: number;
}

/** Row shape for the execution history list. */
export interface ExecutionSummaryDto {
  id: string;
  workflowId: string;
  status: ExecutionStatus;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** Wall-clock run time once started, null while queued/running. */
  durationMs: number | null;
  /** Time spent waiting in the queue, null until a worker picked it up. */
  queueLatencyMs: number | null;
  nodeCount: number;
  errorMessage: string | null;
}

export interface PaginatedDto<TItem> {
  items: TItem[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Phase 2: the run is queued, so the returned execution is PENDING with no node
 * results yet. The client follows it over Socket.IO (and can re-fetch it from
 * GET /executions/:id). The envelope is unchanged from Phase 1.
 */
export interface RunWorkflowResponseDto {
  execution: ExecutionDto;
}

/**
 * Credential as the frontend sees it: metadata only. There is deliberately no API
 * that returns decrypted credential data — not even to the owner.
 */
export interface CredentialSummaryDto {
  id: string;
  name: string;
  type: string;
  /** Human hint (e.g. the connected Google address, or the header name). */
  accountLabel: string | null;
  /** True when a Google credential's refresh token is present and usable. */
  usable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CronPreviewDto {
  cron: string;
  timezone: string;
  /** Next fire times as ISO strings, in the requested timezone. */
  nextRuns: string[];
}

export interface ScheduleStatusDto {
  workflowId: string;
  nodeId: string;
  nodeName: string;
  cron: string;
  timezone: string;
  active: boolean;
  /** Next fire time known to the queue, null when the schedule is inactive. */
  nextRunAt: string | null;
}

export interface WebhookEndpointDto {
  workflowId: string;
  nodeId: string;
  nodeName: string;
  httpMethod: string;
  productionPath: string;
  testPath: string;
}

/** Response of the public webhook endpoints. */
export interface WebhookAcceptedDto {
  accepted: true;
  executionId: string | null;
  mode: 'production' | 'test';
}

export interface ApiErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  /** Present for WORKFLOW_VALIDATION_FAILED / REQUEST_VALIDATION_FAILED. */
  issues?: WorkflowValidationIssue[];
  requestId?: string;
}
