import { z } from 'zod';
import { nodeDataSchema } from '../schemas/primitives';
import { EXECUTION_STATUS_VALUES, NODE_EXECUTION_STATUS_VALUES } from './execution';
import type { ExecutionStatus } from './execution';
import type { ExecutionErrorInfo, NodeExecutionRecord } from '../types/execution';

/**
 * Real-time execution events (Phase 2).
 *
 * Transport in one picture:
 *   worker (engine) -> Redis pub/sub channel -> API gateway -> Socket.IO room -> browser
 *
 * The engine only knows about an `ExecutionEventPublisher` interface, so it stays
 * transport-agnostic; the worker never imports Socket.IO and the API never imports
 * BullMQ's worker.
 */
export const EXECUTION_EVENT_CHANNEL = 'flowforge:execution-events';

export const EXECUTION_SOCKET_NAMESPACE = '/executions';

/** Client -> server. */
export const SOCKET_CLIENT_EVENTS = {
  SUBSCRIBE_WORKFLOW: 'subscribe:workflow',
  UNSUBSCRIBE_WORKFLOW: 'unsubscribe:workflow',
} as const;

/** Server -> client: every execution event arrives under this single name. */
export const SOCKET_SERVER_EVENT = 'execution:event';

/**
 * Server -> client: a test webhook call arrived. Kept out of the execution event
 * union because it is a different concern — it fires before an execution exists, and
 * it is what turns "Waiting for you to call the Test URL…" into a captured payload.
 */
export const SOCKET_WEBHOOK_TEST_EVENT = 'webhook:test';

/** Redis channel carrying the same payload from the API's webhook route. */
export const WEBHOOK_TEST_CHANNEL = 'flowforge:webhook-test';

export const webhookTestEventSchema = z.object({
  workflowId: z.string().min(1),
  nodeId: z.string().min(1),
  at: z.string().min(1),
  /** The received body (already validated against the node's configured fields). */
  payload: z.record(z.unknown()),
  /** Set when the call started a run, null when it only armed/captured. */
  executionId: z.string().nullable(),
});

export type WebhookTestEvent = z.infer<typeof webhookTestEventSchema>;

export const EXECUTION_EVENT_TYPES = {
  EXECUTION_STARTED: 'execution.started',
  NODE_STARTED: 'node.started',
  NODE_SUCCEEDED: 'node.succeeded',
  NODE_FAILED: 'node.failed',
  /** A branch was not taken, so the node never ran (Phase 3 error branches). */
  NODE_SKIPPED: 'node.skipped',
  EXECUTION_FINISHED: 'execution.finished',
} as const;

export type ExecutionEventType =
  (typeof EXECUTION_EVENT_TYPES)[keyof typeof EXECUTION_EVENT_TYPES];

export function workflowRoom(workflowId: string): string {
  return `workflow:${workflowId}`;
}

export function executionRoom(executionId: string): string {
  return `execution:${executionId}`;
}

const baseFields = {
  executionId: z.string().min(1),
  workflowId: z.string().min(1),
  /** ISO timestamp produced by the emitting process. */
  at: z.string().min(1),
};

const executionErrorInfoSchema = z.object({
  message: z.string(),
  nodeId: z.string().optional(),
  nodeName: z.string().optional(),
  code: z.string().optional(),
});

const nodeExecutionRecordSchema = z.object({
  status: z.enum(NODE_EXECUTION_STATUS_VALUES),
  input: nodeDataSchema.nullable(),
  output: nodeDataSchema.nullable(),
  error: executionErrorInfoSchema.nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  durationMs: z.number().nullable(),
  attempts: z.number().int().min(0),
});

export const executionEventSchema = z.discriminatedUnion('type', [
  z.object({
    ...baseFields,
    type: z.literal(EXECUTION_EVENT_TYPES.EXECUTION_STARTED),
    attempt: z.number().int().min(1),
  }),
  z.object({
    ...baseFields,
    type: z.literal(EXECUTION_EVENT_TYPES.NODE_STARTED),
    nodeId: z.string().min(1),
    nodeName: z.string(),
    attempt: z.number().int().min(1),
  }),
  z.object({
    ...baseFields,
    type: z.literal(EXECUTION_EVENT_TYPES.NODE_SUCCEEDED),
    nodeId: z.string().min(1),
    nodeName: z.string(),
    record: nodeExecutionRecordSchema,
  }),
  z.object({
    ...baseFields,
    type: z.literal(EXECUTION_EVENT_TYPES.NODE_FAILED),
    nodeId: z.string().min(1),
    nodeName: z.string(),
    record: nodeExecutionRecordSchema,
  }),
  z.object({
    ...baseFields,
    type: z.literal(EXECUTION_EVENT_TYPES.NODE_SKIPPED),
    nodeId: z.string().min(1),
    nodeName: z.string(),
    reason: z.string(),
  }),
  z.object({
    ...baseFields,
    type: z.literal(EXECUTION_EVENT_TYPES.EXECUTION_FINISHED),
    status: z.enum(EXECUTION_STATUS_VALUES),
    error: executionErrorInfoSchema.nullable(),
    finishedAt: z.string(),
  }),
]);

export type ExecutionEvent = z.infer<typeof executionEventSchema>;

/** Narrowed helpers so consumers do not re-declare the union members. */
export interface ExecutionStartedEventPayload {
  type: typeof EXECUTION_EVENT_TYPES.EXECUTION_STARTED;
  executionId: string;
  workflowId: string;
  at: string;
  attempt: number;
}

export interface NodeLifecycleEventPayload {
  type:
    | typeof EXECUTION_EVENT_TYPES.NODE_STARTED
    | typeof EXECUTION_EVENT_TYPES.NODE_SUCCEEDED
    | typeof EXECUTION_EVENT_TYPES.NODE_FAILED;
  executionId: string;
  workflowId: string;
  at: string;
  nodeId: string;
  nodeName: string;
  attempt?: number;
  record?: NodeExecutionRecord;
}

export interface ExecutionFinishedEventPayload {
  type: typeof EXECUTION_EVENT_TYPES.EXECUTION_FINISHED;
  executionId: string;
  workflowId: string;
  at: string;
  status: ExecutionStatus;
  error: ExecutionErrorInfo | null;
  finishedAt: string;
}
