import { z } from 'zod';
import { cronExpressionSchema } from './node-configs';

/**
 * Cron preview request. The preview is computed server-side rather than in the
 * browser so the editor and the scheduler agree on the parser and the timezone
 * handling — a preview that disagrees with reality is a trap.
 */
export const cronPreviewSchema = z.object({
  cron: cronExpressionSchema,
  timezone: z.string().min(1).max(100).default('UTC'),
  count: z.coerce.number().int().min(1).max(10).default(5),
});

export type CronPreviewInput = z.infer<typeof cronPreviewSchema>;
