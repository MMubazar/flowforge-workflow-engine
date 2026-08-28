/**
 * The DTO layer is intentionally thin: the schemas live in @repo/shared so the
 * frontend validates against the exact same definitions the API enforces (§5, §26).
 * These re-exports give controllers a conventional import site.
 */
export {
  createWorkflowSchema,
  updateWorkflowSchema,
  workflowIdParamSchema,
  type CreateWorkflowInput,
  type UpdateWorkflowInput,
  type WorkflowIdParam,
} from '@repo/shared';

export { runWorkflowSchema, type RunWorkflowInput } from '@repo/shared';
