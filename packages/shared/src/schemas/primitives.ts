import { z } from 'zod';

export const positionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

/**
 * Key/value rows as edited in the UI. Kept as an array (not a record) so row
 * order is stable while the user types and duplicate keys can be reported.
 */
export const keyValueRowSchema = z.object({
  key: z.string().min(1, 'Key is required').max(200),
  value: z.string().max(8_000),
});

export type KeyValueRow = z.infer<typeof keyValueRowSchema>;

/** Untrusted JSON object: values stay `unknown`, never `any`. */
export const jsonRecordSchema: z.ZodType<Record<string, unknown>> = z.record(z.unknown());

/** The runtime data contract every node output must satisfy. */
export const nodeDataSchema = z.object({
  json: jsonRecordSchema,
});

/**
 * Per-node execution policy (Phase 2). Ceilings are enforced here rather than in
 * the worker so an unreasonable value is rejected at save time, not at 3am.
 */
export const NODE_ERROR_POLICIES = {
  /** Fail the whole execution (default, and the Phase 1/2 behaviour). */
  STOP: 'stop',
  /** Record the failure, pass the error downstream on the main output, keep going. */
  CONTINUE: 'continue',
  /** Record the failure and route to the node's `error` output instead of `main`. */
  ERROR_BRANCH: 'errorBranch',
} as const;

export type NodeErrorPolicy = (typeof NODE_ERROR_POLICIES)[keyof typeof NODE_ERROR_POLICIES];

export const nodeRuntimeOptionsSchema = z.object({
  timeoutMs: z.number().int().min(100).max(300_000).default(30_000),
  maxAttempts: z.number().int().min(1).max(5).default(1),
  backoffMs: z.number().int().min(100).max(60_000).default(1_000),
  onError: z
    .enum([
      NODE_ERROR_POLICIES.STOP,
      NODE_ERROR_POLICIES.CONTINUE,
      NODE_ERROR_POLICIES.ERROR_BRANCH,
    ])
    .default(NODE_ERROR_POLICIES.STOP),
});

export const DEFAULT_NODE_RUNTIME_OPTIONS = {
  timeoutMs: 30_000,
  maxAttempts: 1,
  backoffMs: 1_000,
  onError: NODE_ERROR_POLICIES.STOP,
} as const;
