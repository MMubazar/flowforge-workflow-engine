import { z } from 'zod';
import { jsonRecordSchema } from '../schemas/primitives';

/**
 * The API/worker contract for queued executions (Phase 2).
 *
 * The API creates the Execution row and enqueues this payload; the worker consumes
 * it and runs the engine. Keeping the shape here means neither side can drift.
 */
export const EXECUTION_QUEUE_NAME = 'workflow-execution';
export const EXECUTION_JOB_NAME = 'execute-workflow';

/**
 * Schedule triggers live on their own queue as BullMQ *job schedulers* (repeatable
 * jobs). A firing scheduler does not execute a workflow directly: it enqueues a
 * normal execution job, so scheduled and manual runs go down exactly one code path.
 */
export const SCHEDULE_QUEUE_NAME = 'workflow-schedule';
export const SCHEDULE_JOB_NAME = 'fire-schedule';

/** Deterministic scheduler id, so a save reconciles instead of duplicating. */
export function scheduleJobSchedulerId(workflowId: string, nodeId: string): string {
  return `${workflowId}:${nodeId}`;
}

export const TRIGGER_SOURCES = {
  MANUAL: 'manual',
  /** Reserved: real webhook + schedule triggers arrive in Phase 3. */
  WEBHOOK: 'webhook',
  SCHEDULE: 'schedule',
} as const;

export type TriggerSource = (typeof TRIGGER_SOURCES)[keyof typeof TRIGGER_SOURCES];

export const scheduleJobDataSchema = z.object({
  workflowId: z.string().min(1),
  nodeId: z.string().min(1),
  /** Tenant scope, carried so the worker never has to infer it. */
  organizationId: z.string().min(1),
});

export type ScheduleJobData = z.infer<typeof scheduleJobDataSchema>;

export const executionJobDataSchema = z.object({
  executionId: z.string().min(1),
  workflowId: z.string().min(1),
  /**
   * Tenant scope (Phase 4). The job carries it so the worker's queries are scoped the
   * same way the API's are — there is no "current user" in a background process.
   */
  organizationId: z.string().min(1),
  input: jsonRecordSchema.default({}),
  /**
   * Which trigger started this run. When set, only that trigger activates and any
   * other trigger in the graph is skipped — a workflow with both a webhook and a
   * schedule trigger must not fire both from one event.
   */
  triggerNodeId: z.string().nullable().default(null),
  source: z
    .enum([TRIGGER_SOURCES.MANUAL, TRIGGER_SOURCES.WEBHOOK, TRIGGER_SOURCES.SCHEDULE])
    .default(TRIGGER_SOURCES.MANUAL),
});

export type ExecutionJobData = z.infer<typeof executionJobDataSchema>;
