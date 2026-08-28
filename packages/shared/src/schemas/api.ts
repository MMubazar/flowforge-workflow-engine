import { z } from 'zod';

export const workflowIdParamSchema = z.object({
  id: z.string().min(1).max(128),
});

export type WorkflowIdParam = z.infer<typeof workflowIdParamSchema>;
