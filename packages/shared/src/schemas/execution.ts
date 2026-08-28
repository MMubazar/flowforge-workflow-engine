import { z } from 'zod';
import { jsonRecordSchema } from './primitives';

/**
 * Runtime input handed to the trigger node.
 * Phase 1: supplied by POST /workflows/:id/run.
 * Phase 3: supplied by the real webhook endpoint, validated against the same shape.
 */
export const runWorkflowSchema = z.object({
  input: jsonRecordSchema.default({}),
});

export type RunWorkflowInput = z.infer<typeof runWorkflowSchema>;

/**
 * Execution history query. Offset pagination is enough at this scale; the DTO
 * carries `total` so the UI can show "20 of 137" without a second request.
 */
export const listExecutionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export type ListExecutionsQuery = z.infer<typeof listExecutionsQuerySchema>;

/** Used by the frontend Run dialog before it sends anything to the API. */
export function parseRuntimeInputJson(
  raw: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true, value: {} };

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Invalid JSON' };
  }

  const result = jsonRecordSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, error: 'Runtime input must be a JSON object' };
  }
  return { ok: true, value: result.data };
}
